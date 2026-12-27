import { and, eq, isNull } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { BadRequest, Conflict, Forbidden, NotFound, Unauthorized } from '../../../errors/httpErrors.js';
import { accounts } from '../identity/tables.js';
import { isPublicId } from '../identity/tokens.js';
import { postgresErrorCode } from '../errors.js';
import { runPostgresTransaction } from '../transaction.js';
import { currentBusinessActor } from '../auditContext.js';
import { defineCommerceTables, maxMinor, type CommerceTables } from './schema.js';
import { defineSalesTables, type SalesTables } from '../sales/schema.js';

export type CommerceSession = {
  // Construct from an authenticated server principal, never from request-body fields.
  realm: 'customer' | 'staff';
  accountId: string;
};
export type Scope = { db: NodePgDatabase; t: CommerceTables; a: typeof accounts; s: SalesTables };
export interface CommerceRepository {
  read<T>(fn: (tx: Scope) => Promise<T>): Promise<T>;
  transact<T>(fn: (tx: Scope) => Promise<T>): Promise<T>;
}

async function enforceScopedActor(client:PoolClient,writable:boolean) {
  const actor=currentBusinessActor();
  if(!actor||!('id' in actor)||actor.generation===undefined)return;
  const {rows:[account]}=await client.query<{staff_role:string|null}>(`SELECT staff_role FROM priyopet_identity.accounts
    WHERE id=$1 AND realm=$2 AND generation=$3 AND active AND archived_at IS NULL${writable&&actor.source==='staff'?' FOR SHARE':''}`,
    [actor.id,actor.source,actor.generation]);
  if(!account)throw Unauthorized('The authenticated session is no longer active');
  if(actor.source!=='staff'||account.staff_role==='superadmin'||!actor.area)return;
  const blocked=await client.query('SELECT 1 FROM priyopet_workspace.role_restrictions WHERE role=$1 AND area=$2',
    [account.staff_role,actor.area]);
  if(blocked.rows.length)throw Forbidden('This workspace area is restricted for your role');
}

export function postgresCommerceRepository(
  pool: Pool,
  t = defineCommerceTables(),
  a = accounts,
): CommerceRepository {
  const s = defineSalesTables(t, a);
  return {
    read: (fn) =>
      runPostgresTransaction(pool, async ({ client, db }) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        await enforceScopedActor(client,false);
        return fn({ db, t, a, s });
      }),
    transact: (fn) => runPostgresTransaction(pool, async ({ client,db }) => {
      const actor=currentBusinessActor();
      if(actor&&'area' in actor&&actor.area)await client.query('SELECT pg_advisory_xact_lock_shared(30901,11)');
      await enforceScopedActor(client,true);
      if(actor)await client.query("SELECT set_config('priyopet.audit_actor',$1,true),set_config('priyopet.audit_source',$2,true)",
        ['id' in actor?actor.id:'',actor.source]);
      return fn({db,t,a,s});
    }),
  };
}

export async function accountFor(
  { db, a }: Pick<Scope, 'db' | 'a'>,
  principal: CommerceSession,
  realm: CommerceSession['realm'],
  lock = false,
) {
  if (principal.realm !== realm || !z.string().uuid().safeParse(principal.accountId).success)
    throw Forbidden();
  const query = db
    .select()
    .from(a)
    .where(and(eq(a.id, principal.accountId), eq(a.realm, realm), eq(a.active, true), isNull(a.archivedAt)));
  const [account] = await (lock ? query.for(realm === 'customer' ? 'update' : 'share') : query);
  if (!account) throw Unauthorized('Account is no longer active');
  if (realm === 'staff' && account.staffRole !== 'admin' && account.staffRole !== 'superadmin')
    throw Forbidden();
  return account;
}

export function publicId(id: string) {
  if (typeof id !== 'string' || !isPublicId(id.toLowerCase())) throw BadRequest('Invalid identifier');
  return id.toLowerCase();
}

export function revision(rev: number | undefined, actual: number, message: string) {
  if (rev === undefined) return;
  if (!Number.isSafeInteger(rev) || rev < 0) throw BadRequest('Invalid revision');
  if (rev !== actual) throw Conflict(message, ERROR_CODES.WORKFLOW_CONFLICT);
}

export function poisha(input: string | number) {
  if (typeof input !== 'string' && typeof input !== 'number') throw BadRequest('Invalid amount');
  const text = String(input);
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(text))
    throw BadRequest('Enter a nonnegative amount with at most two decimals');
  const [whole, fraction = ''] = text.split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (minor > maxMinor) throw BadRequest('Amount is too large');
  return minor;
}

export function bdt(minor: bigint) {
  if (minor < 0n || minor > maxMinor) throw BadRequest('Amount is too large');
  return Number(minor) / 100;
}

export const escapeLike = (value: string) => '%' + value.replace(/[\\%_]/g, '\\$&') + '%';

export async function commerceWrite<T>(repository: CommerceRepository, work: (tx: Scope) => Promise<T>) {
  try {
    return await repository.transact(work);
  } catch (error) {
    const cause = (error as { cause?: unknown } | null)?.cause ?? error;
    if(postgresErrorCode(cause)==='P2101') throw Conflict('The linked SKU has insufficient eligible lot stock',ERROR_CODES.OUT_OF_STOCK);
    if(postgresErrorCode(cause)==='P2102') throw Conflict('The linked SKU must be adjusted through verified lots',ERROR_CODES.WORKFLOW_CONFLICT);
    if (postgresErrorCode(cause) === '23505')
      throw Conflict('A record with those details already exists', ERROR_CODES.WORKFLOW_CONFLICT);
    if ((cause as { constraint?: string } | null)?.constraint === 'files_product_reference_guard')
      throw Conflict('An image is unavailable or belongs to a different staff draft', ERROR_CODES.WORKFLOW_CONFLICT);
    if (['40001', '40P01', '55P03', '57014'].includes(postgresErrorCode(cause) ?? '')) {
      throw Conflict('This record is changing. Please retry.', ERROR_CODES.WORKFLOW_CONFLICT);
    }
    throw error;
  }
}

export async function categoryById({ db, t }: Scope, id: string, lock = false) {
  const query = db
    .select()
    .from(t.categories)
    .where(and(eq(t.categories.publicId, publicId(id)), isNull(t.categories.archivedAt)));
  const [row] = await (lock ? query.for('share') : query);
  if (!row) throw NotFound('Category not found');
  return row;
}

import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { createFixture } from './fixture.js';
import { defineIdentityTables } from '../../src/db/postgres/identity/schema.js';
import {
  createPostgresIdentityRepository,
  type IdentityRepository,
} from '../../src/db/postgres/identity/repository.js';
import { createIdentityService } from '../../src/db/postgres/identity/service.js';
import { makePublicId } from '../../src/db/postgres/identity/tokens.js';
import { importLegacyIdentity } from '../../src/db/postgres/identity/legacy.js';

export async function createIdentityFixture() {
  const fixture = await createFixture();
  const tables = defineIdentityTables(fixture.schema);
  try {
    const migration = await readFile(
      new URL('../../drizzle-identity/0000_identity.sql', import.meta.url),
      'utf8',
    );
    // The fixture generator supplies a checked identifier. Leave the real migration namespace untouched.
    if (!/^priyopet_fixture_[a-f0-9]{32}$/.test(fixture.schema)) throw new Error('Unexpected test namespace');
    await fixture.pool.query(
      migration
        .replace('CREATE SCHEMA "priyopet_identity";', '')
        .replaceAll('"priyopet_identity"', '"' + fixture.schema + '"'),
    );
  } catch (error) {
    await fixture.dispose();
    throw error;
  }
  const repository = createPostgresIdentityRepository(fixture.pool, tables);
  const accessKey = randomBytes(32);
  const mfaEncryptionKey = randomBytes(32);
  const time = { now: Date.now() };
  const settings = {
    accessKey,
    mfaEncryptionKey,
    accessSeconds: 120,
    refreshMs: 30 * 86_400_000,
    clock: () => new Date(time.now),
  };
  const auth = createIdentityService(repository, settings);

  async function legacy(options: {
    email?: string;
    id?: string;
    realm?: 'staff' | 'customer';
    role?: 'admin' | 'superadmin';
    active?: boolean;
    hash: string;
    phone?: string;
    generation?: number;
  }) {
    const realm = options.realm ?? 'customer';
    const id = options.id ?? makePublicId();
    const email = options.email ?? id + '@example.test';
    const result = await importLegacyIdentity(repository, {
      _id: id,
      name: 'Fixture Person',
      email,
      passwordHash: options.hash,
      phone: options.phone,
      source: realm === 'staff' ? 'admins' : 'customers',
      role: realm === 'staff' ? (options.role ?? 'admin') : undefined,
      isActive: options.active ?? true,
      sessionGeneration: options.generation,
    });
    if (result.status !== 'imported') throw new Error('Fixture account import failed');
    return { realm, publicId: id, email, id: result.id };
  }

  return {
    ...fixture,
    tables,
    time,
    settings,
    auth,
    repository,
    legacy,
    service(otherRepository: IdentityRepository = repository) {
      return createIdentityService(otherRepository, settings);
    },
    async session(id: string) {
      const [row] = await fixture.db.select().from(tables.sessions).where(eq(tables.sessions.id, id));
      return row;
    },
  };
}

export type IdentityFixture = Awaited<ReturnType<typeof createIdentityFixture>>;

export function requireSession(result: Awaited<ReturnType<IdentityFixture['auth']['login']>>) {
  if (result.kind !== 'session') throw new Error('Expected a live session');
  return result;
}

export function requireChallenge(result: Awaited<ReturnType<IdentityFixture['auth']['login']>>) {
  if (result.kind !== 'challenge') throw new Error('Expected an MFA challenge');
  return result;
}

import type { Request, Response } from 'express';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { NotFound } from '../../../errors/httpErrors.js';
import type { asyncHandler } from '../../../middlewares/asyncHandler.js';
import type { Scope } from '../commerce/repository.js';

export type Role = 'admin' | 'superadmin' | 'doctor' | 'receptionist' | 'manager';
export const clinicians: Role[] = ['doctor'];
export const reception: Role[] = ['receptionist'];
export const operational: Role[] = ['admin','superadmin','manager'];
export const registryRead: Role[] = ['receptionist','manager'];
export const uuid = z.string().uuid();
export const label = z.string().trim().min(1).max(160);
export const notes = z.string().trim().max(8000);
export const pagination = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25), search: z.string().trim().max(160).optional() });

export type ActionContext = { tx: Scope; actor: string; role: Role; req: Request; res: Response };
export type WorkspaceHandler = (roles: readonly Role[], handler: (context: ActionContext) => Promise<unknown>, status?: number) => ReturnType<typeof asyncHandler>;

export async function first<T extends Record<string, unknown>>(tx: Scope, query: SQL, message = 'Record not found') {
  const result = await tx.db.execute<T>(query);
  if (!result.rows[0]) throw NotFound(message);
  return result.rows[0];
}

export async function auditWorkspace({ tx, actor }: Pick<ActionContext,'tx'|'actor'>, action: string, kind: string, id?: string,
  changes?: { before?: Record<string,unknown>; after?: Record<string,unknown> }) {
  await tx.db.execute(sql`INSERT INTO priyopet_workspace.audit(actor,action,resource_kind,resource_id,before_state,after_state)
    VALUES (${actor}, ${action}, ${kind}, ${id ?? null},${changes?.before ? JSON.stringify(changes.before) : null}::jsonb,
      ${changes?.after ? JSON.stringify(changes.after) : null}::jsonb)`);
}

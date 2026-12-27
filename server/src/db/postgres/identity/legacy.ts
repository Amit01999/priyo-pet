import { z } from 'zod';
import { postgresErrorCode } from '../errors.js';
import type { IdentityRepository } from './repository.js';

const identifier = z
  .string()
  .regex(/^[a-f\d]{24}$/i)
  .transform((value) => value.toLowerCase());
const schema = z.object({
  _id: identifier,
  source: z.enum(['customers', 'admins']),
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((value) => value.toLowerCase()),
  name: z.string().trim().min(1),
  passwordHash: z.string().regex(/^\$2[aby]\$(0[4-9]|1[0-6])\$[./A-Za-z0-9]{53}$/),
  role: z.enum(['admin', 'superadmin']).nullish(),
  isActive: z.boolean().nullish(),
  sessionGeneration: z.number().int().min(0).max(2_147_483_646).nullish(),
  createdAt: z.date().nullish(),
  updatedAt: z.date().nullish(),
  phone: z.string().nullish(),
  address: z.string().nullish(),
  district: z.string().nullish(),
});

export async function importLegacyIdentity(repository: IdentityRepository, input: unknown) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { status: 'review' as const, reason: 'invalid_source' };
  const row = parsed.data;
  if ((row.source === 'admins') !== Boolean(row.role)) {
    return { status: 'review' as const, reason: 'invalid_role' };
  }
  const realm = row.source === 'admins' ? 'staff' : 'customer';
  const publicId = row._id;
  try {
    return await repository.transaction(async (tx) => {
      const account = await tx.importAccount(
        {
          realm,
          publicId,
          legacyId: publicId,
          staffRole: row.role ?? null,
          email: row.email,
          name: row.name,
          active: row.isActive === true,
          generation: row.sessionGeneration ?? 0,
          phone: realm === 'customer' ? row.phone : null,
          address: realm === 'customer' ? row.address : null,
          district: realm === 'customer' ? row.district : null,
          createdAt: row.createdAt ?? undefined,
          updatedAt: row.updatedAt ?? row.createdAt ?? undefined,
        },
        row.passwordHash,
      );
      if (account) {
        await tx.audit({ event: 'account.created', realm, subjectId: account.id, actorKind: 'system' });
        return { status: 'imported' as const, publicId, id: account.id };
      }
      const existing = await tx.findAccount({ realm, publicId }, true);
      if (
        existing?.legacyId === publicId &&
        existing.email === row.email &&
        existing.staffRole === (row.role ?? null)
      ) {
        return { status: 'existing' as const, publicId, id: existing.id };
      }
      return { status: 'review' as const, reason: 'conflicting_id' };
    });
  } catch (error) {
    const cause = (error as { cause?: unknown }).cause ?? error;
    if (postgresErrorCode(cause) === '23505') {
      return { status: 'review' as const, reason: 'conflicting_identity' };
    }
    throw error;
  }
}

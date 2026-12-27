import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { NotFound } from '../../../errors/httpErrors.js';
import { buildPageResult } from '../../../utils/pagination.js';
import { updateCustomerProfileSchema } from '../../../validators/customerAuth.validators.js';
import type { Account } from '../identity/repository.js';
import {
  accountFor,
  commerceWrite,
  escapeLike,
  publicId,
  type CommerceRepository,
  type CommerceSession,
} from './repository.js';

export type CustomerSummaryReader = (
  customer: { accountId: string; publicId: string },
  page: number,
) => Promise<{
  stats: { totalOrders: number; totalSpent: number; pendingOrders: number; completedOrders: number };
  recentOrders: unknown[];
  orderPage: number;
  orderPages: number;
}>;

const preferredLocale = z.enum(['bn-BD', 'en-BD']);
export const customerLocaleInput = z.object({ locale: preferredLocale }).strict();

function profile(customer: Account) {
  return {
    id: customer.publicId,
    name: customer.name,
    email: customer.email,
    phone: customer.phone ?? undefined,
    address: customer.address ?? '',
    district: customer.district ?? '',
  };
}
function directoryEntry(customer: Account) {
  return { ...profile(customer), isActive: customer.active, createdAt: customer.createdAt?.toISOString() };
}

export function customerCommerce(repository: CommerceRepository, summary?: CustomerSummaryReader) {
  return {
    getProfile: (owner: CommerceSession) =>
      repository.read(async (tx) => profile(await accountFor(tx, owner, 'customer'))),
    getLocale: (owner: CommerceSession) => repository.read(async tx => {
      const customer = await accountFor(tx, owner, 'customer');
      const { rows } = await tx.db.execute<{ locale: z.infer<typeof preferredLocale> }>(sql`
        SELECT locale FROM priyopet_workspace.customer_preferences WHERE account_id=${customer.id}`);
      return { locale: rows[0]?.locale ?? null };
    }),
    updateLocale: (owner: CommerceSession, input: unknown) => commerceWrite(repository, async tx => {
      const { locale } = customerLocaleInput.parse(input);
      const customer = await accountFor(tx, owner, 'customer', true);
      await tx.db.execute(sql`
        INSERT INTO priyopet_workspace.customer_preferences(account_id,locale) VALUES (${customer.id},${locale})
        ON CONFLICT(account_id) DO UPDATE SET locale=EXCLUDED.locale,changed_at=now()`);
      return { locale };
    }),
    updateProfile: (owner: CommerceSession, input: unknown) =>
      commerceWrite(repository, async (tx) => {
        const customer = await accountFor(tx, owner, 'customer', true);
        const updates = updateCustomerProfileSchema.parse(input);
        const [row] = await tx.db
          .update(tx.a)
          .set({ ...updates, updatedAt: new Date() })
          .where(eq(tx.a.id, customer.id))
          .returning();
        return profile(row);
      }),
    list: (
      staff: CommerceSession,
      query: { page: number; limit: number; search?: string; active?: boolean },
    ) =>
      repository.read(async (tx) => {
        await accountFor(tx, staff, 'staff');
        const { db, a } = tx;
        const text = query.search && escapeLike(query.search);
        const filter = and(
          eq(a.realm, 'customer'),
          query.active === undefined ? undefined : eq(a.active, query.active),
          text ? or(ilike(a.name, text), ilike(a.email, text), ilike(a.phone, text)) : undefined,
        );
        const total = await db.$count(a, filter);
        const rows = await db
          .select()
          .from(a)
          .where(filter)
          .orderBy(desc(a.createdAt), desc(a.publicId))
          .limit(query.limit)
          .offset((query.page - 1) * query.limit);
        return buildPageResult(rows.map(directoryEntry), total, query.page, query.limit);
      }),
    async detail(staff: CommerceSession, id: string, page = 1) {
      const row = await repository.read(async (tx) => {
        await accountFor(tx, staff, 'staff');
        const [customer] = await tx.db
          .select()
          .from(tx.a)
          .where(and(eq(tx.a.realm, 'customer'), eq(tx.a.publicId, publicId(id))));
        if (!customer) throw NotFound('Customer not found');
        return customer;
      });
      const data = summary && (await summary({ accountId: row.id, publicId: row.publicId }, page));
      return data
        ? { customer: directoryEntry(row), ...data }
        : { customer: directoryEntry(row), orderSummary: 'unavailable' as const };
    },
  };
}

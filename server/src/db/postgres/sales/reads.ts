import { and, asc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { ORDER_STATUS, PAYMENT_STATUS } from '../../../config/constants.js';
import { BadRequest, Forbidden, NotFound } from '../../../errors/httpErrors.js';
import { canDownloadInvoice } from '../../../domain/paymentWorkflow.js';
import { buildPageResult } from '../../../utils/pagination.js';
import { adminListOrdersQuerySchema, listMyOrdersQuerySchema } from '../../../validators/order.validators.js';
import { accountFor, bdt, escapeLike, type CommerceRepository, type CommerceSession, type Scope } from '../commerce/repository.js';
import type { CustomerSummaryReader } from '../commerce/customer.js';
import type { SalesTables } from './schema.js';
import { orderPublicId, staffRecoveryFilter } from './recovery.js';
import { assetScope } from '../assets/lifecycle.js';
import { b2PublicProvider } from '../assets/providerNames.js';

export type Order = SalesTables['orders']['$inferSelect'];
export type Claim = SalesTables['claims']['$inferSelect'];
type Entry = { order: Order; claim: Claim; customer: string };

export function orderRows({ db, s, a }: Scope) {
  return db.select({ order: s.orders, claim: s.claims, customer: a.publicId }).from(s.orders)
    .innerJoin(s.claims, eq(s.claims.orderId, s.orders.id)).innerJoin(a, eq(a.id, s.orders.owner));
}

function groupByOrder<T extends { orderId: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const records = grouped.get(row.orderId) ?? [];
    records.push(row);
    grouped.set(row.orderId, records);
  }
  return grouped;
}

export async function orderViews(tx: Scope, entries: Entry[]) {
  if (!entries.length) return [];
  const { db, s } = tx;
  const ids = entries.map(({ order }) => order.id);
  const lines = groupByOrder(await db.select().from(s.lines).where(inArray(s.lines.orderId, ids)).orderBy(asc(s.lines.position)));
  const references=[...new Set([...lines.values()].flatMap(rows=>rows.flatMap(row=>row.image?.startsWith('https://res.cloudinary.com/')?[row.image]:[])))];
  const aliases=new Map<string,string>();
  if(references.length&&tx.t.schema.schemaName==='priyopet_commerce'){
    const {f}=assetScope(tx);
    const rows=await db.select({source:f.urls.url,id:f.assets.providerKey}).from(f.urls).innerJoin(f.assets,eq(f.assets.id,f.urls.assetId))
      .where(and(inArray(f.urls.url,references),eq(f.urls.evidence,'approved-alias'),eq(f.assets.provider,b2PublicProvider),
        eq(f.assets.visibility,'public'),eq(f.assets.purpose,'product'),eq(f.assets.state,'Available'),eq(f.assets.ownership,'attested')));
    for(const row of rows)aliases.set(row.source,'/api/files/b2-images/'+row.id);
  }
  const history = groupByOrder(await db.select().from(s.history).where(inArray(s.history.orderId, ids)).orderBy(asc(s.history.position)));
  const decisions = new Map((await db.select().from(s.decisions).where(inArray(s.decisions.orderId, ids)))
    .map((row) => [row.orderId, row]));
  return entries.map(({ order, claim, customer }) => {
    const decision = decisions.get(order.id);
    return {
      _id: order.publicId, orderNumber: order.number, customerId: customer,
      items: (lines.get(order.id) ?? []).map((line) => ({
        productId: line.productPublicId, variantId: line.variantPublicId, name: line.name,
        image: line.image?(aliases.get(line.image)??line.image):'', variantLabel: line.variantLabel, quantity: line.quantity,
        unitPriceRegular: bdt(line.regular), unitPriceDiscounted: bdt(line.selling), lineTotal: bdt(line.total),
      })),
      shippingName: order.shippingName, shippingPhone: order.shippingPhone, shippingAddress: order.shippingAddress,
      shippingDistrict: order.shippingDistrict, notes: order.notes ?? '', subtotal: bdt(order.subtotal),
      deliveryCharge: bdt(order.delivery), total: bdt(order.total), orderStatus: order.status, isActive: order.active,
      paymentMethod: claim.method, paymentStatus: claim.status, paymentReference: claim.reference,
      paymentAmount: claim.amount === null ? undefined : bdt(claim.amount), paymentConfirmedByUser: claim.confirmedByCustomer,
      verifiedBy: decision?.operatorPublicId ?? undefined, verifiedAt: decision?.decisionAt ?? undefined,
      paymentRejectionReason: decision?.reason ?? undefined,
      statusHistory: (history.get(order.id) ?? []).map((row) => ({ status: row.status, at: row.at, changedBy: row.actorLabel })),
      stockRestorationStatus: order.restoration ?? undefined, stockRestorationIssue: order.restorationIssue ?? undefined,
      createdAt: order.createdAt, updatedAt: order.updatedAt,
    };
  });
}

export async function readOrder(tx: Scope, identity: { id?: string; uuid?: string; owner?: string }) {
  const { orders } = tx.s;
  const [entry] = await orderRows(tx).where(and(
    identity.id !== undefined ? eq(orders.publicId, orderPublicId(identity.id)) : eq(orders.id, identity.uuid!),
    identity.owner ? eq(orders.owner, identity.owner) : undefined,
  ));
  if (!entry) throw NotFound('Order not found');
  return (await orderViews(tx, [entry]))[0];
}

async function page(tx: Scope, input: { page: number; limit: number }, filter: SQL | undefined) {
  const { db, s } = tx;
  const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(s.orders)
    .innerJoin(s.claims, eq(s.claims.orderId, s.orders.id)).where(filter);
  const rows = await orderRows(tx).where(filter).orderBy(sql`${s.orders.createdAt} DESC NULLS LAST`, sql`${s.orders.publicId} DESC`)
    .limit(input.limit).offset((input.page - 1) * input.limit);
  return buildPageResult(await orderViews(tx, rows), count.n, input.page, input.limit);
}

async function summary({ db, s }: Scope, owner?: string) {
  const [totals] = await db.select({
    totalOrders: sql<number>`count(*)::int`,
    pendingOrders: sql<number>`count(*) filter (where ${s.orders.status} = 'Pending')::int`,
    completedOrders: sql<number>`count(*) filter (where ${s.orders.status} = 'Delivered')::int`,
    gross: sql<string>`coalesce(sum(coalesce(${s.claims.amount}, ${s.orders.total})) filter (where ${s.claims.status} = 'Verified'),0)::text`,
  }).from(s.orders).innerJoin(s.claims, eq(s.claims.orderId, s.orders.id))
    .where(owner ? eq(s.orders.owner, owner) : undefined);
  return { totalOrders: totals.totalOrders, pendingOrders: totals.pendingOrders,
    completedOrders: totals.completedOrders, totalSpent: bdt(BigInt(totals.gross)) };
}

export type CampaignReferenceLookup = (normalized: string) => Promise<boolean>;
const adminQuery = adminListOrdersQuerySchema.extend({ from: z.string().date().optional(), to: z.string().date().optional() });

async function staffHolds(tx: Scope, input: z.infer<typeof adminQuery>, search?: string, from?: Date, end?: Date) {
  if (input.orderStatus || input.paymentStatus) return buildPageResult([], 0, input.page, input.limit);
  const { s, db } = tx;
  const filter = and(staffRecoveryFilter(tx), search ? ilike(s.attempts.legacyId, search) : undefined,
    from ? gte(s.attempts.createdAt, from) : undefined, end ? lt(s.attempts.createdAt, end) : undefined);
  const total = await db.$count(s.attempts, filter);
  const rows = await db.select({ _id: s.attempts.legacyId, createdAt: s.attempts.createdAt }).from(s.attempts).where(filter)
    .orderBy(sql`${s.attempts.createdAt} DESC NULLS LAST`, sql`${s.attempts.legacyId} DESC`)
    .limit(input.limit).offset((input.page - 1) * input.limit);
  return buildPageResult(rows.map((row) => ({ ...row, kind: 'checkout-reconciliation' as const, checkoutState: 'Held' as const,
    requiresReview: true as const })), total, input.page, input.limit);
}

export function commerceOrderReads(repository: CommerceRepository, campaignReference?: CampaignReferenceLookup) {
  const customerSummary: CustomerSummaryReader = (customer, requestedPage) => repository.read(async (tx) => {
    const input = listMyOrdersQuerySchema.parse({ page: requestedPage, limit: 10 });
    const [stats, orders] = await Promise.all([summary(tx, customer.accountId), page(tx, input, eq(tx.s.orders.owner, customer.accountId))]);
    return { stats, recentOrders: orders.data, orderPage: orders.page, orderPages: orders.totalPages };
  });
  return {
    customerSummary,
    mySummary: (owner: CommerceSession) => repository.read(async (tx) => {
      const customer = await accountFor(tx, owner, 'customer');
      return summary(tx, customer.id);
    }),
    myOrders: (owner: CommerceSession, input: unknown) => repository.read(async (tx) => {
      const customer = await accountFor(tx, owner, 'customer');
      return page(tx, listMyOrdersQuerySchema.parse(input), eq(tx.s.orders.owner, customer.id));
    }),
    detail: (actor: CommerceSession, id: string) => repository.read(async (tx) => {
      const user = await accountFor(tx, actor, actor.realm);
      const filter = { id, owner: actor.realm === 'customer' ? user.id : undefined };
      return readOrder(tx, filter);
    }),
    staffDetail: async (actor: CommerceSession, id: string) => {
      const result = await repository.read(async (tx) => {
        await accountFor(tx, actor, 'staff');
        const view = await readOrder(tx, { id });
        const normalized = view.paymentReference.trim().toUpperCase();
        const [prior] = view.paymentStatus === 'Pending Verification' ? await tx.db.select({ id: tx.s.decisions.id })
          .from(tx.s.decisions).where(and(eq(tx.s.decisions.normalized, normalized), eq(tx.s.decisions.outcome, 'Verified'))).limit(1) : [];
        return { view, normalized, prior };
      });
      const paymentReferenceNeedsReview = result.view.paymentStatus === 'Pending Verification'
        ? Boolean(result.prior || await campaignReference?.(result.normalized)) : undefined;
      return { ...result.view, paymentReferenceNeedsReview };
    },
    staffOrders: (actor: CommerceSession, raw: unknown) => repository.read(async (tx) => {
      await accountFor(tx, actor, 'staff');
      const input = adminQuery.parse(raw);
      const { s } = tx;
      const search = input.search ? escapeLike(input.search) : undefined;
      if (input.from && input.to && input.from > input.to) throw BadRequest('Invalid date range');
      const from = input.from ? new Date(`${input.from}T00:00:00+06:00`) : undefined;
      const end = input.to ? new Date(new Date(`${input.to}T00:00:00+06:00`).getTime() + 86_400_000) : undefined;
      if (input.inventory === 'Checkout recovery') return staffHolds(tx, input, search, from, end);
      return page(tx, input, and(
        input.orderStatus ? eq(s.orders.status, input.orderStatus) : undefined,
        input.paymentStatus ? sql`${s.claims.status} = ${input.paymentStatus}` : undefined,
        input.inventory ? eq(s.orders.restoration, input.inventory === 'Restoration completed' ? 'Completed' : 'Pending') : undefined,
        input.inventory === 'Restoration unresolved' ? sql`${s.orders.restorationIssue} IS NOT NULL` : undefined,
        from ? gte(s.orders.createdAt, from) : undefined, end ? lt(s.orders.createdAt, end) : undefined,
        search ? or(ilike(s.orders.number, search), ilike(s.orders.shippingName, search), ilike(s.orders.shippingPhone, search), ilike(s.claims.reference, search)) : undefined,
      ));
    }),
    invoice: (actor: CommerceSession, id: string) => repository.read(async (tx) => {
      await accountFor(tx, actor, actor.realm);
      const order = await readOrder(tx, { id, owner: actor.realm === 'customer' ? actor.accountId : undefined });
      if (!canDownloadInvoice(order)) throw Forbidden('Invoice is only available for an eligible order with verified payment');
      const [snapshot] = await tx.db.select({ name: tx.s.orders.customerName, email: tx.s.orders.customerEmail,
        phone: tx.s.orders.customerPhone }).from(tx.s.orders).where(eq(tx.s.orders.publicId, order._id));
      return { order, customer: snapshot };
    }),
    dashboard: (actor: CommerceSession) => repository.read(async (tx) => {
      await accountFor(tx, actor, 'staff');
      const { s, t, a, db } = tx;
      const groups = await db.select({ order: s.orders.status, payment: s.claims.status, n: sql<number>`count(*)::int` })
        .from(s.orders).innerJoin(s.claims, eq(s.claims.orderId, s.orders.id)).groupBy(s.orders.status, s.claims.status);
      const byOrderStatus = Object.fromEntries(ORDER_STATUS.map((value) => [value, 0]));
      const byPaymentStatus = Object.fromEntries(PAYMENT_STATUS.map((value) => [value, 0]));
      for (const group of groups) {
        byOrderStatus[group.order] += group.n;
        byPaymentStatus[group.payment] += group.n;
      }
      const totals = await summary(tx);
      const [low] = await db.select({ n: sql<number>`count(distinct ${t.products.id})::int` }).from(t.products)
        .innerJoin(t.skus, eq(t.skus.productId, t.products.id)).innerJoin(t.balances, eq(t.balances.skuId, t.skus.id))
        .where(and(eq(t.products.enabled, true), isNull(t.products.archivedAt), eq(t.skus.enabled, true), eq(t.skus.retired, false),
          sql`(${t.skus.variantId} IS NOT NULL) = ${t.products.hasVariants}`, sql`${t.balances.onHand} <= 5`));
      return { totalOrders: totals.totalOrders, byOrderStatus, byPaymentStatus, revenue: totals.totalSpent,
        totalProducts: await db.$count(t.products, isNull(t.products.archivedAt)), lowStockProducts: low.n,
        newCustomers: await db.$count(a, and(eq(a.realm, 'customer'), gte(a.createdAt, new Date(Date.now() - 30 * 86_400_000)))) };
    }),
  };
}

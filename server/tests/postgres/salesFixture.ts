import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { createCommerceFixture } from './commerceFixture.js';
import { commerceCheckout } from '../../src/db/postgres/sales/checkout.js';
import { commerceOrderReads } from '../../src/db/postgres/sales/reads.js';
import { commerceOrderWorkflow } from '../../src/db/postgres/sales/workflow.js';
import { defineSalesTables } from '../../src/db/postgres/sales/schema.js';

export function submission(reference: string = randomUUID(), quote?: string, checkoutKey: string = randomUUID()) {
  return { paymentReference: reference, shippingName: 'Fixture Owner', shippingPhone: '01700000000',
    shippingAddress: 'Fixture delivery lane', shippingDistrict: 'Dhaka', paymentConfirmedByUser: true, quote, checkoutKey };
}

export async function createSalesFixture() {
  const f = await createCommerceFixture();
  const s = defineSalesTables(f.t, f.identity.tables.accounts);
  const checkout = commerceCheckout(f.repo);
  const reads = commerceOrderReads(f.repo, async (reference) => reference === 'CAMPAIGN-CLAIM');
  const workflow = commerceOrderWorkflow(f.repo);
  async function stock(publicId: string) {
    const product = await f.catalogue.detailAdmin(f.staff, publicId);
    return product.hasVariants ? product.variants.map((variant) => variant.stock) : product.stock;
  }
  async function snapshot() {
    return { orders: await f.db.$count(s.orders), attempts: await f.db.$count(s.attempts),
      claims: await f.db.$count(s.claims), decisions: await f.db.$count(s.decisions),
      deductions: await f.db.$count(s.movements, eq(s.movements.kind, 'Deduction')),
      restorations: await f.db.$count(s.movements, eq(s.movements.kind, 'Restoration')),
      history: await f.db.$count(s.history), intents: await f.db.$count(s.intents) };
  }
  return { ...f, s, checkout, reads, workflow, stock, snapshot };
}

export type SalesFixture = Awaited<ReturnType<typeof createSalesFixture>>;

import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { BadRequest, Conflict, NotFound } from '../../../errors/httpErrors.js';
import { hashToken } from '../../../utils/tokens.js';
import { makePublicId } from '../identity/tokens.js';
import {
  accountFor,
  bdt,
  commerceWrite,
  publicId,
  revision,
  type CommerceRepository,
  type CommerceSession,
  type Scope,
} from './repository.js';
import { productImages, productRow, skuRows, variantImage, webSku } from './catalogue.js';
import type { CommerceTables } from './schema.js';
import { shopSettings } from './settings.js';
import { hasPendingCheckout } from '../sales/recovery.js';

type Cart = CommerceTables['carts']['$inferSelect'];
export type CartSelection = { productId: string; variantId?: string | null };
export type PurchasedLine = { lineId: string; quantity: number };
const qty = z.number().int().safe().positive();

async function openCart(tx: Scope, accountId: string) {
  const { db, t } = tx;
  const [existing] = await db.select().from(t.carts).where(eq(t.carts.accountId, accountId));
  if (existing) return existing;
  const [created] = await db
    .insert(t.carts)
    .values({ accountId, publicId: makePublicId() })
    .returning();
  return created;
}

async function rows({ db, t }: Scope, cart: Cart) {
  return db
    .select({ line: t.cartLines, sku: t.skus, product: t.products, stock: t.balances.onHand,...webSku(t) })
    .from(t.cartLines)
    .innerJoin(t.products, eq(t.cartLines.productId, t.products.id))
    .innerJoin(t.skus, eq(t.cartLines.skuId, t.skus.id))
    .innerJoin(t.balances, eq(t.cartLines.skuId, t.balances.skuId))
    .where(eq(t.cartLines.cartId, cart.id))
    .orderBy(asc(t.cartLines.createdAt), asc(t.cartLines.lineId));
}

async function touch(tx: Scope, cart: Cart) {
  const [updated] = await tx.db
    .update(tx.t.carts)
    .set({ revision: cart.revision + 1, updatedAt: new Date() })
    .where(eq(tx.t.carts.id, cart.id))
    .returning();
  return updated;
}

function knownSku(row: Awaited<ReturnType<typeof rows>>[number]) {
  return (
    !row.sku.retired &&
    row.sku.enabled &&
    row.product.hasVariants === (row.sku.variantId !== null) &&
    row.sku.regularMinor !== null &&
    row.sku.sellingMinor !== null
  );
}

async function currentView(tx: Scope, cart: Cart, forCheckout = false) {
  const customer = await tx.db
    .select({ publicId: tx.a.publicId })
    .from(tx.a)
    .where(eq(tx.a.id, cart.accountId));
  if (forCheckout) {
    const ids = [...new Set((await rows(tx, cart)).map((row) => row.product.id))].sort();
    if (ids.length)
      await tx.db
        .select({ id: tx.t.products.id })
        .from(tx.t.products)
        .where(inArray(tx.t.products.id, ids))
        .orderBy(asc(tx.t.products.id))
        .for('update');
  }
  const lines = await rows(tx, cart);
  const settings = await shopSettings(tx, forCheckout);
  const pictures = await productImages(tx, [...new Set(lines.map((row) => row.product.id))]);
  const galleries = new Map<string, Set<string>>();
  for (const picture of pictures) {
    const urls = galleries.get(picture.productId) ?? new Set<string>();
    urls.add(picture.url);
    galleries.set(picture.productId, urls);
  }

  let subtotalMinor = 0n;
  const items = lines.map((row) => {
    const visible = row.allowed && row.product.enabled && !row.product.archivedAt;
    const valid = visible && knownSku(row);
    const unavailableReason = !visible
      ? 'পণ্যটি আর কেনা যাচ্ছে না'
      : !valid
        ? 'নির্বাচিত ধরনটি আর কেনা যাচ্ছে না'
        : row.stock < row.line.quantity
          ? 'চাওয়া পরিমাণ স্টকে নেই'
          : undefined;
    const selling = valid ? row.sku.sellingMinor! : 0n;
    const total = selling * BigInt(row.line.quantity);
    const gallery = galleries.get(row.product.id);
    subtotalMinor += total;
    return {
      lineId: row.line.lineId,
      productId: row.product.publicId,
      productSlug: visible ? row.product.slug : '',
      name: row.product.name + (valid && row.sku.label ? ' (' + row.sku.label + ')' : ''),
      image: gallery ? variantImage(row.sku, gallery) ?? gallery.values().next().value ?? '' : '',
      variantId: row.sku.variantId,
      variantLabel: valid ? row.sku.label : null,
      priceRegular: bdt(valid ? row.sku.regularMinor! : 0n),
      priceDiscounted: bdt(selling),
      quantity: row.line.quantity,
      lineTotal: bdt(total),
      availableStock: valid ? (row.pharmacy?Number(row.stock>0):row.stock) : 0,
      availabilityOnly: row.pharmacy || undefined,
      isAvailable: !unavailableReason,
      unavailableReason,
    };
  });
  const deliveryMinor = items.length ? settings.deliveryMinor : 0n;
  const totalMinor = subtotalMinor + deliveryMinor;
  const quote = hashToken(
    JSON.stringify([
      customer[0].publicId,
      cart.revision,
      settings.revision,
      bdt(deliveryMinor),
      lines.map(({ line, sku, product }, i) => [line.lineId, line.quantity, sku.id,
        sku.regularMinor?.toString(), sku.sellingMinor?.toString(), items[i].isAvailable,
        product.catalogRevision, product.inventoryRevision]),
    ]),
  );
  return {
    cartId: cart.id,
    accountId: cart.accountId,
    revision: cart.revision,
    feeRevision: settings.revision,
    targets: lines.map((row) => ({
      lineId: row.line.lineId,
      skuId: row.sku.id,
      productId: row.product.id,
      inventoryRevision: row.product.inventoryRevision,
      attributes: row.sku.attributes,
      quantity: row.line.quantity,
      regularMinor: row.sku.regularMinor,
      sellingMinor: row.sku.sellingMinor,
    })),
    subtotalMinor,
    deliveryMinor,
    totalMinor,
    itemCount: items.reduce((count, item) => count + BigInt(item.quantity), 0n),
    view: {
      items,
      subtotal: bdt(subtotalMinor),
      deliveryCharge: bdt(deliveryMinor),
      total: bdt(totalMinor),
      quote,
    },
  };
}

function selectedId(selection: CartSelection) {
  return {
    productId: publicId(selection.productId),
    variantId: selection.variantId == null ? null : publicId(selection.variantId),
  };
}

async function consume(tx: Scope, cart: Cart, purchased: readonly PurchasedLine[]) {
  const quantities = new Map<string, number>();
  for (const item of purchased) {
    if (!item.lineId || quantities.has(item.lineId)) throw BadRequest('Invalid purchased cart lines');
    quantities.set(item.lineId, qty.parse(item.quantity));
  }
  let changed = false;
  for (const { line } of await rows(tx, cart)) {
    const consumed = quantities.get(line.lineId);
    if (consumed === undefined) continue;
    if (consumed > line.quantity)
      throw Conflict('Cart quantities changed', ERROR_CODES.CHECKOUT_QUOTE_CHANGED);
    const filter = and(eq(tx.t.cartLines.cartId, cart.id), eq(tx.t.cartLines.lineId, line.lineId));
    if (consumed === line.quantity) await tx.db.delete(tx.t.cartLines).where(filter);
    else
      await tx.db
        .update(tx.t.cartLines)
        .set({ quantity: line.quantity - consumed, lineId: makePublicId(), updatedAt: new Date() })
        .where(filter);
    changed = true;
  }
  return changed ? (await touch(tx, cart)).revision : cart.revision;
}

export function commerceCart(repository: CommerceRepository) {
  function edit(
    owner: CommerceSession,
    expected: number | undefined,
    work: (tx: Scope, cart: Cart) => Promise<boolean>,
  ) {
    return commerceWrite(repository, async (tx) => {
      const account = await accountFor(tx, owner, 'customer', true);
      const cart = await openCart(tx, account.id);
      revision(expected, cart.revision, 'Your cart changed. Reload it before saving.');
      const changed = await work(tx, cart);
      return currentView(tx, changed ? await touch(tx, cart) : cart);
    });
  }
  return {
    get: (owner: CommerceSession) => edit(owner, undefined, async () => false),
    getWithRecovery: (owner: CommerceSession) => commerceWrite(repository, async (tx) => {
      const account = await accountFor(tx, owner, 'customer', true);
      const cart = await openCart(tx, account.id);
      const snapshot = await currentView(tx, cart);
      return { ...snapshot.view, hasPendingCheckout: await hasPendingCheckout(tx, account.id) };
    }),
    add: (owner: CommerceSession, input: CartSelection & { quantity: number }, expected?: number) =>
      edit(owner, expected, async (tx, cart) => {
        const selection = selectedId(input);
        const quantity = qty.parse(input.quantity);
        const product = await productRow(tx, selection.productId, true);
        if (!product.enabled) throw NotFound('Product not found');
        if (product.hasVariants && !selection.variantId) {
          throw Conflict('Please select a variant for this product', ERROR_CODES.VALIDATION_ERROR);
        }
        if (!product.hasVariants && selection.variantId) throw NotFound('Selected variant no longer exists');
        const row = (await skuRows(tx, [product.id],true)).find(
          (row) => row.sku.variantId === selection.variantId,
        );
        if (!row || row.sku.retired || !row.sku.enabled) throw NotFound('Selected variant is unavailable');
        if (row.sku.regularMinor === null || row.sku.sellingMinor === null)
          throw NotFound('Product pricing is unavailable');
        const filter = and(eq(tx.t.cartLines.cartId, cart.id), eq(tx.t.cartLines.skuId, row.sku.id));
        const [line] = await tx.db.select().from(tx.t.cartLines).where(filter);
        const total = BigInt(line?.quantity ?? 0) + BigInt(quantity);
        if (total > BigInt(row.stock))
          throw Conflict('Insufficient stock for this selection', ERROR_CODES.OUT_OF_STOCK);
        if (line)
          await tx.db
            .update(tx.t.cartLines)
            .set({ quantity: Number(total), updatedAt: new Date() })
            .where(filter);
        else
          await tx.db
            .insert(tx.t.cartLines)
            .values({
              cartId: cart.id,
              skuId: row.sku.id,
              productId: product.id,
              lineId: makePublicId(),
              quantity,
            });
        return true;
      }),
    setQuantity: (owner: CommerceSession, input: CartSelection & { quantity: number }, expected?: number) =>
      edit(owner, expected, async (tx, cart) => {
        const { productId, variantId } = selectedId(input);
        const quantity = qty.parse(input.quantity);
        const row = (await rows(tx, cart)).find(
          (row) => row.product.publicId === productId && row.sku.variantId === variantId,
        );
        if (!row) throw NotFound('Item not found in cart');
        if(!row.allowed) throw NotFound('Selected item is unavailable');
        if (row.line.quantity === quantity) return false;
        await tx.db
          .update(tx.t.cartLines)
          .set({ quantity, lineId: makePublicId(), updatedAt: new Date() })
          .where(and(eq(tx.t.cartLines.cartId, cart.id), eq(tx.t.cartLines.skuId, row.sku.id)));
        return true;
      }),
    remove: (owner: CommerceSession, input: CartSelection, expected?: number) =>
      edit(owner, expected, async (tx, cart) => {
        const { productId, variantId } = selectedId(input);
        const row = (await rows(tx, cart)).find(
          (row) => row.product.publicId === productId && row.sku.variantId === variantId,
        );
        if (!row) return false;
        await tx.db
          .delete(tx.t.cartLines)
          .where(and(eq(tx.t.cartLines.cartId, cart.id), eq(tx.t.cartLines.skuId, row.sku.id)));
        return true;
      }),
    clear: (owner: CommerceSession, expected?: number) =>
      edit(owner, expected, async (tx, cart) => {
        const removed = await tx.db
          .delete(tx.t.cartLines)
          .where(eq(tx.t.cartLines.cartId, cart.id))
          .returning({ lineId: tx.t.cartLines.lineId });
        return removed.length > 0;
      }),
    // Future checkout owns order idempotency. The caller can atomically post its
    // DB effects and consume this owner's quoted lines, under the same transaction.
    withCheckoutCart: <Result>(
      owner: CommerceSession,
      work: (input: {
        tx: Scope;
        snapshot: Awaited<ReturnType<typeof currentView>>;
        consume: (purchased: readonly PurchasedLine[]) => Promise<number>;
      }) => Promise<Result>,
      replay?: (tx: Scope) => Promise<{ result: Result } | undefined>,
    ) =>
      commerceWrite(repository, async (tx) => {
        const account = await accountFor(tx, owner, 'customer', true);
        const previous = await replay?.(tx);
        if (previous) return previous.result;
        let cart = await openCart(tx, account.id);
        const snapshot = await currentView(tx, cart, true);
        return work({
          tx,
          snapshot,
          consume: async (purchased) => {
            const next = await consume(tx, cart, purchased);
            cart = { ...cart, revision: next };
            return next;
          },
        });
      }),
  };
}

import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { readCheckoutKey, writeCheckoutKey } from '../../../src/lib/checkoutAttempt';
import { productInventoryEdit } from '../../../src/lib/productInventoryEdit';
import { refreshCustomerOrders } from '../../../src/lib/shopQueries';
import type { Product } from '../../../src/lib/api/types';

describe('Phase 2B browser inventory and checkout state', () => {
  it('reuses a checkout key after remount and keeps another account’s key separate', () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
    } as Storage;
    const access = () => storage;
    const blocked = () => { throw new Error('Browser storage blocked'); };
    writeCheckoutKey(access, 'customer-a', 'request-a');
    expect(readCheckoutKey(access, 'customer-a')).toBe('request-a');
    expect(readCheckoutKey(access, 'customer-b')).toBeNull();
    writeCheckoutKey(access, 'customer-b', 'request-b');
    writeCheckoutKey(access, 'customer-a', null);
    expect(readCheckoutKey(access, 'customer-a')).toBeNull();
    expect(readCheckoutKey(access, 'customer-b')).toBe('request-b');
    expect(readCheckoutKey(blocked, 'customer-a')).toBeNull();
    expect(() => writeCheckoutKey(blocked, 'customer-a', 'request-a')).not.toThrow();
  });

  it('sends stable variant IDs and only intentional stock changes from product edits', () => {
    const variant = { _id: 'stable', label: 'Small', priceRegular: 10, priceDiscounted: 8, stock: 100 };
    const product = { _id: 'product', stock: 200, variants: [variant], inventoryRevision: 5, catalogRevision: 2 } as Product;
    const input = { name: 'Collar', hasVariants: true, isEnabled: true, images: [], stock: 200, variants: [{ ...variant, label: 'Renamed' }] };
    const descriptionEdit = productInventoryEdit(product, input);
    expect(descriptionEdit.stock).toBeUndefined();
    expect(descriptionEdit.variants[0]).toMatchObject({ _id: 'stable', stock: undefined, label: 'Renamed' });
    expect(descriptionEdit).toMatchObject({ inventoryRevision: 5, catalogRevision: 2 });
    const stockEdit = productInventoryEdit(product, { ...input, variants: [{ ...variant, stock: 97 }] });
    expect(stockEdit.variants[0].stock).toBe(97);
  });

  it('refreshes the signed-in cart, order history and catalog without invalidating another account', () => {
    const client = new QueryClient();
    const key = (...parts: unknown[]) => ['private', 'customer', 'a', 1, ...parts];
    const cart = key('cart');
    const list = key('my-orders', { page: 1 });
    const order = key('my-order', 'order');
    const catalog = ['shop-products', 'featured'];
    const detail = ['product', 'collar'];
    const otherCart = ['private', 'customer', 'b', 2, 'cart'];
    for (const query of [cart, list, order, catalog, detail, otherCart]) client.setQueryData(query, 123);
    refreshCustomerOrders(client, key, 'order');
    for (const query of [cart, list, order, catalog, detail]) expect(client.getQueryState(query)?.isInvalidated).toBe(true);
    expect(client.getQueryState(otherCart)?.isInvalidated).toBe(false);
    client.clear();
  });
});

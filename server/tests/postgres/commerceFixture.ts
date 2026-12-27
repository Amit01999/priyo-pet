import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { createIdentityFixture } from './identityFixture.js';
import { defineCommerceTables } from '../../src/db/postgres/commerce/schema.js';
import { postgresCommerceRepository } from '../../src/db/postgres/commerce/repository.js';
import { commerceCatalogue } from '../../src/db/postgres/commerce/catalogue.js';
import { customerCommerce } from '../../src/db/postgres/commerce/customer.js';
import { commerceCart } from '../../src/db/postgres/commerce/cart.js';
import { commerceSettings } from '../../src/db/postgres/commerce/settings.js';

export async function createCommerceFixture() {
  const identity = await createIdentityFixture();
  const namespace = identity.schema + '_shop';
  if (!/^priyopet_fixture_[a-f0-9]{32}_shop$/.test(namespace))
    throw new Error('Unexpected fixture namespace');
  const sql = await readFile(new URL('../../drizzle-commerce/0000_commerce.sql', import.meta.url), 'utf8');
  const salesSql = await readFile(new URL('../../drizzle-sales/0000_shop_transactions.sql', import.meta.url), 'utf8');
  const t = defineCommerceTables(namespace, identity.tables.accounts);
  const repo = postgresCommerceRepository(identity.pool, t, identity.tables.accounts);
  try {
    await identity.pool.query(
      (sql + '\n' + salesSql)
        .replaceAll('"priyopet_commerce"', '"' + namespace + '"')
        .replaceAll('"priyopet_sales"', '"' + namespace + '_sales"')
        .replaceAll('"priyopet_identity"', '"' + identity.schema + '"'),
    );
    const password = randomBytes(16).toString('hex');
    const hash = await bcrypt.hash(password, 4);
    async function member(realm: 'customer' | 'staff' = 'customer', active = true) {
      const owner = await identity.legacy({ hash, realm, active });
      return { ...owner, accountId: owner.id };
    }
    const staff = await member('staff');
    const owner = await member();
    return {
      identity,
      t,
      repo,
      namespace,
      password,
      hash,
      member,
      owner,
      staff,
      pool: identity.pool,
      db: identity.db,
      catalogue: commerceCatalogue(repo),
      customer: customerCommerce(repo),
      cart: commerceCart(repo),
      settings: commerceSettings(repo),
      async dispose() {
        try {
          await identity.pool.query('DROP SCHEMA IF EXISTS "' + namespace + '_sales" CASCADE');
          await identity.pool.query('DROP SCHEMA IF EXISTS "' + namespace + '" CASCADE');
        } finally {
          await identity.dispose();
        }
      },
    };
  } catch (error) {
    try {
      await identity.pool.query('DROP SCHEMA IF EXISTS "' + namespace + '_sales" CASCADE');
      await identity.pool.query('DROP SCHEMA IF EXISTS "' + namespace + '" CASCADE');
    } finally {
      await identity.dispose();
    }
    throw error;
  }
}
export type CommerceFixture = Awaited<ReturnType<typeof createCommerceFixture>>;
export const simple = { name: 'Sample Cat Food', priceRegular: '19.95', priceDiscounted: '17.10', stock: 20 };
export const multiple = {
  name: 'নীল [Pet] বাটি',
  hasVariants: true,
  variants: [
    { label: 'Small', priceRegular: '15.00', priceDiscounted: '12.20', stock: 0 },
    { label: 'Large', priceRegular: '35.00', priceDiscounted: '25.35', stock: 50 },
  ],
};

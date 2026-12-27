import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/postgres/commerce/tables.ts',
  out: './drizzle-commerce',
  strict: true,
});

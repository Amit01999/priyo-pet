import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/postgres/sales/tables.ts',
  out: './drizzle-sales',
  strict: true,
});

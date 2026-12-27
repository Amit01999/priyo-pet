import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/postgres/identity/tables.ts',
  out: './drizzle-identity',
  strict: true,
});

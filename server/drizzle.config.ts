import { defineConfig } from 'drizzle-kit';

// File generation only. Connection and target checks live in the migration command.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/postgres/schema/index.ts',
  out: './drizzle',
  strict: true,
});

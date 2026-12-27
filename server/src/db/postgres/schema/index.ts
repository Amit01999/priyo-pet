import { pgSchema } from 'drizzle-orm/pg-core';

// Business tables are added in later phases. Proof tables never live here.
export const priyopetSchema = pgSchema('priyopet');

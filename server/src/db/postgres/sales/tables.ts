import { defineSalesTables } from './schema.js';
export const { orders, lines, claims, decisions, attempts, history, movements, exceptions, intents } = defineSalesTables();

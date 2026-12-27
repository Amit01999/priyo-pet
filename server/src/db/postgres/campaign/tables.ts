import { defineCampaignTables } from './schema.js';
import { defineAssetTables } from '../assets/schema.js';

export const { campaigns, days, bookings, slots, claims, decisions, operations, history, intents, exceptions } = defineCampaignTables();
export const { assets, urls, cleanup, exceptions: assetExceptions } = defineAssetTables();

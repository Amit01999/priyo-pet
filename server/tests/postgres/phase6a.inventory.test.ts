import { readFile } from 'node:fs/promises';
import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { mountedRoutes } from './contractRouteInventory.js';

vi.mock('../../src/config/env.js', () => ({ isTest: true, isProduction: false, env: { FRONTEND_URL: 'http://127.0.0.1:3000' } }));
vi.mock('../../src/notifications/index.js', () => ({ notificationProvider: {} }));
vi.mock('../../src/notifications/shopNotifications.js', () => ({}));
vi.mock('../../src/utils/cloudinary.js', () => ({ uploadImageBuffer: vi.fn(), confirmImageRemoval: vi.fn() }));

const inventory = new URL('../../../docs/upgrade/phase-03b-06a/api-contracts.json', import.meta.url);
type Endpoint = { id: string; method: string; path: string; classification: string; authentication: string; status: string };

export async function loadEndpointContracts() {
  const data = JSON.parse(await readFile(inventory, 'utf8')) as { endpoints: Endpoint[] };
  return data.endpoints;
}

describe('Phase 3B.6A mounted inventory', () => {
  it('compares complete explicit Express registrations, without contacting either database', async () => {
    const endpoints = await loadEndpointContracts();
    expect(mountedRoutes(createApp())).toEqual(endpoints.map(({ method,path }) => `${method} ${path}`).sort());
    expect(new Set(endpoints.map(({ id }) => id)).size).toBe(endpoints.length);
    expect(endpoints.filter(({ classification }) => classification === 'business')).toHaveLength(68);
    expect(endpoints.filter(({ classification }) => classification === 'health')).toHaveLength(1);
    expect(endpoints.every(({ status }) => !!status)).toBe(true);
  });

  it('keeps the health probe reachable and fails closed on an unregistered business route', async () => {
    const app = createApp();
    await request(app).get('/api/health').expect(200, { success: true, message: 'ok' });
    await request(app).get('/api/admin/campaigns').expect(401);
    await request(app).get('/api/customer/orders').expect(401);
    await request(app).get('/api/operations/migrate').expect(404);
  });
});

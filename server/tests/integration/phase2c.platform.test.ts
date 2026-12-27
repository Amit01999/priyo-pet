import { afterEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { createApp } from '../../src/app.js';
import { Appointment, Cart, Category, Customer, Order, Product, ShopSettings, SlotBlock } from '../../src/models/index.js';
import { OperationGuard } from '../../src/models/OperationGuard.model.js';
import { createAppointment, updateAppointmentStatus } from '../../src/services/appointment.service.js';
import { blockSlot, updateCampaignConfig } from '../../src/services/slotAdmin.service.js';
import { getShopSettings } from '../../src/services/shopSettings.service.js';
import { getCartView } from '../../src/services/cart.service.js';
import { checkout } from '../../src/services/checkout.service.js';
import { createAppointmentSchema } from '../../src/validators/appointment.validators.js';
import { createTestAdmin, createTestCampaign, validAppointmentPayload } from '../helpers/factories.js';

const app = createApp();
const staff = async () => {
  const { email, password } = await createTestAdmin();
  const login = await request(app).post('/api/admin/auth/login').send({ email, password }).expect(200);
  return `Bearer ${login.body.data.accessToken}`;
};

function latch() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

afterEach(() => vi.restoreAllMocks());

describe('Phase 2C customer administration and delivery', () => {
  it('returns the same explicit customer ID from search and detail and paginates beyond 50 customers', async () => {
    const authorization = await staff();
    await Customer.insertMany(Array.from({ length: 55 }, (_, i) => ({ name: `Directory Fixture ${i}`, email: `fixture-${i}@example.test`, passwordHash: 'unused' })));
    const response = await request(app).get('/api/admin/shop/customers?search=Directory%20Fixture&page=3&limit=20')
      .set('Authorization', authorization).expect(200);
    expect(response.body.data).toMatchObject({ total: 55, page: 3, totalPages: 3 });
    expect(response.body.data.data).toHaveLength(15);
    const customer = response.body.data.data[0];
    expect(customer).not.toHaveProperty('_id');
    expect(customer).not.toHaveProperty('passwordHash');
    const detail = await request(app).get(`/api/admin/shop/customers/${customer.id}`).set('Authorization', authorization).expect(200);
    expect(detail.body.data.customer).toEqual(customer);
    const legacy = await Customer.collection.insertOne({ name: 'Legacy Fixture', email: 'legacy@example.test', passwordHash: 'unused' });
    const legacyProfile = await request(app).get(`/api/admin/shop/customers/${legacy.insertedId}`).set('Authorization', authorization).expect(200);
    expect(legacyProfile.body.data.customer.isActive).toBe(false);
  });

  it('counts published history, rejected and unpaid states accurately and retains verified cancelled spending', async () => {
    const authorization = await staff();
    const customer = await Customer.create({ name: 'Profile Fixture', email: 'profile@example.test', passwordHash: 'unused', address: 'Test street', district: 'Test district' });
    const base = { customerId: customer._id, items: [], shippingName: 'Profile Fixture', shippingPhone: '01700000000',
      shippingAddress: 'Test street', shippingDistrict: 'Test district', subtotal: 90, deliveryCharge: 60, total: 150,
      paymentAmount: 150, paymentConfirmedByUser: true };
    const cases = [
      { orderStatus: 'Delivered', paymentStatus: 'Verified' },
      { orderStatus: 'Cancelled', paymentStatus: 'Verified', isActive: false },
      { orderStatus: 'Cancelled', paymentStatus: 'Rejected', isActive: false },
      { orderStatus: 'Pending', paymentStatus: 'Pending Verification' },
      { orderStatus: 'Pending', paymentStatus: 'Verified', checkoutState: 'Reserving' },
    ];
    await Order.insertMany(cases.map((fields, i) => ({ ...base, ...fields, orderNumber: `PROFILE-${i}`, paymentReference: `PROFILE-REF-${i}` })));
    const response = await request(app).get(`/api/admin/shop/customers/${customer.id}`).set('Authorization', authorization).expect(200);
    expect(response.body.data).toMatchObject({ customer: { id: customer.id, address: 'Test street' },
      stats: { totalOrders: 4, totalSpent: 300, pendingOrders: 1, completedOrders: 1 } });
    expect(response.body.data.recentOrders.map((order: { orderNumber: string }) => order.orderNumber)).not.toContain('PROFILE-4');
  });

  it('initializes one settings record, validates changes, and invalidates a quoted delivery charge', async () => {
    const authorization = await staff();
    const settings = await Promise.all(Array.from({ length: 10 }, () => getShopSettings()));
    expect(new Set(settings.map(setting => String(setting._id))).size).toBe(1);
    expect(await ShopSettings.countDocuments()).toBe(1);
    const path = '/api/admin/shop/settings';
    for (const value of [-1, null, '', true, 'bad', {}]) {
      await request(app).patch(path).set('Authorization', authorization).send({ deliveryChargeBdt: value }).expect(400);
    }
    const product = await Product.create({ name: 'Delivery product', slug: 'delivery-product', stock: 4, priceRegular: 100, priceDiscounted: 90 });
    const owner = new Types.ObjectId().toString();
    await Cart.create({ customerId: owner, items: [{ productId: product._id, quantity: 1 }] });
    const input = { shippingName: 'Quote Fixture', shippingPhone: '01700000000', shippingAddress: 'Test street',
      shippingDistrict: 'Test district', paymentReference: 'DELIVERY-REF-1', paymentConfirmedByUser: true as const };
    const original = await checkout(owner, input);
    expect(original.deliveryCharge).toBe(60);
    await Cart.updateOne({ customerId: owner }, { $set: { items: [{ productId: product._id, quantity: 1 }] } });
    const stale = await getCartView(owner);
    const saved = await request(app).patch(path).set('Authorization', authorization).send({ deliveryChargeBdt: 82.5 }).expect(200);
    expect(saved.body.data.deliveryChargeBdt).toBe(82.5);
    expect((await request(app).get('/api/public/shop/payment-info').expect(200)).body.data.deliveryChargeBdt).toBe(82.5);
    await expect(checkout(owner, { ...input, paymentReference: 'DELIVERY-REF-2', quote: stale.quote })).rejects.toMatchObject({ errorCode: 'CHECKOUT_QUOTE_CHANGED' });
    const revised = await getCartView(owner);
    expect(revised.total).toBe(172.5);
    expect((await Order.findById(original._id).lean())?.total).toBe(150);
    expect(await ShopSettings.countDocuments()).toBe(1);
  });

  it('preserves an existing noncanonical settings row instead of adding a second one', async () => {
    const legacy = await ShopSettings.create({ deliveryChargeBdt: 95 });
    const loaded = await getShopSettings();
    expect(loaded._id).toEqual(legacy._id);
    expect(loaded.deliveryChargeBdt).toBe(95);
    expect(await ShopSettings.countDocuments()).toBe(1);
  });
});

describe('Phase 2C campaign scheduling and export', () => {
  it('applies identical scoped filters and ordering to the list and both spreadsheet formats', async () => {
    const authorization = await staff();
    const campaign = await createTestCampaign({ maxSlotsPerDay: 30 });
    const other = await createTestCampaign({ slug: 'export-other' });
    const date = campaign.dates[0];
    const base = { ...createAppointmentSchema.parse(validAppointmentPayload({ appointmentDate: date })),
      appointmentTime: '09:00', bookingStatus: 'Confirmed', paymentMethod: 'bKash', paymentAmount: 70, source: 'admin-walkin',
      paymentStatus: 'Verified', consentTextVersion: 1, email: 'bengali@example.test', notes: '=HYPERLINK("example")' };
    const rows = Array.from({ length: 22 }, (_, i) => ({ ...base, campaignId: campaign._id, slotNumber: i + 1,
      guardianName: `বাংলা ${String(i).padStart(2, '0')}`, petName: `Export Match ${i}`, paymentReference: `MATCH-REF-${i}` }));
    await Appointment.insertMany([
      ...rows,
      { ...rows[0], slotNumber: 23, petName: 'Wrong payment', guardianName: 'MATCH WRONG PAYMENT', paymentStatus: 'Rejected', paymentReference: 'MATCH-REF-WRONG' },
      { ...rows[0], campaignId: other._id, guardianName: 'MATCH WRONG CAMPAIGN', paymentReference: 'MATCH-REF-OTHER' },
    ]);
    const path = `/api/admin/campaigns/${campaign.slug}/appointments`;
    const filters = { date, status: 'Confirmed', paymentStatus: 'Verified', search: 'MATCH-REF', sortBy: 'guardianName', sortOrder: 'asc' };
    const list = await request(app).get(path).query({ ...filters, limit: 2 }).set('Authorization', authorization).expect(200);
    expect(list.body.data.total).toBe(22);
    expect(list.body.data.data[0].guardianName).toBe('বাংলা 00');
    await request(app).get(`${path}/export`).query(filters).expect(401);
    const csv = await request(app).get(`${path}/export`).query({ ...filters, format: 'csv' }).set('Authorization', authorization).expect(200);
    expect(csv.text.split('\r\n')).toHaveLength(23);
    expect(csv.text).toContain('বাংলা 21');
    expect(csv.text).toContain(date);
    expect(csv.text).toContain("'=HYPERLINK");
    expect(csv.text).not.toContain('MATCH WRONG');
    const excel = await request(app).get(`${path}/export`).query({ ...filters, format: 'xlsx' }).set('Authorization', authorization)
      .buffer(true).parse((response, done) => {
        const data: Buffer[] = [];
        response.on('data', bytes => data.push(Buffer.from(bytes)));
        response.on('end', () => done(null, Buffer.concat(data)));
      }).expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(excel.body);
    const sheet = workbook.getWorksheet('Appointments')!;
    expect(sheet.rowCount).toBe(23);
    expect(sheet.getCell('A2').value).toBe('বাংলা 00');
    expect(sheet.getCell('O2').value).toBe(date);
    expect(sheet.getCell('S2').value).toBe("'=HYPERLINK(\"example\")");
  });

  it.each(['block', 'capacity'] as const)('serializes a booking against a concurrent %s and preserves released capacity', async action => {
    const campaign = await createTestCampaign({ maxSlotsPerDay: 8 });
    const date = campaign.dates[0];
    const reached = latch();
    const resume = latch();
    const native = Appointment.collection.insertOne.bind(Appointment.collection);
    vi.spyOn(Appointment.collection, 'insertOne').mockImplementationOnce(async (...args) => {
      reached.open(); await resume.wait; return native(...args);
    });
    const acquire = vi.spyOn(OperationGuard.collection, 'insertOne');
    const booking = createAppointment(campaign, createAppointmentSchema.parse(validAppointmentPayload({ appointmentDate: date, slotNumber: 8 })), { source: 'public' });
    await reached.wait;
    const competing = (action === 'block'
      ? blockSlot(campaign, date, 8, 'reserved', new Types.ObjectId().toString())
      : updateCampaignConfig(campaign, { maxSlotsPerDay: 7 })).catch(error => error);
    try { await vi.waitFor(() => expect(acquire.mock.calls.length).toBeGreaterThan(1)); }
    finally { resume.open(); }
    const appointment = await booking;
    expect(await competing).toMatchObject({ errorCode: action === 'block' ? 'SLOT_TAKEN' : 'CAPACITY_CONFLICT' });
    expect(await SlotBlock.countDocuments()).toBe(0);
    await updateAppointmentStatus(String(campaign._id), String(appointment._id), 'Cancelled');
    await blockSlot(campaign, date, 8, 'reserved', new Types.ObjectId().toString());
    const publicSlots = await request(app).get(`/api/public/campaigns/${campaign.slug}/slots`).query({ date }).expect(200);
    expect(publicSlots.body.data.slots[7]).toMatchObject({ status: 'blocked' });
    expect(publicSlots.body.data.slots[7]).not.toHaveProperty('blockReason');
    await expect(updateAppointmentStatus(String(campaign._id), String(appointment._id), 'Pending'))
      .rejects.toMatchObject({ errorCode: 'SLOT_BLOCKED' });
  });

  it('validates real dates, slot ranges and merged registration windows before writes', async () => {
    const authorization = await staff();
    const campaign = await createTestCampaign();
    const path = `/api/admin/campaigns/${campaign.slug}`;
    await request(app).get(`/api/public/campaigns/${campaign.slug}/slots?date=2026-02-30`).expect(400);
    await request(app).patch(`${path}/slots/block`).set('Authorization', authorization).send({ date: campaign.dates[0], slotNumber: 99 }).expect(409);
    await request(app).patch(`${path}/config`).set('Authorization', authorization).send({ registrationClosesAt: '2001-01-01T00:00:00Z' }).expect(400);
    await request(app).patch(`${path}/config`).set('Authorization', authorization).send({ slotDurationMinutes: 180 }).expect(400);
    expect(await SlotBlock.countDocuments()).toBe(0);
  });

  it('leaves the campaign guard in place after an ambiguous appointment write', async () => {
    const campaign = await createTestCampaign();
    const native = Appointment.collection.insertOne.bind(Appointment.collection);
    vi.spyOn(Appointment.collection, 'insertOne').mockImplementationOnce(async (...args) => {
      await native(...args);
      throw new Error('Test interruption after insert');
    });
    const input = createAppointmentSchema.parse(validAppointmentPayload({ appointmentDate: campaign.dates[0] }));
    await expect(createAppointment(campaign, input, { source: 'public' })).rejects.toThrow('Test interruption');
    expect(await Appointment.countDocuments({ campaignId: campaign._id })).toBe(1);
    expect(await OperationGuard.findById(`campaign:${campaign._id}`)).toBeTruthy();
  });
});

describe('Phase 2C product catalogue and HTTP validation', () => {
  it('ANDs category, stock, search and price on an eligible SKU and parses an explicit false', async () => {
    const active = await Category.create({ name: 'Active', slug: 'active' });
    const inactive = await Category.create({ name: 'Inactive', slug: 'inactive', isActive: false });
    const base = { hasVariants: true, categoryId: active._id, name: 'Collar Bengal' };
    const variant = (label: string, price: number, stock: number, extras = {}) => ({ label, priceRegular: price, priceDiscounted: price, stock, ...extras });
    await Product.insertMany([
      { ...base, slug: 'split', variants: [variant('Cheap', 40, 0), variant('Expensive', 200, 3)] },
      { ...base, slug: 'invalid', variants: [variant('Retired', 40, 3, { isRetired: true }), variant('Disabled', 40, 3, { isEnabled: false })] },
      { ...base, slug: 'matching', variants: [variant('Expensive', 200, 3), variant('Match', 40, 3)] },
      { ...base, slug: 'archived', archivedAt: new Date(), variants: [variant('Match', 40, 3)] },
      { ...base, slug: 'hidden-category', categoryId: inactive._id, variants: [variant('Match', 40, 3)] },
    ]);
    const path = '/api/public/shop/products';
    const filters = { categorySlug: 'active', minPrice: 30, maxPrice: 50, search: 'beng collar' };
    const strict = await request(app).get(path).query({ ...filters, inStockOnly: 'true' }).expect(200);
    expect(strict.body.data.total).toBe(1);
    expect(strict.body.data.data[0]).toMatchObject({ slug: 'matching', variants: [{ label: 'Match' }] });
    expect((await request(app).get(path).query({ ...filters, inStockOnly: 'false' }).expect(200)).body.data.total).toBe(2);
    expect((await request(app).get(path).query({ categorySlug: 'inactive' }).expect(200)).body.data.total).toBe(0);
    await request(app).get(`${path}/hidden-category`).expect(404);
    await request(app).get(path).query({ inStockOnly: 'maybe' }).expect(400);
    await request(app).get(path).query({ minPrice: 80, maxPrice: 10 }).expect(400);
  });

  it('sorts and paginates store and admin results and responds safely to invalid IDs and duplicates', async () => {
    const authorization = await staff();
    await Product.insertMany(Array.from({ length: 56 }, (_, i) => ({ name: `List ${String(i).padStart(2, '0')}`,
      slug: `list-${i}`, stock: 1, priceRegular: 100, priceDiscounted: 90 })));
    for (const prefix of ['/api/admin', '/api/public']) {
      const result = await request(app).get(`${prefix}/shop/products?sort=name&page=3&limit=25`).set('Authorization', authorization).expect(200);
      expect(result.body.data).toMatchObject({ total: 56, page: 3, totalPages: 3 });
      expect(result.body.data.data[0].slug).toBe('list-50');
    }
    await request(app).get('/api/admin/shop/products/not-an-id').set('Authorization', authorization).expect(404);
    await request(app).post('/api/admin/shop/products').set('Authorization', authorization)
      .send({ name: 'Duplicate', slug: 'list-1', priceRegular: 100, priceDiscounted: 90 }).expect(409);
    await request(app).post('/api/admin/shop/products').set('Authorization', authorization)
      .set('Content-Type', 'application/json').send('{').expect(400);
  });
});

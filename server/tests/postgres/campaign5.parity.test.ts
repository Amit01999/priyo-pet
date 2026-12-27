import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { asyncHandler } from '../../src/middlewares/asyncHandler.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { requireAuth } from '../../src/middlewares/requireAuth.js';
import adminCampaigns from '../../src/routes/admin/campaign.routes.js';
import publicCampaign from '../../src/routes/public/campaign.routes.js';
import publicAppointments from '../../src/routes/public/appointment.routes.js';
import * as merchandise from '../../src/controllers/adminProduct.controller.js';
import { Admin } from '../../src/models/Admin.model.js';
import { Campaign } from '../../src/models/Campaign.model.js';
import { Appointment } from '../../src/models/Appointment.model.js';
import { Product } from '../../src/models/Product.model.js';
import { ProductImageAsset } from '../../src/models/ProductImageAsset.model.js';
import { SlotBlock } from '../../src/models/SlotBlock.model.js';
import { Order } from '../../src/models/Order.model.js';
import { OperationGuard } from '../../src/models/OperationGuard.model.js';
import * as mongoAuth from '../../src/services/auth.service.js';
import { Unauthorized } from '../../src/errors/httpErrors.js';
import { fileAssets } from '../../src/db/postgres/assets/lifecycle.js';
import { createCampaign5Fixture, inputFor, type Campaign5Fixture } from './campaign5Fixture.js';
import { requireSession } from './identityFixture.js';

vi.mock('../../src/config/env.js', async () => {
  const { randomBytes } = await import('node:crypto');
  return { isTest: true, isProduction: false, env: { JWT_ACCESS_SECRET: randomBytes(32).toString('hex'), JWT_ACCESS_EXPIRES_IN: '15m',
    REFRESH_TOKEN_EXPIRES_IN_DAYS: 7, BKASH_MERCHANT_NUMBER: '01700000000', CLOUDINARY_CLOUD_NAME: 'synthetic-parity' } };
});
vi.mock('../../src/notifications/index.js', () => ({ notificationProvider: { sendBookingConfirmation: vi.fn(), sendStatusChange: vi.fn(),
  sendPaymentVerified: vi.fn(), sendPaymentRejected: vi.fn() } }));

const assetUrl = 'https://res.cloudinary.com/synthetic-parity/image/upload/v1/priyopet/products/upload.png';
const discardUrl = 'https://res.cloudinary.com/synthetic-parity/image/upload/v1/priyopet/products/discard.png';
const providerKey = 'priyopet/products/upload';
const discardKey = 'priyopet/products/discard';
const mocked = vi.hoisted(() => ({ remove: vi.fn(), upload: vi.fn() }));
vi.mock('../../src/utils/cloudinary.js', () => ({ uploadImageBuffer: mocked.upload, confirmImageRemoval: mocked.remove }));

const date = '2042-05-15';
let f: Campaign5Fixture;
let mongo: MongoMemoryServer | undefined;
let legacy: express.Express;
let sql: express.Express;
let tokens: [string,string];

beforeAll(async () => {
  f = await createCampaign5Fixture();
  mongo = await MongoMemoryServer.create({ instance: { storageEngine: 'wiredTiger' }, binary: { version: '7.0.24' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Admin.init(), Campaign.init(), Appointment.init(), Product.init(), ProductImageAsset.init(), SlotBlock.init(), Order.init(), OperationGuard.init()]);
  await Admin.create({ _id: f.staff.publicId, email: f.staff.email, name: 'Fixture staff', passwordHash: f.hash, role: 'admin' });
  const auth = await mongoAuth.login(f.staff.email, f.password);
  const ps = requireSession(await f.identity.auth.login('staff', f.staff.email, f.password));
  tokens = [auth.accessToken, ps.accessToken];
  for (const slug of ['parity-campaign','other-parity']) {
    const settings = { slug, title: 'Synthetic campaign', sponsor: 'Fixture sponsor', organizer: 'Fixture organizer', venue: 'Fixture clinic',
      venueMapQuery: 'Dhaka', dates: [date], dailyStartTime: '09:00', slotDurationMinutes: 20, maxSlotsPerDay: 5,
      registrationOpensAt: new Date('2020-01-01T00:00:00Z'), registrationClosesAt: new Date('2090-12-31T00:00:00Z') };
    await Campaign.create(settings);
    await f.campaign(slug, settings);
  }
  legacy = express().use(express.json()).use('/public/campaigns', publicCampaign).use('/public/campaigns', publicAppointments).use('/admin/campaigns', adminCampaigns);
  const receipt = (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.file = { buffer: Buffer.from('synthetic') } as Express.Multer.File;
    next();
  };
  legacy.post('/admin/images', requireAuth, receipt, merchandise.uploadImage);
  legacy.delete('/admin/images', requireAuth, merchandise.removeUploadedImage);
  legacy.post('/admin/products', requireAuth, merchandise.create);
  legacy.use(errorHandler);

  sql = express().use(express.json());
  const pub = express.Router({ mergeParams: true });
  const send = (res: express.Response, data: unknown, status = 200, message?: string) => res.status(status).json({ success: true, ...(message ? { message } : {}), data });
  pub.get('/', asyncHandler(async (req,res) => send(res, await f.schedule.detail(req.params.slug))));
  pub.get('/slots', asyncHandler(async (req,res) => send(res, await f.schedule.availability(req.params.slug,String(req.query.date)))));
  pub.post('/appointments', asyncHandler(async (req,res) => send(res, await f.appointments.register(req.params.slug,req.body),201,'Appointment request submitted')));
  sql.use('/public/campaigns/:slug', pub);
  async function staff(req: express.Request) {
    const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!bearer) throw Unauthorized('Missing access token');
    const user = await f.identity.auth.authenticate('staff', bearer);
    const account = await f.identity.repository.read.findAccount({ realm: 'staff', publicId: user.id });
    if (!account) throw Unauthorized();
    return { realm: 'staff' as const, accountId: account.id };
  }
  const admin = express.Router({ mergeParams: true });
  admin.get('/appointments', asyncHandler(async (req,res) => send(res, await f.reads.list(await staff(req),req.params.slug,req.query))));
  admin.post('/appointments', asyncHandler(async (req,res) => send(res, await f.appointments.walkIn(await staff(req),req.params.slug,req.body),201,'Walk-in appointment recorded')));
  admin.get('/appointments/export', asyncHandler(async (req,res) => {
    const out = await f.reads.export(await staff(req),req.params.slug,req.query);
    res.setHeader('Content-Type',out.type);
    res.send(typeof out.content === 'string' ? out.content : Buffer.from(out.content));
  }));
  admin.get('/appointments/:id', asyncHandler(async (req,res) => send(res, await f.reads.detail(await staff(req),req.params.slug,req.params.id))));
  admin.patch('/appointments/:id/status', asyncHandler(async (req,res) => send(res, await f.appointments.status(await staff(req),req.params.slug,req.params.id,req.body),200,'Status updated')));
  admin.patch('/appointments/:id/verify-payment', asyncHandler(async (req,res) => send(res, await f.appointments.verify(await staff(req),req.params.slug,req.params.id),200,'Payment verified, appointment confirmed')));
  admin.patch('/appointments/:id/reject-payment', asyncHandler(async (req,res) => send(res, await f.appointments.reject(await staff(req),req.params.slug,req.params.id,req.body),200,'Payment rejected, appointment cancelled')));
  admin.get('/appointments/:id/ticket.pdf', asyncHandler(async (req,res) => { res.type('pdf'); res.send(await f.reads.ticketPdf(await staff(req),req.params.slug,req.params.id)); }));
  admin.patch('/slots/block', asyncHandler(async (req,res) => { await f.schedule.block(await staff(req),req.params.slug,req.body); res.json({ success: true, message: 'Slot blocked' }); }));
  admin.patch('/slots/unblock', asyncHandler(async (req,res) => { await f.schedule.unblock(await staff(req),req.params.slug,req.body); res.json({ success: true, message: 'Slot unblocked' }); }));
  admin.get('/dashboard/stats', asyncHandler(async (req,res) => send(res, await f.reads.dashboard(await staff(req),req.params.slug))));
  sql.use('/admin/campaigns/:slug', admin);

  const assets = fileAssets(f.repo, { confirmDraft: async (token) => ({ provider: 'cloudinary:synthetic-parity',
    publicId: token === 'discard' ? discardKey : providerKey, url: token === 'discard' ? discardUrl : assetUrl }), remove: async () => 'removed', presence: async () => 'absent' });
  sql.post('/admin/images', asyncHandler(async (req,res) => send(res, await assets.registerDraft(await staff(req),req.body.token),201,'Image uploaded')));
  sql.delete('/admin/images', asyncHandler(async (req,res) => {
    const actor = await staff(req);
    const id = String(req.query.id);
    await assets.queue(actor,id);
    await assets.process(actor,id);
    res.json({ success: true, message: 'Image deleted' });
  }));
  sql.post('/admin/products', asyncHandler(async (req,res) => send(res, await f.catalogue.createProduct(await staff(req),req.body),201,'Product created')));
  sql.use(errorHandler);
}, 60_000);
afterAll(async () => { try { await mongoose.disconnect(); await mongo?.stop(); } finally { await f?.cleanup(); } });

async function pair(method: 'get' | 'patch' | 'post', paths: string | [string,string], code: number, raw?: unknown, secure = true) {
  const a = request(legacy)[method](typeof paths === 'string' ? paths : paths[0]);
  const b = request(sql)[method](typeof paths === 'string' ? paths : paths[1]);
  if (secure) { a.set('Authorization', `Bearer ${tokens[0]}`); b.set('Authorization', `Bearer ${tokens[1]}`); }
  if (raw !== undefined) { a.send(raw as object); b.send(raw as object); }
  return Promise.all([a.expect(code),b.expect(code)]);
}

const pub = '/public/campaigns/parity-campaign';
const admin = '/admin/campaigns/parity-campaign';
const fields = (value: Record<string, unknown>) => Object.fromEntries(['appointmentDate','appointmentTime','slotNumber','bookingStatus','paymentStatus','paymentAmount','verifiedBy'].map((key) => [key,value[key]]));

it('matches configuration, availability, slot blocking, public registration, walk-in and unauthorized envelopes', async () => {
  const [c,p] = await pair('get',pub,200,undefined,false);
  expect(p.body).toEqual(c.body);
  await pair('patch',`${admin}/slots/block`,200,{ date,slotNumber:5,reason:'Staff note' });
  const [a,b] = await pair('get',`${pub}/slots?date=${date}`,200,undefined,false);
  expect(b.body).toEqual(a.body);
  const [b1,b2] = await pair('post',`${pub}/appointments`,409,inputFor('Blocked fixture',5,date),false);
  expect(b2.body.errorCode).toBe(b1.body.errorCode);
  await pair('patch',`${admin}/slots/unblock`,200,{ date,slotNumber:5 });
  const [pa,pb] = await pair('post',`${pub}/appointments`,201,inputFor('Public fixture',1,date),false);
  expect(fields(pb.body.data)).toEqual(fields(pa.body.data));
  expect(pb.body.data.id).toMatch(/^[a-f\d]{24}$/);
  const [wa,wb] = await pair('post',`${admin}/appointments`,201,inputFor('Walk-in fixture',2,date));
  expect(fields(wb.body.data)).toEqual(fields(wa.body.data));
  await pair('get',`${admin}/appointments`,401,undefined,false);
});

it('matches decisions, cancel/reopen, dashboard, export contents and ticket eligibility', async () => {
  const raw = inputFor('বাংলা fixture',3,date);
  const [pa,pb] = await pair('post',`${pub}/appointments`,201,raw,false);
  const paths: [string,string] = [`${admin}/appointments/${pa.body.data.id}`,`${admin}/appointments/${pb.body.data.id}`];
  const append = (suffix: string): [string,string] => [`${paths[0]}/${suffix}`,`${paths[1]}/${suffix}`];
  await pair('get',append('ticket.pdf'),403);
  const [a,b] = await pair('patch',append('verify-payment'),200,{});
  expect(fields(b.body.data)).toEqual(fields(a.body.data));
  const ticket = await pair('get',append('ticket.pdf'),200);
  for (const item of ticket) expect(item.body.subarray(0,4).toString()).toBe('%PDF');
  for (const bookingStatus of ['Cancelled','Pending']) {
    const [x,y] = await pair('patch',append('status'),200,{ bookingStatus });
    expect(fields(y.body.data)).toEqual(fields(x.body.data));
  }
  const [ra,rb] = await pair('post',`${pub}/appointments`,201,inputFor('Rejection fixture',4,date),false);
  const [x,y] = await pair('patch',[`${admin}/appointments/${ra.body.data.id}/reject-payment`,`${admin}/appointments/${rb.body.data.id}/reject-payment`],200,{ reason:'Fixture reason' });
  expect(fields(y.body.data)).toEqual(fields(x.body.data));
  const [la,lb] = await pair('get',`${admin}/appointments?search=${raw.paymentReference}&limit=1`,200);
  expect(lb.body.data.total).toBe(la.body.data.total);
  const [da,db] = await pair('get',`${admin}/dashboard/stats`,200);
  expect(db.body.data).toMatchObject({ byStatus:da.body.data.byStatus, byPaymentStatus:da.body.data.byPaymentStatus, dayBreakdown:da.body.data.dayBreakdown });
  const [ca,cb] = await pair('get',`${admin}/appointments/export?search=${raw.paymentReference}`,200);
  for (const item of [ca,cb]) expect(item.text).toContain('বাংলা fixture');
  const binary = await pair('get',`${admin}/appointments/export?format=xlsx`,200);
  for (const item of binary) expect(item.headers['content-type']).toContain('spreadsheetml');
});

it('matches mocked upload envelope, saved product image association and authorized draft cleanup', async () => {
  mocked.upload.mockResolvedValueOnce({ publicId: providerKey,url: assetUrl }).mockResolvedValueOnce({ publicId: discardKey,url: discardUrl });
  mocked.remove.mockResolvedValue(true);
  const [a,b] = await pair('post','/admin/images',201,{ token:'upload' });
  expect(b.body.data).toMatchObject(a.body.data);
  const [pa,pb] = await pair('post','/admin/products',201,{ name:'Asset parity product', priceRegular:20, priceDiscounted:14, stock:5,images:[assetUrl] });
  expect(pb.body.data.images).toEqual(pa.body.data.images);
  const [d1,d2] = await pair('post','/admin/images',201,{ token:'discard' });
  const removed = await Promise.all([request(legacy).delete('/admin/images').query({publicId:d1.body.data.publicId}).set('Authorization',`Bearer ${tokens[0]}`).expect(200),
    request(sql).delete('/admin/images').query({id:d2.body.data.id}).set('Authorization',`Bearer ${tokens[1]}`).expect(200)]);
  expect(removed[0].body).toEqual(removed[1].body);
  expect(mocked.remove).toHaveBeenCalledWith(discardKey);
});

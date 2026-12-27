import express, { type Express, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { expect } from 'vitest';
import { asyncHandler } from '../../src/middlewares/asyncHandler.js';
import { errorHandler } from '../../src/middlewares/errorHandler.js';
import { notFound } from '../../src/middlewares/notFound.js';
import { AppError } from '../../src/errors/AppError.js';
import { BadRequest, NotFound, Unauthorized } from '../../src/errors/httpErrors.js';
import { ERROR_CODES } from '../../src/config/constants.js';
import { uploadSingleImage } from '../../src/middlewares/upload.js';
import { expectedSessionId, logoutRequest } from '../../src/utils/sessionRequest.js';
import { loginSchema } from '../../src/validators/auth.validators.js';
import { customerLoginSchema, registerSchema } from '../../src/validators/customerAuth.validators.js';
import { addCartItemSchema, removeCartItemSchema, updateCartItemSchema } from '../../src/validators/cart.validators.js';
import { adminListProductsQuerySchema, createProductSchema, listProductsQuerySchema, updateProductSchema } from '../../src/validators/shopCatalog.validators.js';
import { slotsQuerySchema, updateCampaignConfigSchema } from '../../src/validators/campaign.validators.js';
import { checkoutRecoverySchema } from '../../src/validators/order.validators.js';
import { numberInput, objectId } from '../../src/validators/primitives.js';
import { z } from 'zod';
import { commerceOrderReads } from '../../src/db/postgres/sales/reads.js';
import { commerceOrderWorkflow } from '../../src/db/postgres/sales/workflow.js';
import { commerceCheckout } from '../../src/db/postgres/sales/checkout.js';
import { shopInvoiceDocuments } from '../../src/db/postgres/sales/documents.js';
import { customerCommerce } from '../../src/db/postgres/commerce/customer.js';
import { campaignReferenceLookup } from '../../src/db/postgres/campaign/appointments.js';
import { fileAssets, type AssetProvider } from '../../src/db/postgres/assets/lifecycle.js';
import type { CommerceSession } from '../../src/db/postgres/commerce/repository.js';
import type { Campaign5Fixture } from './campaign5Fixture.js';
import type { IdentityFixture } from './identityFixture.js';

const bearer = (header?: string) => header?.startsWith('Bearer ') ? header.slice(7) : undefined;
const send = (res: Response, data?: unknown, status = 200, message?: string) =>
  res.status(status).json({ success: true, ...(message ? { message } : {}), ...(data === undefined ? {} : { data }) });
const noStore = (res: Response) => res.setHeader('Cache-Control', 'private, no-store');

export function mountContractIdentity(app: Express, auth: IdentityFixture['auth'], options: { secure?: boolean; days?: number } = {}) {
  for (const realm of ['staff', 'customer'] as const) {
    const staff = realm === 'staff';
    const member = staff ? 'admin' : 'customer';
    const path = `/api/${member}/auth`;
    const cookie = staff ? 'refreshToken' : 'customerRefreshToken';
    const flags = { path, secure: options.secure ?? false, httpOnly: true, sameSite: 'lax' as const };
    const router = express.Router();
    router.use((_req, res, next) => { noStore(res); next(); });
    function publish(res: Response, session: Awaited<ReturnType<typeof auth.refresh>>, status: number, message: string) {
      res.cookie(cookie, session.refreshToken, { ...flags, maxAge: (options.days ?? 7) * 86_400_000 });
      return send(res, { [member]: session.user, accessToken: session.accessToken, sessionId: session.sessionId }, status, message);
    }
    router.post('/login', asyncHandler(async (req, res) => {
      const input = (staff ? loginSchema : customerLoginSchema).parse(req.body);
      const result = await auth.login(realm, input.email, input.password);
      if (result.kind !== 'session') return send(res, result, 200, 'Additional authentication required');
      await auth.logout(realm, req.cookies[cookie]);
      return publish(res, result, 200, 'Logged in');
    }));
    if (!staff) router.post('/register', asyncHandler(async (req, res) => {
      const result = await auth.registerCustomer(registerSchema.parse(req.body));
      await auth.logout(realm, req.cookies[cookie]);
      return publish(res, result, 201, 'Account created');
    }));
    router.post('/refresh', asyncHandler(async (req, res) => publish(res,
      await auth.refresh(realm, req.cookies[cookie], expectedSessionId(req)), 200, 'Session refreshed')));
    router.get('/me', asyncHandler(async (req, res) => {
      const token = bearer(req.headers.authorization);
      if (!token) throw Unauthorized('Missing access token');
      return send(res, { [member]: await auth.authenticate(realm, token) });
    }));
    router.post('/logout', asyncHandler(async (req, res) => {
      const input = logoutRequest(req);
      const clear = await auth.logout(realm, req.cookies[cookie], input.sessionId, bearer(req.headers.authorization));
      if (clear && !input.preserveCookie) res.clearCookie(cookie, flags);
      return send(res, undefined, 200, 'Logged out');
    }));
    app.use(path, router);
  }
}

type Handler = (actor: CommerceSession, req: Request, res: Response) => unknown | Promise<unknown>;
type UploadProvider = AssetProvider & { stageUpload(file: Express.Multer.File, actor: CommerceSession): Promise<string>; name: string };

export function postgresContractApp(f: Campaign5Fixture, provider: UploadProvider, config: { merchant: string }) {
  const app = express().use(express.json({ limit: '1mb' }), cookieParser());
  const sales = commerceOrderReads(f.repo, campaignReferenceLookup(f.repo));
  const workflow = commerceOrderWorkflow(f.repo);
  const checkout = commerceCheckout(f.repo);
  const customers = customerCommerce(f.repo, sales.customerSummary);
  const invoice = shopInvoiceDocuments(f.repo);
  const assets = fileAssets(f.repo, provider);
  const positivePage = z.coerce.number().int().min(1).default(1);
  const directory = z.object({ page: positivePage, limit: z.coerce.number().int().min(1).max(100).default(20), search: z.string().trim().max(200).optional() });
  const amount = z.object({ deliveryChargeBdt: numberInput.pipe(z.number().min(0).max(Number.MAX_SAFE_INTEGER)) }).strict();
  const cartRevision = z.object({ revision: z.number().int().safe().nonnegative().optional() });
  const slug = (req: Request) => req.params.slug;

  async function principal(req: Request, realm: CommerceSession['realm']) {
    const token = bearer(req.headers.authorization);
    if (!token) throw Unauthorized('Missing access token');
    const user = await f.identity.auth.authenticate(realm, token);
    const row = await f.identity.repository.read.findAccount({ realm, publicId: user.id });
    if (!row) throw Unauthorized();
    return { realm, accountId: row.id };
  }
  function protectedRoute(realm: CommerceSession['realm'], handle: Handler) {
    return asyncHandler(async (req, res) => {
      noStore(res);
      const actor = await principal(req, realm);
      if (req.path.startsWith('/api/admin/shop/') && req.params.id && !objectId.safeParse(req.params.id).success)
        throw NotFound('Record not found');
      await handle(actor, req, res);
    });
  }
  const customer = (f: Handler) => protectedRoute('customer', f);
  const staff = (f: Handler) => protectedRoute('staff', f);

  mountContractIdentity(app, f.identity.auth);
  app.get('/api/health', (_req,res) => send(res, undefined, 200, 'ok'));
  app.patch('/api/customer/auth/profile', customer(async (actor,req,res) => send(res, { customer: await customers.updateProfile(actor, req.body) }, 200, 'Profile updated')));
  app.get('/api/public/shop/products', asyncHandler(async (req,res) => send(res, await f.catalogue.list(listProductsQuerySchema.parse(req.query)))));
  app.get('/api/public/shop/products/:slug', asyncHandler(async (req,res) => send(res, await f.catalogue.detail(slug(req)))));
  app.get('/api/public/shop/categories', asyncHandler(async (_req,res) => send(res, await f.catalogue.categories())));
  app.get('/api/public/shop/payment-info', asyncHandler(async (_req,res) => send(res, { method: 'bKash', bkashNumber: config.merchant,
    deliveryChargeBdt: (await f.settings.read()).deliveryChargeBdt })));
  app.get('/api/customer/cart', customer(async (actor,_req,res) => send(res, await f.cart.getWithRecovery(actor))));
  app.post('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.add(actor, addCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Added to cart')));
  app.patch('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.setQuantity(actor, updateCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Cart updated')));
  app.delete('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.remove(actor, removeCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Item removed')));
  const orders = '/api/customer/orders';
  app.post(orders, customer(async (actor,req,res) => send(res, await checkout.submit(actor, req.body), 201, 'Order placed')));
  app.post(`${orders}/checkout/recover`, customer(async (actor,req,res) => send(res, await checkout.recover(actor,
    checkoutRecoverySchema.parse(req.body ?? {}).checkoutKey), 200, 'Order placed')));
  app.get(orders, customer(async (actor,req,res) => send(res, await sales.myOrders(actor, req.query))));
  app.get(`${orders}/summary`, customer(async (actor,_req,res) => send(res, await sales.mySummary(actor))));
  app.get(`${orders}/:id`, customer(async (actor,req,res) => send(res, await sales.detail(actor, req.params.id))));
  app.patch(`${orders}/:id/cancel`, customer(async (actor,req,res) => send(res, await workflow.cancel(actor, req.params.id), 200, 'Order cancelled')));
  const downloadInvoice: Handler = async (actor,req,res) => { const file = await invoice(actor, req.params.id); res.set(file.headers).send(file.body); };
  app.get(`${orders}/:id/invoice.pdf`, customer(downloadInvoice));

  const shop = '/api/admin/shop';
  app.get(`${shop}/products`, staff(async (actor,req,res) => send(res, await f.catalogue.listAdmin(actor, adminListProductsQuerySchema.parse(req.query)))));
  app.post(`${shop}/products`, staff(async (actor,req,res) => send(res, await f.catalogue.createProduct(actor, createProductSchema.parse(req.body)), 201, 'Product created')));
  app.post(`${shop}/products/upload-image`, (req,res,next) => {
    noStore(res);
    void principal(req, 'staff').then((actor) => { res.locals.uploader = actor; next(); }, next);
  }, uploadSingleImage('image'), asyncHandler(async (req,res) => {
    if (!req.file) throw BadRequest('No image file provided');
    const actor = res.locals.uploader as CommerceSession;
    const proof = await assets.registerDraft(actor, await provider.stageUpload(req.file, actor));
    return send(res, { url: proof.url, publicId: proof.publicId }, 201, 'Image uploaded');
  }));
  app.delete(`${shop}/products/upload-image`, staff(async (actor,req,res) => {
    if (typeof req.query.publicId !== 'string' || !req.query.publicId) throw BadRequest('publicId is required');
    const id = await assets.publicDraftId(actor, provider.name, req.query.publicId);
    await assets.queue(actor, id);
    if (await assets.process(actor, id) !== 'Removed')
      throw new AppError(502, 'Image cleanup is pending. Please retry.', ERROR_CODES.INTERNAL_ERROR);
    return send(res, undefined, 200, 'Image deleted');
  }));
  app.get(`${shop}/products/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.detailAdmin(actor, req.params.id))));
  app.patch(`${shop}/products/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.updateProductCompatible(actor, req.params.id,
    updateProductSchema.parse(req.body)), 200, 'Product updated')));
  app.delete(`${shop}/products/:id`, staff(async (actor,req,res) => { await f.catalogue.archiveProduct(actor, req.params.id); return send(res, undefined, 200, 'Product deleted'); }));
  app.get(`${shop}/categories`, staff(async (actor,_req,res) => send(res, await f.catalogue.categories(actor))));
  app.post(`${shop}/categories`, staff(async (actor,req,res) => send(res, await f.catalogue.createCategory(actor, req.body), 201, 'Category created')));
  app.patch(`${shop}/categories/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.updateCategory(actor, req.params.id, req.body), 200, 'Category updated')));
  app.delete(`${shop}/categories/:id`, staff(async (actor,req,res) => { await f.catalogue.archiveCategory(actor, req.params.id); return send(res, undefined, 200, 'Category deleted'); }));
  app.get(`${shop}/orders`, staff(async (actor,req,res) => send(res, await sales.staffOrders(actor, req.query))));
  app.get(`${shop}/orders/:id`, staff(async (actor,req,res) => send(res, await sales.staffDetail(actor, req.params.id))));
  app.post(`${shop}/orders/:id/recover-checkout`, staff(async (actor,req,res) => send(res, await checkout.recoverForStaff(actor, req.params.id), 200, 'Checkout recovered')));
  app.patch(`${shop}/orders/:id/status`, staff(async (actor,req,res) => send(res, await workflow.status(actor, req.params.id, req.body), 200, 'Order status updated')));
  app.patch(`${shop}/orders/:id/verify-payment`, staff(async (actor,req,res) => send(res, await workflow.verify(actor, req.params.id), 200, 'Payment verified, order approved')));
  app.patch(`${shop}/orders/:id/reject-payment`, staff(async (actor,req,res) => send(res, await workflow.reject(actor, req.params.id, req.body ?? {}), 200, 'Payment rejected, order cancelled')));
  app.get(`${shop}/orders/:id/invoice.pdf`, staff(downloadInvoice));
  app.get(`${shop}/customers`, staff(async (actor,req,res) => send(res, await customers.list(actor, directory.parse(req.query)))));
  app.get(`${shop}/customers/:id`, staff(async (actor,req,res) => send(res, await customers.detail(actor, req.params.id, positivePage.parse(req.query.page)))));
  app.get(`${shop}/settings`, staff(async (_actor,_req,res) => send(res, await f.settings.read())));
  app.patch(`${shop}/settings`, staff(async (actor,req,res) => send(res, await f.settings.update(actor, amount.parse(req.body).deliveryChargeBdt), 200, 'Settings updated')));
  app.get(`${shop}/dashboard/stats`, staff(async (actor,_req,res) => send(res, await sales.dashboard(actor))));

  const pub = '/api/public/campaigns/:slug';
  app.get(pub, asyncHandler(async (req,res) => send(res, await f.schedule.detail(slug(req)))));
  app.get(`${pub}/slots`, asyncHandler(async (req,res) => send(res, await f.schedule.availability(slug(req), slotsQuerySchema.parse(req.query).date))));
  app.post(`${pub}/appointments`, asyncHandler(async (req,res) => send(res,
    await f.appointments.register(slug(req), req.body, req.get('Idempotency-Key')), 201, 'Appointment request submitted')));
  const camp = '/api/admin/campaigns';
  const scoped = `${camp}/:slug`;
  const ap = `${scoped}/appointments`;
  app.get(camp, staff(async (actor,_req,res) => send(res, (await f.reads.campaigns(actor)).filter((campaign) => campaign.isActive))));
  app.patch(`${scoped}/config`, staff(async (actor,req,res) => {
    // Legacy route supports only these four fields. Dates, fees and day overrides remain domain-only.
    await f.schedule.detail(slug(req));
    const parsed = updateCampaignConfigSchema.parse(req.body);
    const updated = await f.schedule.configure(actor, slug(req), parsed);
    const view = await f.schedule.detail(slug(req));
    return send(res, { slug: view.slug, title: view.title, sponsor: view.sponsor, organizer: view.organizer, venue: view.venue,
      venueMapQuery: view.venueMapQuery, dates: view.dates, dayStatus: view.dayStatus, dailyStartTime: view.dailyStartTime,
      slotDurationMinutes: view.slotDurationMinutes, maxSlotsPerDay: view.maxSlotsPerDay,
      registrationOpensAt: view.registrationOpensAt, registrationClosesAt: view.registrationClosesAt,
      _id: updated.publicId, isActive: updated.active, slotDurationLocked: updated.durationLocked,
      createdAt: updated.createdAt, updatedAt: updated.updatedAt }, 200, 'Campaign updated');
  }));
  app.patch(`${scoped}/day-status`, staff(async (actor,req,res) => { await f.schedule.dayStatus(actor, slug(req), req.body); return send(res, undefined, 200, `Day marked ${req.body.status}`); }));
  app.get(`${scoped}/slots`, staff(async (actor,req,res) => send(res, await f.schedule.availability(slug(req), slotsQuerySchema.parse(req.query).date, actor))));
  app.patch(`${scoped}/slots/block`, staff(async (actor,req,res) => { await f.schedule.block(actor, slug(req), req.body); return send(res, undefined, 200, 'Slot blocked'); }));
  app.patch(`${scoped}/slots/unblock`, staff(async (actor,req,res) => { await f.schedule.unblock(actor, slug(req), req.body); return send(res, undefined, 200, 'Slot unblocked'); }));
  app.get(`${scoped}/dashboard/stats`, staff(async (actor,req,res) => send(res, await f.reads.dashboard(actor, slug(req)))));
  app.get(ap, staff(async (actor,req,res) => send(res, await f.reads.list(actor, slug(req), req.query))));
  app.post(ap, staff(async (actor,req,res) => send(res, await f.appointments.walkIn(actor, slug(req), req.body, req.get('Idempotency-Key')), 201, 'Walk-in appointment recorded')));
  app.get(`${ap}/export`, staff(async (actor,req,res) => {
    const result = await f.reads.export(actor, slug(req), req.query);
    res.set({ 'Content-Type': result.type, 'Content-Disposition': `attachment; filename="${result.filename}"` });
    res.send(typeof result.content === 'string' ? result.content : Buffer.from(result.content));
  }));
  app.get(`${ap}/:id`, staff(async (actor,req,res) => send(res, await f.reads.detail(actor, slug(req), req.params.id))));
  app.patch(`${ap}/:id/status`, staff(async (actor,req,res) => send(res, await f.appointments.status(actor, slug(req), req.params.id, req.body), 200, 'Status updated')));
  app.patch(`${ap}/:id/notes`, staff(async (actor,req,res) => send(res, await f.appointments.notes(actor, slug(req), req.params.id, req.body), 200, 'Notes updated')));
  app.patch(`${ap}/:id/verify-payment`, staff(async (actor,req,res) => send(res, await f.appointments.verify(actor, slug(req), req.params.id), 200, 'Payment verified, appointment confirmed')));
  app.patch(`${ap}/:id/reject-payment`, staff(async (actor,req,res) => send(res, await f.appointments.reject(actor, slug(req), req.params.id, req.body ?? {}), 200, 'Payment rejected, appointment cancelled')));
  app.get(`${ap}/:id/ticket.pdf`, staff(async (actor,req,res) => {
    const file = await f.reads.ticketPdf(actor, slug(req), req.params.id);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="ticket-${req.params.id}.pdf"` }).send(file);
  }));
  app.delete(`${ap}/:id`, staff(async (actor,req,res) => { await f.appointments.archive(actor, slug(req), req.params.id); return send(res, undefined, 200, 'Appointment deleted'); }));
  return app.use(notFound, errorHandler);
}

export function contractPair(apps: [Express, Express]) {
  return async (method: 'get' | 'post' | 'patch' | 'delete', route: string | [string, string], status: number,
    options: { tokens?: [string, string]; body?: object | [object, object] } = {}) => {
    const results = await Promise.all(apps.map((app, i) => {
      const call = request(app)[method](Array.isArray(route) ? route[i] : route);
      if (options.tokens) call.set('Authorization', 'Bearer ' + options.tokens[i]);
      if (options.body) call.send(Array.isArray(options.body) ? options.body[i] : options.body);
      return call;
    }));
    const outcomes = results.map(({ status: code, body }) => ({ code, errorCode: body?.errorCode, errors: body?.errors }));
    expect(outcomes.map(({ code }) => code), method.toUpperCase() + ' ' + route + ' ' + JSON.stringify(outcomes)).toEqual([status, status]);
    return results;
  };
}

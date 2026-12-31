import express, { type Express, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { createRequire } from 'node:module';
import type { CommerceRepository } from '../commerce/repository.js';
import { commerceCatalogue } from '../commerce/catalogue.js';
import { commerceCart } from '../commerce/cart.js';
import { commerceSettings } from '../commerce/settings.js';
import { campaignSchedule } from '../campaign/schedule.js';
import { campaignReads } from '../campaign/reads.js';
import { campaignAppointments } from '../campaign/appointments.js';
import type { createIdentityService } from '../identity/service.js';
import type { IdentityRepository } from '../identity/repository.js';
import { mountWorkspace } from './workspace.js';
import { mountWhatsAppReceiver, type WhatsAppReceiver } from './messageTransports.js';
import { mountSmsGatewayReceiver } from './smsGateway.js';
import { publicDocumentStatus, verificationEnabled } from './verifications.js';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import { errorHandler } from '../../../middlewares/errorHandler.js';
import { notFound } from '../../../middlewares/notFound.js';
import { AppError } from '../../../errors/AppError.js';
import { BadRequest, Forbidden, NotFound, Unauthorized } from '../../../errors/httpErrors.js';
import { ERROR_CODES } from '../../../config/constants.js';
import { uploadSingleImage } from '../../../middlewares/upload.js';
import { expectedSessionId, logoutRequest } from '../../../utils/sessionRequest.js';
import { loginSchema } from '../../../validators/auth.validators.js';
import { customerLoginSchema, registerSchema } from '../../../validators/customerAuth.validators.js';
import { addCartItemSchema, removeCartItemSchema, updateCartItemSchema } from '../../../validators/cart.validators.js';
import { adminListProductsQuerySchema, createPostgresProductSchema, listProductsQuerySchema, updatePostgresProductSchema } from '../../../validators/shopCatalog.validators.js';
import { slotsQuerySchema, updateCampaignConfigSchema } from '../../../validators/campaign.validators.js';
import { checkoutRecoverySchema } from '../../../validators/order.validators.js';
import { objectId } from '../../../validators/primitives.js';
import { commerceOrderReads } from '../sales/reads.js';
import { commerceOrderWorkflow } from '../sales/workflow.js';
import { commerceCheckout } from '../sales/checkout.js';
import { shopInvoiceDocuments } from '../sales/documents.js';
import { customerCommerce } from '../commerce/customer.js';
import { customerPrivacy } from './customerPrivacy.js';
import { webReturns } from './webReturns.js';
import { withBusinessActor } from '../auditContext.js';
import { campaignReferenceLookup } from '../campaign/appointments.js';
import { fileAssets, type AssetProvider } from '../assets/lifecycle.js';
import type { CommerceSession, Scope } from '../commerce/repository.js';
import {directRoutes,mountLocalOpenApi} from './openapi.js';
import {cartRevision,changePassword,deliveryCharge,mfaChallenge,mfaEnrollment,positivePage,resetMfa,shopDirectory} from './requestInputs.js';
import type { PrivateUploadStore } from './privateUploadStore.js';
import type { PrivateObjectStore } from './privateObjects.js';
import { businessPayment, publicBusinessProfile } from './businessSettings.js';
import type { StorageUsage } from './b2Usage.js';
import { readOperatingPolicy } from './operatingPolicy.js';
import {directory,slots,mine,requestVisit} from './publicClinic.js';
import { publicEditorialContent } from './editorialContent.js';
import type { DocumentLogoReader } from './documentBranding.js';

const bearer = (header?: string) => header?.startsWith('Bearer ') ? header.slice(7) : undefined;
const send = (res: Response, data?: unknown, status = 200, message?: string) =>
  res.status(status).json({ success: true, ...(message ? { message } : {}), ...(data === undefined ? {} : { data }) });
const noStore = (res: Response) => res.setHeader('Cache-Control', 'private, no-store');

function mountIdentityRoutes(app: Express, auth: Identity, secure: boolean, registrationAllowed:()=>Promise<boolean>,cookieOrigin?: string) {
  const mounted=[];
  for (const realm of ['staff', 'customer'] as const) {
    const staff = realm === 'staff';
    const member = staff ? 'admin' : 'customer';
    const path = `/api/${member}/auth`;
    const cookie = (secure ? '__Secure-' : '') + (staff ? 'priyoPgStaffRefresh' : 'priyoPgCustomerRefresh');
    const flags = { path, secure, httpOnly: true, sameSite: 'lax' as const };
    const router = express.Router();
    router.use((req, res, next) => {
      noStore(res);
      if (cookieOrigin && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS' &&
          req.get('Origin') !== cookieOrigin) return next(Forbidden('Invalid request origin'));
      next();
    });
    function publish(res: Response, session: Awaited<ReturnType<typeof auth.refresh>>, status: number, message: string) {
      const maxAge = staff && auth.passwordOnlyStaff ? session.refreshLifetimeMs : 7 * 86_400_000;
      res.cookie(cookie, session.refreshToken, { ...flags, maxAge });
      return send(res, { [member]: session.user, accessToken: session.accessToken, sessionId: session.sessionId }, status, message);
    }
    router.post('/login', credentialLimiter(), asyncHandler(async (req, res) => {
      const input = (staff ? loginSchema : customerLoginSchema).parse(req.body);
      const result = await auth.login(realm, input.email, input.password);
      if (result.kind !== 'session') return send(res, result, 200, 'Additional authentication required');
      await auth.logout(realm, req.cookies[cookie]);
      return publish(res, result, 200, 'Logged in');
    }));
    if (!staff) router.post('/register', credentialLimiter(), asyncHandler(async (req, res) => {
      if(!await registrationAllowed())throw Forbidden('Online account registration is paused');
      const result = await auth.registerCustomer(registerSchema.parse(req.body));
      await auth.logout(realm, req.cookies[cookie]);
      return publish(res, result, 201, 'Account created');
    }));
    if (staff && auth && !auth.passwordOnlyStaff) {
      router.post('/mfa/challenge', credentialLimiter(), asyncHandler(async (req, res) => {
        const input = mfaChallenge.parse(req.body);
        return publish(res, await auth.completeChallenge(input.token, { kind: input.kind, value: input.code }), 200, 'Logged in');
      }));
      router.post('/mfa/enrollment', credentialLimiter(), asyncHandler(async (req, res) => {
        const input = mfaEnrollment.parse(req.body);
        return send(res, await auth.confirmEnrollment({ realm: 'staff', publicId: input.id }, input.token, input.code), 200, 'Authenticator enrolled');
      }));
      router.post('/mfa/reset/:id', credentialLimiter(), asyncHandler(async (req, res) => {
        if(process.env.PRIYOPET_SQL_MFA_RECOVERY_APPROVED!=='1') throw Forbidden('Staff recovery policy is awaiting approval');
        const access = bearer(req.headers.authorization);
        if (!access) throw Unauthorized('Missing access token');
        const input = resetMfa.parse(req.body);
        const target = objectId.parse(req.params.id);
        return send(res,await auth.resetEnrollment(access,input.password,{realm:'staff',publicId:target}),200,'Recovery enrollment prepared');
      }));
    }
    router.patch('/password', credentialLimiter(), asyncHandler(async (req, res) => {
      const token = bearer(req.headers.authorization);
      if (!token) throw Unauthorized('Missing access token');
      const input = changePassword.parse(req.body);
      await auth.changePassword(realm, token, input.current, input.next);
      res.clearCookie(cookie, flags);
      return send(res, undefined, 200, 'Password changed. Sign in again.');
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
    mounted.push(...directRoutes(router,path));
  }
  return mounted;
}

type Handler = (actor: CommerceSession&{generation:number}, req: Request, res: Response) => unknown | Promise<unknown>;
type UploadProvider = AssetProvider & { stageUpload(file: Express.Multer.File, actor: CommerceSession): Promise<string>; name: string };

type Identity = ReturnType<typeof createIdentityService>;
export type ApplicationDependencies = {
  repository: CommerceRepository;
  identity: { auth: Identity; repository: IdentityRepository };
  origin: string;
  merchant?: string;
  allowBusinessPayments?: boolean;
  provider?: UploadProvider;
  ready: () => Promise<boolean>;
  files?: express.Router;
  b2Files?: express.Router;
  storageUsage?:()=>Promise<StorageUsage>;
  documentLogo?:DocumentLogoReader;
  localProductOrigin?: string;
  httpsProxy?: boolean;
  vercel?: boolean;
  readOnly?: boolean;
  privateUploads?: PrivateUploadStore;
  privateObjects?: PrivateObjectStore|null;
  scheduled?: express.RequestHandler;
  delivery?: express.RequestHandler;
  campaignRegistration?: boolean;
  whatsappReceiver?: WhatsAppReceiver;
  smsReceiverSecret?: string;
  deliveryChannels?: readonly ('email'|'sms'|'whatsapp')[];
  documentation?:{swaggerUi?:string};
};

function credentialLimiter() {
  return rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
    handler: (_req, res) => { res.status(429).json({ success: false, message: 'Try again later', errorCode: 'RATE_LIMITED' }); },
  });
}

const helmet = createRequire(import.meta.url)('helmet') as typeof import('helmet').default;

export function createPostgresApplication(config: ApplicationDependencies) {
  const { repository: repo, identity, provider } = config;
  const app = express();
  app.disable('x-powered-by');
  const secure = config.httpsProxy === true || config.vercel === true;
  if (config.vercel) app.set('trust proxy', 1);
  else if (config.httpsProxy) app.set('trust proxy', 'loopback');
  app.use(helmet());
  app.use(cors({ origin: config.origin, credentials: true }));
  app.use((req, res, next) => {
    if (secure && !req.secure) {
      res.status(400).json({success:false,message:'HTTPS required',errorCode:'HTTPS_REQUIRED'});
      return;
    }
    const origin = req.get('Origin');
    if (origin && origin !== config.origin) {
      res.status(403).json({ success: false, message: 'Invalid request origin', errorCode: 'FORBIDDEN' });
      return;
    }
    if (config.readOnly && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
      noStore(res);
      res.status(503).json({ success: false, message: 'Business writes are unavailable during release verification', errorCode: 'RELEASE_READ_ONLY' });
      return;
    }
    next();
  });
  if(config.whatsappReceiver) mountWhatsAppReceiver(app,repo,config.whatsappReceiver);
  if(config.smsReceiverSecret!==undefined)mountSmsGatewayReceiver(app,repo,config.smsReceiverSecret);
  app.use(compression(), express.json({ limit: '1mb' }), cookieParser());
  const payment=(tx:Scope,channel:'shop'|'campaign')=>businessPayment(tx,channel,{enabled:!config.readOnly&&config.allowBusinessPayments!==false,
    legacyMerchant:config.merchant,legacyEnabled:channel==='shop'||!secure||Boolean(config.campaignRegistration)});
  const f = { repo, identity, catalogue: commerceCatalogue(repo), cart: commerceCart(repo),
    settings: commerceSettings(repo, { readOnly: config.readOnly }), schedule: campaignSchedule(repo, {payment:tx=>payment(tx,'campaign')}),
    reads: campaignReads(repo), appointments: campaignAppointments(repo) };
  const sales = commerceOrderReads(f.repo, campaignReferenceLookup(f.repo));
  const workflow = commerceOrderWorkflow(f.repo);
  const checkout = commerceCheckout(f.repo);
  const customers = customerCommerce(f.repo, sales.customerSummary);
  const privacy = customerPrivacy(f.repo);
  const returns = webReturns(f.repo);
  const invoice = shopInvoiceDocuments(f.repo);
  const assets = provider && fileAssets(f.repo, provider, undefined,
    config.localProductOrigin ? { localProductOrigin:config.localProductOrigin,providerName:provider.name } : undefined);
  const slug = (req: Request) => req.params.slug;

  async function principal(req: Request, realm: CommerceSession['realm']) {
    const token = bearer(req.headers.authorization);
    if (!token) throw Unauthorized('Missing access token');
    const row = await f.identity.auth.authenticatedAccount(realm, token);
    if (realm === 'staff' && row.staffRole !== 'admin' && row.staffRole !== 'superadmin') throw Forbidden();
    return { realm, accountId: row.id, generation:row.generation };
  }
  function protectedRoute(realm: CommerceSession['realm'], handle: Handler) {
    return asyncHandler(async (req, res) => {
      noStore(res);
      const actor = await principal(req, realm);
      if (req.path.startsWith('/api/admin/shop/') && req.params.id && !objectId.safeParse(req.params.id).success)
        throw NotFound('Record not found');
      const section=req.path.split('/')[4];
      const area=realm==='staff'?(req.path.startsWith('/api/admin/campaigns')?'clinical':
        section==='products'||section==='categories'?'inventory':
        section==='orders'?'billing':section==='customers'?'registry':section==='dashboard'?'reports':undefined):undefined;
      await withBusinessActor({id:actor.accountId,source:actor.realm,generation:actor.generation,area},()=>handle(actor,req,res));
    });
  }
  const customer = (f: Handler) => protectedRoute('customer', f);
  const staff = (f: Handler) => protectedRoute('staff', f);

  const registrationAllowed=()=>repo.read(async tx=>(await readOperatingPolicy(tx)).value.allowOnlineRegistration);
  const identityPaths=mountIdentityRoutes(app, identity.auth, secure, registrationAllowed,config.vercel ? config.origin : undefined);
  if (config.scheduled) app.get('/api/internal/maintenance', config.scheduled);
  if (config.delivery) app.get('/api/internal/delivery', config.delivery);
  if (config.files) app.use('/api/files', config.files);
  if (config.b2Files) app.use('/api/files', config.b2Files);
  app.get('/api/readiness', asyncHandler(async (_req, res) => {
    if (!(await config.ready())) throw new AppError(503, 'Database unavailable', ERROR_CODES.INTERNAL_ERROR);
    return send(res, undefined, 200, 'ready');
  }));
  if (verificationEnabled()) app.get('/api/document-verification/:reference', credentialLimiter(), asyncHandler(async (req,res)=>{
    noStore(res);
    return send(res,{status:await publicDocumentStatus(repo,req.params.reference)});
  }));
  mountWorkspace(app, config.identity, config.repository, {serverless:config.vercel,uploadStore:config.privateUploads,
    objectStore:config.privateObjects,storageUsage:config.storageUsage,documentLogo:config.documentLogo,
    deliveryChannels:config.deliveryChannels});
  app.get('/api/health', (_req,res) => send(res, undefined, 200, 'ok'));
  app.get('/api/public/clinic',asyncHandler(async (_req,res)=>{noStore(res);return send(res,await repo.read(directory));}));
  app.get('/api/public/clinic/slots',asyncHandler(async (req,res)=>{noStore(res);return send(res,await repo.read(tx=>slots(tx,req.query)));}));
  app.get('/api/customer/appointments',customer(async(actor,_req,res)=>send(res,await repo.read(tx=>mine(tx,actor)))));
  app.post('/api/customer/appointments',customer(async(actor,req,res)=>send(res,await requestVisit(repo,actor,req.body),201,'Appointment requested')));
  app.get('/api/public/editorial',asyncHandler(async (_req,res)=>send(res,await repo.read(publicEditorialContent))));
  app.get('/api/customer/preferences/locale', customer(async (actor, _req, res) => send(res, await customers.getLocale(actor))));
  app.patch('/api/customer/preferences/locale', customer(async (actor, req, res) => send(res, await customers.updateLocale(actor, req.body))));
  app.patch('/api/customer/auth/profile', customer(async (actor,req,res) => send(res, { customer: await customers.updateProfile(actor, req.body) }, 200, 'Profile updated')));
  app.get('/api/customer/privacy-requests',customer(async (actor,_req,res)=>send(res,await privacy.list(actor))));
  app.get('/api/customer/account-export',customer(async (actor,req,res)=>send(res,await privacy.exportShopAccount(actor,req.query))));
  app.post('/api/customer/privacy-requests',customer(async (actor,req,res)=>send(res,await privacy.create(actor,req.body),201)));
  app.post('/api/customer/privacy-requests/:id/download',customer(async (actor,req,res)=>{
    const asset=await privacy.download(actor,req.params.id);
    res.set({'Content-Type':'application/json','Content-Disposition':'attachment; filename="priyopet-contact-export.json"'}).send(asset);
  }));
  app.get('/api/public/shop/products', asyncHandler(async (req,res) => send(res, await f.catalogue.list(listProductsQuerySchema.parse(req.query)))));
  app.get('/api/public/shop/products/:slug', asyncHandler(async (req,res) => send(res, await f.catalogue.detail(slug(req)))));
  app.get('/api/public/shop/categories', asyncHandler(async (_req,res) => send(res, await f.catalogue.categories())));
  app.get('/api/public/business-profile',asyncHandler(async (_req,res)=>{
    res.set('Cache-Control','public, max-age=0, s-maxage=30');
    return send(res,await repo.read(publicBusinessProfile));
  }));
  app.get('/api/public/shop/payment-info', asyncHandler(async (_req,res) => {
    const method=await repo.read(tx=>payment(tx,'shop'));
    noStore(res);
    return send(res,{method:'bKash',bkashNumber:method.merchant,...(method.qrUrl?{qrUrl:method.qrUrl}:{}),deliveryChargeBdt:(await f.settings.read()).deliveryChargeBdt});
  }));
  app.get('/api/customer/cart', customer(async (actor,_req,res) => send(res, await f.cart.getWithRecovery(actor))));
  app.post('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.add(actor, addCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Added to cart')));
  app.patch('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.setQuantity(actor, updateCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Cart updated')));
  app.delete('/api/customer/cart/items', customer(async (actor,req,res) => send(res, (await f.cart.remove(actor, removeCartItemSchema.parse(req.body),
    cartRevision.parse(req.body).revision)).view, 200, 'Item removed')));
  const orders = '/api/customer/orders';
  app.post(orders, customer(async (actor,req,res) => {
    const method=await repo.read(tx=>payment(tx,'shop'));
    if(method.blocked||(secure&&!method.merchant))
      throw new AppError(503,'Checkout payment details are unavailable',ERROR_CODES.INTERNAL_ERROR);
    return send(res, await checkout.submit(actor, req.body), 201, 'Order placed');
  }));
  app.post(`${orders}/checkout/recover`, customer(async (actor,req,res) => send(res, await checkout.recover(actor,
    checkoutRecoverySchema.parse(req.body ?? {}).checkoutKey), 200, 'Order placed')));
  app.get(orders, customer(async (actor,req,res) => send(res, await sales.myOrders(actor, req.query))));
  app.get(`${orders}/summary`, customer(async (actor,_req,res) => send(res, await sales.mySummary(actor))));
  app.get(`${orders}/:id`, customer(async (actor,req,res) => send(res, await sales.detail(actor, req.params.id))));
  app.get(`${orders}/:id/returns`,customer(async (actor,req,res)=>send(res,await returns.read(actor,req.params.id))));
  app.post(`${orders}/:id/returns`,customer(async (actor,req,res)=>send(res,await returns.request(actor,req.params.id,req.body),201)));
  app.patch(`${orders}/:id/cancel`, customer(async (actor,req,res) => send(res, await workflow.cancel(actor, req.params.id), 200, 'Order cancelled')));
  const downloadInvoice: Handler = async (actor,req,res) => { const file = await invoice(actor, req.params.id); res.set(file.headers).send(file.body); };
  app.get(`${orders}/:id/invoice.pdf`, customer(downloadInvoice));

  const shop = '/api/admin/shop';
  app.get(`${shop}/products`, staff(async (actor,req,res) => send(res, await f.catalogue.listAdmin(actor, adminListProductsQuerySchema.parse(req.query)))));
  app.post(`${shop}/products`, staff(async (actor,req,res) => send(res, await f.catalogue.createProduct(actor, createPostgresProductSchema.parse(req.body)), 201, 'Product created')));
  app.post(`${shop}/products/upload-image`, (req,res,next) => {
    noStore(res);
    void principal(req,'staff').then(actor=>withBusinessActor({id:actor.accountId,source:'staff',
      generation:actor.generation,area:'inventory'},()=>repo.read(async()=>null))).then(()=>next(),next);
  }, uploadSingleImage('image'), staff(async (actor,req,res) => {
    if (!req.file) throw BadRequest('No image file provided');
    if (!provider || !assets) throw new AppError(503, 'Image upload is disabled', ERROR_CODES.INTERNAL_ERROR);
    const proof = await assets.registerDraft(actor, await provider.stageUpload(req.file, actor));
    return send(res, { url: proof.url, publicId: proof.publicId }, 201, 'Image uploaded');
  }));
  app.delete(`${shop}/products/upload-image`, staff(async (actor,req,res) => {
    if (typeof req.query.publicId !== 'string' || !req.query.publicId) throw BadRequest('publicId is required');
    if (!provider || !assets) throw new AppError(503, 'Image cleanup is disabled', ERROR_CODES.INTERNAL_ERROR);
    const id = await assets.publicDraftId(actor, provider.name, req.query.publicId);
    await assets.queue(actor, id);
    if (await assets.process(actor, id) !== 'Removed')
      throw new AppError(502, 'Image cleanup is pending. Please retry.', ERROR_CODES.INTERNAL_ERROR);
    return send(res, undefined, 200, 'Image deleted');
  }));
  app.get(`${shop}/products/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.detailAdmin(actor, req.params.id))));
  app.patch(`${shop}/products/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.updateProductCompatible(actor, req.params.id,
    updatePostgresProductSchema.parse(req.body)), 200, 'Product updated')));
  app.delete(`${shop}/products/:id`, staff(async (actor,req,res) => { await f.catalogue.archiveProduct(actor, req.params.id); return send(res, undefined, 200, 'Product deleted'); }));
  app.get(`${shop}/categories`, staff(async (actor,_req,res) => send(res, await f.catalogue.categories(actor))));
  app.post(`${shop}/categories`, staff(async (actor,req,res) => send(res, await f.catalogue.createCategory(actor, req.body), 201, 'Category created')));
  app.patch(`${shop}/categories/:id`, staff(async (actor,req,res) => send(res, await f.catalogue.updateCategory(actor, req.params.id, req.body), 200, 'Category updated')));
  app.delete(`${shop}/categories/:id`, staff(async (actor,req,res) => { await f.catalogue.archiveCategory(actor, req.params.id); return send(res, undefined, 200, 'Category deleted'); }));
  app.get(`${shop}/orders`, staff(async (actor,req,res) => send(res, await sales.staffOrders(actor, req.query))));
  app.get(`${shop}/orders/:id`, staff(async (actor,req,res) => send(res, await sales.staffDetail(actor, req.params.id))));
  app.get(`${shop}/orders/:id/returns`,staff(async (actor,req,res)=>send(res,await returns.read(actor,req.params.id))));
  app.post(`${shop}/orders/:id/returns`,staff(async (actor,req,res)=>send(res,await returns.request(actor,req.params.id,req.body),201)));
  app.post(`${shop}/orders/:id/returns/:returnId`,staff(async (actor,req,res)=>send(res,await returns.review(actor,req.params.id,req.params.returnId,req.body))));
  app.post(`${shop}/orders/:id/recover-checkout`, staff(async (actor,req,res) => send(res, await checkout.recoverForStaff(actor, req.params.id), 200, 'Checkout recovered')));
  app.patch(`${shop}/orders/:id/status`, staff(async (actor,req,res) => send(res, await workflow.status(actor, req.params.id, req.body), 200, 'Order status updated')));
  app.patch(`${shop}/orders/:id/verify-payment`, staff(async (actor,req,res) => send(res, await workflow.verify(actor, req.params.id), 200, 'Payment verified, order approved')));
  app.patch(`${shop}/orders/:id/reject-payment`, staff(async (actor,req,res) => send(res, await workflow.reject(actor, req.params.id, req.body ?? {}), 200, 'Payment rejected, order cancelled')));
  app.get(`${shop}/orders/:id/invoice.pdf`, staff(downloadInvoice));
  app.get(`${shop}/customers`, staff(async (actor,req,res) => send(res, await customers.list(actor, shopDirectory.parse(req.query)))));
  app.get(`${shop}/customers/:id`, staff(async (actor,req,res) => send(res, await customers.detail(actor, req.params.id, positivePage.parse(req.query.page)))));
  app.get(`${shop}/settings`, staff(async (_actor,_req,res) => send(res, await f.settings.read())));
  app.patch(`${shop}/settings`, staff(async (actor,req,res) => send(res, await f.settings.update(actor, deliveryCharge.parse(req.body).deliveryChargeBdt), 200, 'Settings updated')));
  app.get(`${shop}/dashboard/stats`, staff(async (actor,_req,res) => send(res, await sales.dashboard(actor))));

  const pub = '/api/public/campaigns/:slug';
  app.get(pub, asyncHandler(async (req,res) => send(res, await f.schedule.detail(slug(req)))));
  app.get(`${pub}/slots`, asyncHandler(async (req,res) => send(res, await f.schedule.availability(slug(req), slotsQuerySchema.parse(req.query).date))));
  app.post(`${pub}/appointments`, ...(secure?[credentialLimiter()]:[]), asyncHandler(async (req,res) => {
    const method=await repo.read(tx=>payment(tx,'campaign'));
    if(method.blocked||(secure&&!method.merchant))
      throw new AppError(503,'Online campaign registration is unavailable',ERROR_CODES.INTERNAL_ERROR);
    return send(res,await withBusinessActor({source:'public'},()=>f.appointments.register(slug(req),req.body,req.get('Idempotency-Key'))),
      201,'Appointment request submitted');
  }));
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
  if(config.documentation)mountLocalOpenApi(app,[...identityPaths,...[config.files,config.b2Files].flatMap(router=>router?directRoutes(router,'/api/files'):[])],
    config.documentation.swaggerUi);
  return app.use(notFound, errorHandler);
}

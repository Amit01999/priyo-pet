import type { Express, Request } from 'express';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { ERROR_CODES } from '../../../config/constants.js';
import { Conflict, Forbidden, Unauthorized } from '../../../errors/httpErrors.js';
import { asyncHandler } from '../../../middlewares/asyncHandler.js';
import { escapeLike, type CommerceRepository } from '../commerce/repository.js';
import { postgresErrorCode } from '../errors.js';
import type { IdentityService } from '../identity/service.js';
import { normalizeBdPhone, isValidBdPhone } from '../../../utils/phone.js';
import { calendarDate } from '../../../validators/primitives.js';
import { auditWorkspace, first, label, pagination, reception, registryRead, uuid, type ActionContext, type Role, type WorkspaceHandler } from './workspaceSupport.js';
import { mountClinic } from './clinic.js';
import { mountBusiness } from './business.js';
import { mountExtensions } from './extensions.js';
import { areaFor, mountGovernance, readWorkspaceSettings } from './governance.js';
import { mountBusinessSettings } from './businessSettings.js';
import { mountOperatingPolicy } from './operatingPolicy.js';
import { mountAppointmentMessageSettings } from './appointmentMessageSettings.js';
import { mountEditorialContent } from './editorialContent.js';
import type { StorageUsage } from './b2Usage.js';
import type { DocumentLogoReader } from './documentBranding.js';
import { mountClientReview } from './clientReview.js';
import { mountClinicalReview } from './clinicalReview.js';
import { mountOperationalReports } from './operationalReports.js';
import { mountStockReconciliation } from './stockReconciliation.js';
import { withBusinessActor } from '../auditContext.js';
import type { PrivateFileOptions } from './privateFiles.js';

const managers: Role[] = ['admin','superadmin'];
const bdPhone = z.string().trim().refine(isValidBdPhone, 'Enter a valid Bangladesh mobile number')
  .transform((value) => '+88' + normalizeBdPhone(value).slice(-11));
const clientFields = z.object({ name: z.string().trim().min(2).max(160), phone: bdPhone,
  whatsappPhone: z.union([bdPhone,z.literal('')]).optional(),
  email: z.string().email().max(254).or(z.literal('')).optional(), address: z.string().trim().max(400).default(''),
  notes: z.string().trim().max(2000).default(''),
  locale: z.enum(['en-BD','bn-BD']).default('bn-BD') });
const petFields = z.object({ name: label, species: label, breed: label.optional(), sex: z.enum(['male','female','unknown']),
  color:z.string().trim().max(120).optional(), microchip:z.string().trim().max(80).optional(),
  birthDate: calendarDate.optional(), notes: z.string().trim().max(1000).default('') });
const clientPatch = clientFields.partial().extend({ revision: z.number().int().nonnegative() }).strict();
const petIntake=petFields.extend({intakeWarning:z.string().trim().max(1000).optional()}).strict();
const petPatch = petFields.partial().extend({ revision: z.number().int().nonnegative() }).strict();
export const registryInputs={
  createClient:clientFields.extend({pet:petIntake.optional()}).strict(),
  editClient:clientPatch,createPet:petIntake,editPet:petPatch,
  directory:pagination.extend({samePhoneAs:uuid.optional()}),
};
export const auditDirectory=pagination.omit({search:true}).extend({
  action:z.string().trim().min(1).max(100).regex(/^[\w.-]+$/).optional(),
  source:z.enum(['recorded','staff','customer','public','automation']).optional(),
  date:calendarDate.optional(),
}).strict();
export const staffDirectory=pagination.extend({
  role:z.enum(['admin','superadmin','doctor','receptionist','manager']).optional(),
}).strict();

async function assessPhone(ctx:ActionContext,phone:string,existingId:string|null=null,unchanged=false) {
  const {tx}=ctx;
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,10)`);
  await tx.db.execute(sql`SELECT pg_advisory_xact_lock(30909,hashtext(${phone}))`);
  const match=await first<{duplicate:boolean}>(tx,sql`SELECT EXISTS(SELECT 1 FROM priyopet_workspace.clients
    WHERE phone=${phone} AND archived_at IS NULL AND id IS DISTINCT FROM ${existingId}::uuid) AS duplicate`);
  if(match.duplicate&&!unchanged&&process.env.PRIYOPET_SQL_CANONICAL_CLIENT_PHONE_APPROVED==='1'&&
    (await readWorkspaceSettings(tx)).settings.clientPhonePolicy==='block-new')
    throw Conflict('This phone requires a duplicate identity review before it can be assigned','WORKFLOW_CONFLICT');
  return match.duplicate;
}

function token(req: Request) {
  const value = req.get('Authorization');
  if (!value?.startsWith('Bearer ')) throw Unauthorized();
  return value.slice(7);
}

async function insertPet(ctx: ActionContext, client: string, data: z.infer<typeof petIntake>) {
  return first<{ id: string }>(ctx.tx, sql`INSERT INTO priyopet_workspace.pets
    (client_id,name,species,breed,sex,birth_date,color,microchip,notes,intake_warning,created_by,updated_at)
    VALUES (${client},${data.name},${data.species},${data.breed ?? null},${data.sex},${data.birthDate ?? null},
      ${data.color||null},${data.microchip||null},${data.notes},${data.intakeWarning||null},${ctx.actor},now())
    RETURNING id`);
}

export function mountWorkspace(app: Express, identity: { auth: IdentityService }, repository: CommerceRepository,
  privateFiles?: PrivateFileOptions&{storageUsage?:()=>Promise<StorageUsage>;documentLogo?:DocumentLogoReader}) {
  const api = '/api/workspace';
  const handle: WorkspaceHandler = (roles, handler, status = 200) => asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const principal = await identity.auth.authenticatedAccount('staff', token(req));
    const role = principal.staffRole;
    if (!role || !roles.includes(role)) throw Forbidden();
    try {
      const data = await withBusinessActor({id:principal.id,source:'staff'},()=>repository.transact(async (tx) => {
        const [active] = await tx.db.select({ id: tx.a.id }).from(tx.a).where(and(eq(tx.a.id, principal.id),
          eq(tx.a.realm,'staff'), eq(tx.a.active,true), eq(tx.a.generation,principal.generation), eq(tx.a.staffRole,role),
          isNull(tx.a.archivedAt))).for('share');
        if (!active) throw Unauthorized();
        const area=areaFor(req.path);
        if(area && role!=='superadmin') {
          await tx.db.execute(sql`SELECT pg_advisory_xact_lock_shared(30901,11)`);
          const blocked=await tx.db.execute(sql`SELECT 1 FROM priyopet_workspace.role_restrictions WHERE role=${role} AND area=${area}`);
          if(blocked.rows.length) throw Forbidden('This workspace area is restricted for your role');
        }
        return handler({ tx, actor: active.id, role, req, res });
      }));
      if (Buffer.isBuffer(data)) {
        res.status(status);
        // Vercel limits buffered responses. Chunk large already-authorized
        // attachments after the grant and audit transaction has committed.
        if (privateFiles?.serverless && data.length > 4 * 1024 * 1024) {
          for (let start = 0; start < data.length; start += 64 * 1024) res.write(data.subarray(start, start + 64 * 1024));
          res.end();
        } else res.send(data);
      }
      else res.status(status).json({ success: true, data });
    } catch (error) {
      const cause = (error as { cause?: unknown })?.cause ?? error;
      if (['23P01','23505','40001','40P01','55P03','P2101','P2102'].includes(postgresErrorCode(cause) ?? ''))
        throw Conflict('Conflicting change. Reload the record and try again.', ERROR_CODES.WORKFLOW_CONFLICT);
      throw error;
    }
  });

  app.get(api + '/capabilities', handle(['admin','superadmin','doctor','receptionist','manager'], async ({role}) => ({
    stockPosting:process.env.PRIYOPET_SQL_STOCK_POSTING_APPROVED==='1',
    financePosting:process.env.PRIYOPET_SQL_FINANCE_POSTING_APPROVED==='1',
    cashPosting:process.env.PRIYOPET_SQL_CASH_POLICY_APPROVED==='1',
    refundPosting:process.env.PRIYOPET_SQL_REFUND_POLICY_APPROVED==='1',
    returnDisposition:process.env.PRIYOPET_SQL_RETURN_DISPOSITION_APPROVED==='1',
    documentDelivery:process.env.PRIYOPET_SQL_DOCUMENT_DELIVERY_APPROVED==='1',
    discountPosting:process.env.PRIYOPET_SQL_DISCOUNT_POLICY_APPROVED==='1',
    refundAllocation:process.env.PRIYOPET_SQL_REFUND_ALLOCATION_APPROVED==='1',
    cashAdjustments:process.env.PRIYOPET_SQL_CASH_ADJUSTMENT_APPROVED==='1',
    inventoryLosses:process.env.PRIYOPET_SQL_INVENTORY_LOSS_POLICY_APPROVED==='1',
    prescriptionDispensing:process.env.PRIYOPET_SQL_PRESCRIPTION_DISPENSE_APPROVED==='1',
    auditDetails:role==='superadmin'&&process.env.PRIYOPET_SQL_AUDIT_DETAIL_APPROVED==='1',
  })));

  app.get(api + '/staff', handle(managers, async ({ tx, req }) => {
    const {page,limit,search,role}=staffDirectory.parse(req.query);
    const term=search?escapeLike(search):null;
    const result = await tx.db.execute(sql`SELECT public_id AS id, name,email,staff_role AS role,active
      FROM priyopet_identity.accounts WHERE realm='staff' AND archived_at IS NULL
      ${term?sql`AND (name ILIKE ${term} OR email ILIKE ${term})`:sql``}
      ${role?sql`AND staff_role=${role}`:sql``}
      ORDER BY name,public_id LIMIT ${limit} OFFSET ${(page - 1) * limit}`);
    return result.rows;
  }));
  app.post(api + '/staff', asyncHandler(async (req,res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.status(201).json({ success: true, data: await identity.auth.createStaff(token(req), req.body) });
  }));
  app.patch(api + '/staff/:id', asyncHandler(async (req,res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ success: true, data: await identity.auth.updateStaff(token(req), req.params.id, req.body) });
  }));
  app.get(api + '/audit', handle(managers, async ({tx, req}) => {
    const {page,limit,action,source,date}=auditDirectory.parse(req.query);
    return (await tx.db.execute(sql`SELECT w.id::text,w.action,w.resource_kind,w.resource_id,w.occurred_at,a.public_id AS actor,w.source
      FROM priyopet_workspace.audit w LEFT JOIN priyopet_identity.accounts a ON a.id=w.actor
      WHERE true ${action?sql`AND w.action ILIKE ${escapeLike(action)}`:sql``}
      ${source?sql`AND w.source=${source}`:sql``}
      ${date?sql`AND w.occurred_at >= (${date}::date::timestamp AT TIME ZONE 'Asia/Dhaka')
        AND w.occurred_at < ((${date}::date+1)::timestamp AT TIME ZONE 'Asia/Dhaka')`:sql``}
      ORDER BY w.id DESC LIMIT ${limit} OFFSET ${(page-1)*limit}`)).rows;
  }));
  app.get(api + '/audit/:id',handle(['superadmin'],async (ctx)=>{
    if(process.env.PRIYOPET_SQL_AUDIT_DETAIL_APPROVED!=='1') throw Forbidden('Detailed audit access requires privacy approval');
    const id=z.string().regex(/^[1-9]\d{0,18}$/).refine(value=>value.length<19||value<='9223372036854775807').parse(ctx.req.params.id);
    const row=await first(ctx.tx,sql`SELECT id::text,action,resource_kind,occurred_at,before_state,after_state
      FROM priyopet_workspace.audit WHERE id=${id}`);
    await auditWorkspace(ctx,'audit.viewed','audit');
    return row;
  }));

  app.get(api + '/clients', handle(registryRead, async ({ tx, req }) => {
    const query = registryInputs.directory.parse(req.query);
    const search = query.search ? escapeLike(query.search) : '%';
    const searchPhone = query.search && isValidBdPhone(query.search) ? bdPhone.parse(query.search) : '';
    const where = sql`WHERE c.archived_at IS NULL AND (c.name ILIKE ${search} OR c.phone ILIKE ${search} OR
      c.phone = ${searchPhone} OR EXISTS (SELECT 1 FROM priyopet_workspace.pets p WHERE p.client_id=c.id AND p.archived_at IS NULL AND p.name ILIKE ${search}))
      ${query.samePhoneAs?sql`AND EXISTS (SELECT 1 FROM priyopet_workspace.clients source
        WHERE source.id=${query.samePhoneAs} AND source.archived_at IS NULL AND source.phone=c.phone)`:sql``}`;
    const rows = (await tx.db.execute(sql`SELECT c.id,c.name,c.phone,c.email,c.locale,c.revision
      FROM priyopet_workspace.clients c ${where} ORDER BY c.name,c.id LIMIT ${query.limit} OFFSET ${(query.page-1)*query.limit}`)).rows;
    const totals = await first<{ total: number }>(tx, sql`SELECT count(*)::int AS total FROM priyopet_workspace.clients c ${where}`);
    return { ...totals, data: rows, page: query.page, limit: query.limit };
  }));
  app.post(api + '/clients', handle(reception, async (ctx) => {
    const { tx, actor, req } = ctx;
    const input=registryInputs.createClient.parse(req.body);
    const duplicatePhone=await assessPhone(ctx,input.phone);
    const person = await first<{ id: string }>(tx, sql`INSERT INTO priyopet_workspace.clients(name,phone,whatsapp_phone,email,address,notes,locale,created_by)
      VALUES (${input.name},${input.phone},${input.whatsappPhone||null},${input.email||null},${input.address},${input.notes},${input.locale},${actor})
      RETURNING id`);
    const pet = input.pet ? await insertPet(ctx, person.id, input.pet) : null;
    await auditWorkspace(ctx, 'client.created', 'client', person.id);
    if (pet) await auditWorkspace(ctx, 'pet.created', 'pet', pet.id);
    return { ...person, pet, duplicatePhone };
  }, 201));
  app.get(api + '/clients/:id', handle(registryRead, async ({ tx, req }) => {
    const id = uuid.parse(req.params.id);
    const client = await first(tx, sql`SELECT c.id,c.name,c.phone,c.whatsapp_phone,c.email,c.address,c.notes,c.locale,c.revision,c.created_at,
        EXISTS (SELECT 1 FROM priyopet_workspace.clients other WHERE other.phone=c.phone AND other.id<>c.id AND other.archived_at IS NULL) AS shared_phone
      FROM priyopet_workspace.clients c WHERE c.id=${id} AND c.archived_at IS NULL`);
    const pets = (await tx.db.execute(sql`SELECT id,name,species,breed,sex,birth_date,color,microchip,notes,intake_warning,revision FROM priyopet_workspace.pets
      WHERE client_id=${id} AND archived_at IS NULL ORDER BY name,id`)).rows;
    const summary = await first<{ outstanding_minor:string;last_visit:Date|null }>(tx,sql`SELECT
      coalesce((SELECT sum(GREATEST(0,i.total_minor-coalesce((SELECT sum(r.amount_minor) FROM priyopet_workspace.receipts r WHERE r.invoice_id=i.id),0)))
       FROM priyopet_workspace.invoices i WHERE (i.client_id=${id} OR EXISTS(
         SELECT 1 FROM priyopet_workspace.clients merged WHERE merged.id=i.client_id AND merged.merged_into=${id}
       )) AND i.status='issued'),0)::text AS outstanding_minor,
      (SELECT MAX(v.finalized_at) FROM priyopet_workspace.visits v JOIN priyopet_workspace.clinic_appointments a ON a.id=v.appointment_id
       JOIN priyopet_workspace.pets p ON p.id=a.pet_id WHERE p.client_id=${id}) AS last_visit`);
    const consent=(await tx.db.execute(sql`SELECT DISTINCT ON(channel,purpose) channel,purpose,allowed,recorded_at
      FROM priyopet_workspace.consent_events WHERE client_id=${id} ORDER BY channel,purpose,id DESC`)).rows;
    return { client, pets, summary, consent };
  }));
  app.patch(api + '/clients/:id', handle(reception, async (ctx) => {
    const { tx, req } = ctx;
    const id = uuid.parse(req.params.id);
    const input = clientPatch.parse(req.body);
    const old = await first<{revision:number;email:string|null;phone:string;whatsapp_phone:string|null}>(tx, sql`SELECT revision,email,phone,whatsapp_phone
      FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL FOR UPDATE`);
    if (old.revision !== input.revision) throw Conflict('Client was edited. Reload before saving.', 'WORKFLOW_CONFLICT');
    const phone=input.phone??old.phone;
    const email=input.email===undefined?old.email:input.email||null;
    const whatsapp=input.whatsappPhone===undefined?old.whatsapp_phone:input.whatsappPhone||null;
    const duplicatePhone=await assessPhone(ctx,phone,id,phone===old.phone);
    const person = await first<{ id: string; phone: string; revision: number }>(tx,
      sql`UPDATE priyopet_workspace.clients SET name=COALESCE(${input.name ?? null},name), phone=${phone},
      email=${email}, whatsapp_phone=${whatsapp}, address=COALESCE(${input.address ?? null},address), notes=COALESCE(${input.notes??null},notes),
      locale=COALESCE(${input.locale ?? null},locale), revision=revision+1, updated_at=now() WHERE id=${id} RETURNING id,phone,revision`);
    const changedChannels=[
      ...(old.email?.toLowerCase()!==email?.toLowerCase()?['email']:[]),
      ...(old.phone!==phone?['sms']:[]),
      ...((old.whatsapp_phone??old.phone)!==(whatsapp??phone)?['whatsapp']:[]),
    ];
    if(changedChannels.length) {
      await tx.db.execute(sql`INSERT INTO priyopet_workspace.consent_events(client_id,channel,purpose,allowed,staff_id)
        SELECT ${id},channel,purpose,false,${ctx.actor} FROM (
          SELECT DISTINCT ON (channel,purpose) channel,purpose,allowed FROM priyopet_workspace.consent_events
          WHERE client_id=${id} AND channel IN (${sql.join(changedChannels.map(channel=>sql`${channel}`),sql`,`)})
          ORDER BY channel,purpose,id DESC
        ) prior WHERE allowed`);
    }
    await auditWorkspace(ctx, 'client.updated', 'client', id);
    return { ...person, duplicatePhone };
  }));
  app.post(api + '/clients/:id/pets', handle(reception, async (ctx) => {
    const id = uuid.parse(ctx.req.params.id);
    await first(ctx.tx, sql`SELECT id FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL FOR SHARE`);
    const pet = await insertPet(ctx,id,registryInputs.createPet.parse(ctx.req.body));
    await auditWorkspace(ctx, 'pet.created', 'pet', pet.id);
    return pet;
  }, 201));
  app.patch(api + '/pets/:id', handle(reception, async (ctx) => {
    const { tx, req } = ctx;
    const id = uuid.parse(req.params.id);
    const fields = petPatch.parse(req.body);
    const old = await first<{ revision: number }>(tx, sql`SELECT revision FROM priyopet_workspace.pets WHERE id=${id} AND archived_at IS NULL FOR UPDATE`);
    if (fields.revision !== old.revision) throw Conflict('Pet was edited. Reload before saving.', 'WORKFLOW_CONFLICT');
    const pet = await first(tx, sql`UPDATE priyopet_workspace.pets SET name=coalesce(${fields.name ?? null},name),
      species=coalesce(${fields.species ?? null},species),breed=coalesce(${fields.breed ?? null},breed),sex=coalesce(${fields.sex ?? null},sex),
      birth_date=coalesce(${fields.birthDate ?? null},birth_date),notes=coalesce(${fields.notes ?? null},notes),
      color=CASE WHEN ${fields.color!==undefined} THEN ${fields.color||null} ELSE color END,
      microchip=CASE WHEN ${fields.microchip!==undefined} THEN ${fields.microchip||null} ELSE microchip END,
      updated_at=now(),revision=revision+1 WHERE id=${id} RETURNING id,revision`);
    await auditWorkspace(ctx, 'pet.updated', 'pet', id);
    return pet;
  }));

  app.get(api + '/client-links', handle(managers, async ({tx,req}) => {
    const page=pagination.parse(req.query);
    return (await tx.db.execute(sql`SELECT r.id,r.client_id,c.name AS client,a.public_id AS customer_reference,r.status,r.created_at
      FROM priyopet_workspace.client_link_reviews r JOIN priyopet_workspace.clients c ON c.id=r.client_id
      JOIN priyopet_identity.accounts a ON a.id=r.customer_id ORDER BY r.created_at DESC,r.id
      LIMIT ${page.limit} OFFSET ${(page.page-1)*page.limit}`)).rows;
  }));
  app.post(api + '/clients/:id/link-request', handle(reception, async (ctx) => {
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({ customerId:z.string().regex(/^[\da-f]{24}$/), proofReviewed:z.literal(true) }).strict().parse(ctx.req.body);
    const client=await first<{linked_customer:string|null}>(ctx.tx,sql`
      SELECT linked_customer FROM priyopet_workspace.clients WHERE id=${id} AND archived_at IS NULL FOR UPDATE`);
    if (client.linked_customer) throw Conflict('The client already has a verified link','WORKFLOW_CONFLICT');
    const customer=await first<{id:string}>(ctx.tx,sql`SELECT id FROM priyopet_identity.accounts
      WHERE public_id=${data.customerId} AND realm='customer' AND active AND archived_at IS NULL`);
    const row=await first<{id:string}>(ctx.tx,sql`
      INSERT INTO priyopet_workspace.client_link_reviews(client_id,customer_id,requested_by)
      VALUES (${id},${customer.id},${ctx.actor}) RETURNING id`);
    await auditWorkspace(ctx,'client_link.requested','client',id);
    return row;
  },201));
  app.post(api + '/client-links/:id/decision', handle(managers, async (ctx) => {
    const id=uuid.parse(ctx.req.params.id);
    const data=z.object({ decision:z.enum(['accepted','declined']), proofReviewed:z.literal(true) }).strict().parse(ctx.req.body);
    if (data.decision==='accepted' && process.env.PRIYOPET_SQL_CLIENT_LINK_POLICY_APPROVED!=='1') throw Forbidden('Client link approval is awaiting identity policy');
    const row=await first<{status:string;client_id:string;customer_id:string;requested_by:string}>(ctx.tx,sql`
      SELECT status,client_id,customer_id,requested_by FROM priyopet_workspace.client_link_reviews WHERE id=${id} FOR UPDATE`);
    if (row.status!=='pending' || row.requested_by===ctx.actor) throw Conflict('A distinct reviewer must decide a pending request','WORKFLOW_CONFLICT');
    if (data.decision==='accepted') {
      await first(ctx.tx,sql`SELECT id FROM priyopet_identity.accounts WHERE id=${row.customer_id} AND realm='customer' AND active AND archived_at IS NULL FOR SHARE`);
      const client=await first<{linked_customer:string|null}>(ctx.tx,sql`SELECT linked_customer FROM priyopet_workspace.clients
        WHERE id=${row.client_id} AND archived_at IS NULL FOR UPDATE`);
      if (client.linked_customer) throw Conflict('The client already has a link','WORKFLOW_CONFLICT');
      await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.clients SET linked_customer=${row.customer_id},revision=revision+1,updated_at=now() WHERE id=${row.client_id}`);
    }
    await ctx.tx.db.execute(sql`UPDATE priyopet_workspace.client_link_reviews SET status=${data.decision},decided_at=now(),decided_by=${ctx.actor} WHERE id=${id}`);
    await auditWorkspace(ctx,'client_link.decided','client',row.client_id);
    return { id,status:data.decision };
  }));

  mountClinic(app, api, handle, asyncHandler(async (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = await identity.auth.authenticatedAccount('staff', token(req));
    if (user.staffRole !== 'doctor' && user.staffRole !== 'receptionist') throw Forbidden();
    next();
  }), privateFiles,privateFiles?.documentLogo);
  mountBusiness(app, api, handle,privateFiles?.documentLogo);
  mountExtensions(app, api, handle);
  mountGovernance(app,api,handle,privateFiles?.storageUsage);
  mountBusinessSettings(app,api,handle);
  mountOperatingPolicy(app,api,handle);
  mountAppointmentMessageSettings(app,api,handle);
  mountEditorialContent(app,api,handle);
  mountClientReview(app,api,handle);
  mountClinicalReview(app,api,handle);
  mountOperationalReports(app,api,handle);
  mountStockReconciliation(app,api,handle);
}

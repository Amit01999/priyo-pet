import {z} from 'zod';
import {loginSchema} from '../../../validators/auth.validators.js';
import {customerLoginSchema,registerSchema,updateCustomerProfileSchema} from '../../../validators/customerAuth.validators.js';
import {addCartItemSchema,removeCartItemSchema,updateCartItemSchema} from '../../../validators/cart.validators.js';
import {checkoutSchema,checkoutRecoverySchema,listMyOrdersQuerySchema,adminListOrdersQuerySchema,
  updateOrderStatusSchema,rejectOrderPaymentSchema} from '../../../validators/order.validators.js';
import {listProductsQuerySchema,adminListProductsQuerySchema,createPostgresProductSchema,updatePostgresProductSchema,
  createCategorySchema,updateCategorySchema} from '../../../validators/shopCatalog.validators.js';
import {createAppointmentSchema,adminCreateAppointmentSchema,listAppointmentsQuerySchema,exportQuerySchema,
  updateStatusSchema,updateNotesSchema,rejectPaymentSchema} from '../../../validators/appointment.validators.js';
import {slotsQuerySchema,updateDayStatusSchema,updateCampaignConfigSchema} from '../../../validators/campaign.validators.js';
import {blockSlotSchema,unblockSlotSchema} from '../../../validators/slot.validators.js';
import {objectId} from '../../../validators/primitives.js';
import {cartRevision,changePassword,deliveryCharge,mfaChallenge,mfaEnrollment,positivePage,resetMfa,shopDirectory} from './requestInputs.js';
import {clinicInputs} from './clinic.js';
import {billingInputs,invoiceDirectory,receiptInput} from './billing.js';
import {pagination,uuid} from './workspaceSupport.js';
import {auditDirectory,registryInputs,staffDirectory} from './workspace.js';
import {commissionRange} from './business.js';
import {productReportInput} from './operationalReports.js';
import {inventoryInputs} from './inventory.js';
import {lotEvidenceQuery} from './stockReconciliation.js';
import {smsCallback,smsSignature} from './smsGateway.js';
import {whatsappEvent,whatsappSignature,whatsappVerification} from './messageTransports.js';
import {documentDeliveryInput} from './documentDelivery.js';
import {privateFileInputs} from './privateFiles.js';
import {saveDocumentSettings} from './documentSettings.js';
import {governanceInputs} from './governance.js';
import {finishSetupInput,saveBusinessSettings,saveSetupProgress} from './businessSettings.js';
import {saveOperatingPolicy} from './operatingPolicy.js';
import {saveAppointmentMessages} from './appointmentMessageSettings.js';
import {issuePrescriptionInput,signatureInput,signatureRevision} from './doctorSignatures.js';
import {sharedPhoneInputs} from './sharedClientPhone.js';
import {commissionSettlementInputs} from './commissionSettlements.js';
import {editorialTargets,saveHomepage,savePlacement} from './editorialContent.js';
import {updateService} from './extensions.js';
import {webReturnInput,webReturnReview} from './webReturns.js';
import {logoutSchema,sessionRequest} from '../../../utils/sessionRequest.js';

type Schema=Record<string,unknown>;
type Operation={ parameters?:Schema[];requestBody?:Schema;[key:string]:unknown };
type Paths=Record<string,Record<string,unknown>>;

// Serialize the accepted wire shape. Transformations and cross-field refinements remain authoritative in Zod.
export function inputShape(source:z.ZodTypeAny):Schema {
  const description=source.description?{description:source.description}:{};
  if(source instanceof z.ZodOptional||source instanceof z.ZodDefault)return {...inputShape(source._def.innerType),...description};
  if(source instanceof z.ZodNullable)return {...inputShape(source.unwrap()),nullable:true,...description};
  if(source instanceof z.ZodEffects)return {...inputShape(source.innerType()),'x-priyopet-runtime-validation':source._def.effect.type,...description};
  if(source instanceof z.ZodPipeline)return {...inputShape(source._def.in),'x-priyopet-runtime-validation':'pipeline',...description};
  if(source instanceof z.ZodObject) {
    const fields=Object.entries<z.ZodTypeAny>(source.shape);
    const required=fields.filter(([,node])=>!(node instanceof z.ZodOptional||node instanceof z.ZodDefault)).map(([name])=>name);
    return {type:'object',properties:Object.fromEntries(fields.map(([name,node])=>[name,inputShape(node)])),
      ...(required.length?{required}:{}),additionalProperties:source._def.unknownKeys!=='strict',...description};
  }
  if(source instanceof z.ZodString) {
    const result:Schema={type:'string',...description};
    for(const check of source._def.checks) {
      switch(check.kind){
        case 'min':result.minLength=check.value;break;
        case 'max':result.maxLength=check.value;break;
        case 'length':result.minLength=check.value;result.maxLength=check.value;break;
        case 'regex':result.pattern=check.regex.source;break;
        case 'email':case 'uuid':result.format=check.kind;break;
        case 'url':result.format='uri';break;
        case 'datetime':result.format='date-time';break;
        case 'date':result.format='date';break;
      }
    }
    return result;
  }
  if(source instanceof z.ZodNumber) {
    const result:Schema={type:'number',...description};
    for(const check of source._def.checks) {
      if(check.kind==='int')result.type='integer';
      if(check.kind==='min'){result.minimum=check.value;if(!check.inclusive)result.exclusiveMinimum=true;}
      if(check.kind==='max'){result.maximum=check.value;if(!check.inclusive)result.exclusiveMaximum=true;}
      if(check.kind==='multipleOf')result.multipleOf=check.value;
    }
    return result;
  }
  if(source instanceof z.ZodBoolean)return {type:'boolean',...description};
  if(source instanceof z.ZodEnum)return {type:'string',enum:source.options,...description};
  if(source instanceof z.ZodLiteral)return {type:typeof source.value,enum:[source.value],...description};
  if(source instanceof z.ZodArray)return {type:'array',items:inputShape(source.element),
    ...(source._def.minLength?{minItems:source._def.minLength.value}:{}),...(source._def.maxLength?{maxItems:source._def.maxLength.value}:{}),
    ...(source._def.exactLength?{minItems:source._def.exactLength.value,maxItems:source._def.exactLength.value}:{}),...description};
  if(source instanceof z.ZodUnion||source instanceof z.ZodDiscriminatedUnion)return {anyOf:source.options.map(inputShape),...description};
  if(source instanceof z.ZodIntersection)return {allOf:[inputShape(source._def.left),inputShape(source._def.right)],...description};
  if(source instanceof z.ZodRecord) {
    const value=inputShape(source.valueSchema);
    if(source.keySchema instanceof z.ZodEnum)
      return {type:'object',properties:Object.fromEntries(source.keySchema.options.map((key:string)=>[key,value])),additionalProperties:false,...description};
    return {type:'object',additionalProperties:value,...description};
  }
  if(source instanceof z.ZodDate)return {type:'string',format:'date-time',...description};
  return {'x-priyopet-runtime-validation':source._def.typeName,...description};
}

export type RequestContract={body?:z.ZodTypeAny;query?:z.ZodTypeAny;params?:Record<string,z.ZodTypeAny>;
  headers?:Record<string,z.ZodTypeAny>;bodyOptional?:boolean;queryOptions?:readonly z.ZodTypeAny[];fileField?:string};

export function applyRequestContract(operation:Operation,contract:RequestContract):Operation {
  const query=contract.query?inputShape(contract.query):undefined;
  const required=new Set((query?.required??[]) as string[]);
  const alternatives=contract.queryOptions?.map(inputShape);
  const keys=Object.entries(Object.assign({},query?.properties,...(alternatives??[]).map(option=>option.properties)) as Record<string,Schema>);
  const parameters=(operation.parameters??[]).filter(p=>!keys.some(([key])=>p.in==='query'&&p.name===key))
    .map(entry=>({...entry}));
  for(const entry of parameters) {
    const schema=entry.in==='path'&&contract.params?.[String(entry.name)];
    if(schema)entry.schema=inputShape(schema);
  }
  for(const [name,schema] of Object.entries(contract.params??{})) {
    if(!parameters.some(entry=>entry.in==='path'&&entry.name===name))
      parameters.push({name,in:'path',required:true,schema:inputShape(schema)});
  }
  for(const [name,schema] of keys)parameters.push({name,in:'query',required:required.has(name),schema});
  for(const [name,schema] of Object.entries(contract.headers??{}))
    if(!parameters.some(entry=>entry.in==='header'&&entry.name===name))
      parameters.push({name,in:'header',required:!(schema instanceof z.ZodOptional),schema:inputShape(schema)});
  const body=contract.body?inputShape(contract.body):undefined;
  if(body&&contract.fileField) {
    body.properties={...(body.properties as Schema),[contract.fileField]:{type:'string',format:'binary'}};
    body.required=[...((body.required??[]) as string[]),contract.fileField];
  }
  return {...operation,parameters,...(body?{
    requestBody:{required:!contract.bodyOptional,content:{[contract.fileField?'multipart/form-data':'application/json']:{schema:body}}},
  }:{}),...(alternatives&&{'x-priyopet-query-alternatives':alternatives}),'x-priyopet-request-source':'runtime-validator'};
}

export function applyValidatedRequestContracts(paths:Paths) {
  const map=(method:string,path:string,contract:RequestContract,bearer=true)=>{
    const existing=(paths[path]?.[method]??{
      operationId:method+'-'+path.replace(/[^a-z0-9]+/gi,'-'),
      description:'Isolated PostgreSQL endpoint',
      security:bearer?[{BearerSession:[]}]:[],
      parameters:Object.keys(contract.params??{}).map(name=>({name,in:'path',required:true,schema:{type:'string'}})),
      responses:{default:{description:'Response schema pending'}},
    }) as Operation;
    paths[path]??={};
    paths[path][method]=applyRequestContract(existing,contract);
  };
  const shop='/api/admin/shop';
  const campaign='/api/admin/campaigns/{slug}';
  const appointments=campaign+'/appointments';
  const publicCampaign='/api/public/campaigns/{slug}';
  const self='/api/customer/orders';
  const staffAuth='/api/admin/auth';
  const userAuth='/api/customer/auth';
  map('post',staffAuth+'/login',{body:loginSchema});
  map('post',userAuth+'/login',{body:customerLoginSchema});
  map('post',userAuth+'/register',{body:registerSchema});
  map('patch',userAuth+'/profile',{body:updateCustomerProfileSchema});
  map('patch',staffAuth+'/password',{body:changePassword});
  map('patch',userAuth+'/password',{body:changePassword});
  for(const realm of [staffAuth,userAuth]) {
    map('post',realm+'/refresh',{body:sessionRequest,bodyOptional:true});
    map('post',realm+'/logout',{body:logoutSchema,bodyOptional:true});
  }
  map('post',staffAuth+'/mfa/challenge',{body:mfaChallenge},false);
  map('post',staffAuth+'/mfa/enrollment',{body:mfaEnrollment},false);
  map('post',staffAuth+'/mfa/reset/{id}',{params:{id:objectId},body:resetMfa});
  map('get','/api/public/shop/products',{query:listProductsQuerySchema});
  map('get',shop+'/products',{query:adminListProductsQuerySchema});
  map('post',shop+'/products',{body:createPostgresProductSchema});
  map('patch',shop+'/products/{id}',{params:{id:objectId},body:updatePostgresProductSchema});
  map('post',shop+'/categories',{body:createCategorySchema});
  map('patch',shop+'/categories/{id}',{params:{id:objectId},body:updateCategorySchema});
  map('patch',shop+'/settings',{body:deliveryCharge});
  map('get',shop+'/customers',{query:shopDirectory});
  map('get',shop+'/customers/{id}',{params:{id:objectId},query:z.object({page:positivePage})});
  map('post','/api/customer/cart/items',{body:addCartItemSchema.merge(cartRevision)});
  map('patch','/api/customer/cart/items',{body:updateCartItemSchema.merge(cartRevision)});
  map('delete','/api/customer/cart/items',{body:removeCartItemSchema.merge(cartRevision)});
  map('post',self,{body:checkoutSchema});
  map('get',self,{query:listMyOrdersQuerySchema});
  map('post',self+'/checkout/recover',{body:checkoutRecoverySchema,bodyOptional:true});
  map('get',shop+'/orders',{query:adminListOrdersQuerySchema});
  map('patch',shop+'/orders/{id}/status',{params:{id:objectId},body:updateOrderStatusSchema});
  map('patch',shop+'/orders/{id}/reject-payment',{params:{id:objectId},body:rejectOrderPaymentSchema,bodyOptional:true});
  for(const orders of [self,shop+'/orders']) {
    const params={id:objectId};
    map('get',orders+'/{id}',{params});
    map('get',orders+'/{id}/invoice.pdf',{params});
    map('get',orders+'/{id}/returns',{params});
    map('post',orders+'/{id}/returns',{params,body:webReturnInput});
  }
  map('post',shop+'/orders/{id}/returns/{returnId}',{params:{id:objectId,returnId:uuid},body:webReturnReview});
  map('post',shop+'/orders/{id}/recover-checkout',{params:{id:objectId}});
  map('patch',shop+'/orders/{id}/verify-payment',{params:{id:objectId}});
  map('patch',self+'/{id}/cancel',{params:{id:objectId}});
  map('get',publicCampaign+'/slots',{query:slotsQuerySchema});
  map('post',publicCampaign+'/appointments',{body:createAppointmentSchema});
  map('patch',campaign+'/config',{body:updateCampaignConfigSchema});
  map('patch',campaign+'/day-status',{body:updateDayStatusSchema});
  map('get',campaign+'/slots',{query:slotsQuerySchema});
  map('patch',campaign+'/slots/block',{body:blockSlotSchema});
  map('patch',campaign+'/slots/unblock',{body:unblockSlotSchema});
  map('get',appointments,{query:listAppointmentsQuerySchema});
  map('get',appointments+'/export',{query:exportQuerySchema});
  map('post',appointments,{body:adminCreateAppointmentSchema});
  map('patch',appointments+'/{id}/status',{params:{id:objectId},body:updateStatusSchema});
  map('patch',appointments+'/{id}/notes',{params:{id:objectId},body:updateNotesSchema});
  map('patch',appointments+'/{id}/reject-payment',{params:{id:objectId},body:rejectPaymentSchema,bodyOptional:true});
  const workspace='/api/workspace';
  const params={id:uuid};
  map('get',workspace+'/schedules',{query:clinicInputs.scheduleQuery});
  map('post',workspace+'/schedules',{body:clinicInputs.schedule});
  map('delete',workspace+'/schedules/{id}',{params});
  map('get',workspace+'/appointments',{query:clinicInputs.queue});
  map('post',workspace+'/appointments',{body:clinicInputs.booking});
  map('patch',workspace+'/appointments/{id}/reschedule',{params,body:clinicInputs.reschedule});
  map('patch',workspace+'/appointments/{id}/status',{params,body:clinicInputs.status});
  map('post',workspace+'/appointments/{id}/visit',{params});
  map('get',workspace+'/visits/{id}',{params});
  map('get',workspace+'/visits/{id}/history',{params,query:pagination.omit({search:true})});
  map('patch',workspace+'/visits/{id}',{params,body:clinicInputs.visit});
  map('post',workspace+'/visits/{id}/addenda',{params,body:clinicInputs.addendum});
  map('post',workspace+'/visits/{id}/measurements',{params,body:clinicInputs.measurement});
  map('post',workspace+'/visits/{id}/preventive',{params,body:clinicInputs.preventive});
  map('get',workspace+'/preventive/due',{queryOptions:[clinicInputs.dueCare,clinicInputs.dueState]});
  map('get',workspace+'/clients',{query:registryInputs.directory});
  map('get',workspace+'/shared-phone-reviews',{query:sharedPhoneInputs.reviewQueue});
  map('post',workspace+'/shared-phone-reviews',{body:sharedPhoneInputs.caseInput});
  map('post',workspace+'/shared-phone-reviews/{id}/decision',{params,body:sharedPhoneInputs.decisionInput});
  map('post',workspace+'/clients',{body:registryInputs.createClient});
  map('get',workspace+'/clients/{id}',{params});
  map('patch',workspace+'/clients/{id}',{params,body:registryInputs.editClient});
  map('get',workspace+'/clients/{id}/appointments',{params,query:pagination.omit({search:true})});
  map('post',workspace+'/clients/{id}/pets',{params,body:registryInputs.createPet});
  map('patch',workspace+'/pets/{id}',{params,body:registryInputs.editPet});
  map('get',workspace+'/pets/{id}/alerts',{params});
  map('post',workspace+'/pets/{id}/alerts',{params,body:clinicInputs.alert});
  map('delete',workspace+'/alerts/{id}',{params});
  map('get',workspace+'/prescriptions/{id}',{params});
  map('get',workspace+'/invoices',{query:invoiceDirectory});
  map('post',workspace+'/invoices',{body:billingInputs.create});
  map('get',workspace+'/invoices/{id}',{params});
  map('patch',workspace+'/invoices/{id}/discount',{params,body:billingInputs.discount});
  map('post',workspace+'/invoices/{id}/issue',{params,body:billingInputs.issue});
  map('get',workspace+'/invoices/{id}/pdf',{params,query:billingInputs.invoiceFormat});
  map('post',workspace+'/invoices/{id}/delivery',{params,body:documentDeliveryInput});
  map('get',workspace+'/invoices/{id}/receipts',{params});
  map('post',workspace+'/product-returns/{id}/refund-allocation',{params,body:billingInputs.refundAllocation});
  map('post',workspace+'/refunds',{body:billingInputs.refund});
  map('post',workspace+'/refunds/{id}/authorize',{params,body:billingInputs.authorizeRefund});
  map('post',workspace+'/refunds/{id}/decision',{params,body:billingInputs.decideRefund});
  map('post',workspace+'/cash',{body:billingInputs.openCash});
  map('post',workspace+'/cash/adjustments',{body:billingInputs.adjustCash});
  map('post',workspace+'/cash/adjustments/{id}/decision',{params,body:billingInputs.decideCashAdjustment});
  map('post',workspace+'/cash/{id}/close',{params,body:billingInputs.closeCash});
  map('get',workspace+'/billing/clients',{query:pagination});
  map('get',workspace+'/billing/outstanding',{query:pagination.omit({search:true})});
  map('get',workspace+'/billing/clients/{id}',{params});
  map('get',workspace+'/billing/clients/{id}/context',{params});
  map('post',workspace+'/invoices/{id}/receipts',{params,body:receiptInput});
  map('get',workspace+'/billing/clients/{id}/dispensing',{params,query:pagination});
  map('get',workspace+'/billing/shop-skus',{query:pagination});
  map('get',workspace+'/audit',{query:auditDirectory});
  map('get',workspace+'/staff',{query:staffDirectory});
  map('get',workspace+'/reports/commissions',{query:commissionRange});
  map('get',workspace+'/commission-settlements/entries',{query:commissionSettlementInputs.listing});
  map('get',workspace+'/commission-settlements/requests',{query:commissionSettlementInputs.requestListing});
  map('post',workspace+'/commission-settlements/requests',{body:commissionSettlementInputs.requestInput});
  map('post',workspace+'/commission-settlements/requests/{id}/decision',{params,body:commissionSettlementInputs.decisionInput});
  map('get',workspace+'/reports/products',{query:productReportInput});
  map('get',workspace+'/medicines',{query:pagination});
  map('post',workspace+'/medicines',{body:inventoryInputs.medicine});
  map('patch',workspace+'/medicines/{id}',{params,body:inventoryInputs.editMedicine});
  map('delete',workspace+'/medicines/{id}',{params});
  map('get',workspace+'/suppliers',{query:inventoryInputs.suppliers});
  map('post',workspace+'/suppliers',{body:inventoryInputs.supplier});
  map('patch',workspace+'/suppliers/{id}',{params,body:inventoryInputs.editSupplier});
  map('post',workspace+'/suppliers/{id}/lifecycle',{params,body:inventoryInputs.supplierLifecycle});
  map('get',workspace+'/purchases',{query:pagination});
  map('get',workspace+'/purchases/{id}',{params});
  map('post',workspace+'/purchases',{body:inventoryInputs.purchase});
  map('get',workspace+'/lots',{query:pagination});
  map('post',workspace+'/lots/{id}/release',{params,body:inventoryInputs.release});
  map('post',workspace+'/lots/{id}/adjustments',{params,body:inventoryInputs.adjust});
  map('get',workspace+'/inventory/lot-evidence',{query:lotEvidenceQuery});
  map('patch',workspace+'/settings/clinic-profile',{body:governanceInputs.profile});
  map('patch',workspace+'/settings/medical-documents',{body:saveDocumentSettings});
  map('patch',workspace+'/settings/system',{body:governanceInputs.system});
  map('patch',workspace+'/settings/business',{body:saveBusinessSettings});
  map('post',workspace+'/settings/business/complete',{body:finishSetupInput});
  map('patch',workspace+'/settings/setup-progress',{body:saveSetupProgress});
  map('patch',workspace+'/settings/operating-policy',{body:saveOperatingPolicy});
  map('patch',workspace+'/settings/appointment-messages',{body:saveAppointmentMessages});
  map('patch',workspace+'/settings/commission-settlement',{body:commissionSettlementInputs.policyInput});
  map('patch',workspace+'/doctor-signature',{body:signatureInput});
  map('delete',workspace+'/doctor-signature',{body:signatureRevision});
  map('post',workspace+'/prescriptions/{id}/issue',{params:{id:uuid},body:issuePrescriptionInput});
  map('get',workspace+'/settings/editorial/targets',{query:editorialTargets});
  map('patch',workspace+'/settings/editorial/homepage',{body:saveHomepage});
  map('patch',workspace+'/settings/editorial/placement',{body:savePlacement});
  map('get',workspace+'/settings/services',{query:pagination});
  map('patch',workspace+'/settings/services/{id}',{body:updateService});
  map('patch',workspace+'/settings/permissions',{body:governanceInputs.restrictions});
  map('patch',workspace+'/preferences',{body:governanceInputs.preferences});
  for(const resource of ['pets','visits']) {
    const files=workspace+'/'+resource+'/{id}/files';
    map('get',files,{params});
    map('post',files,{params,body:privateFileInputs.fileFields,fileField:'file'});
    map('get',files+'/upload-options',{params});
    map('post',files+'/upload-intent',{params,body:privateFileInputs.uploadIntent});
    map('post',files+'/upload-intent/{uploadId}/complete',{params:{id:uuid,uploadId:uuid}});
  }
  map('post',workspace+'/files/{id}/grant',{params});
  map('post',workspace+'/files/{id}/download',{params,body:privateFileInputs.download});
  map('delete',workspace+'/files/{id}',{params});
  map('post','/api/providers/sms/webhook',{body:smsCallback,headers:{'x-priyopet-sms-signature':smsSignature}},false);
  map('get','/api/providers/whatsapp/webhook',{query:whatsappVerification},false);
  map('post','/api/providers/whatsapp/webhook',{body:whatsappEvent,headers:{'x-hub-signature-256':whatsappSignature}},false);
}

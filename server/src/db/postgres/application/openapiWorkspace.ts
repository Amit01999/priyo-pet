import {smsEvents} from './smsEvents.js';
type Schema=Record<string,unknown>;
type Verb='get'|'post'|'patch'|'delete';

const uuid={type:'string',format:'uuid'};
const date={type:'string',format:'date'};
const time={type:'string',format:'date-time'};
const staffId={type:'string',pattern:'^[a-f0-9]{24}$'};
const short={type:'string',minLength:1,maxLength:160};
const minor={type:'string',pattern:'^-?[0-9]+$'};
const positiveMoney={type:'string',pattern:'^[0-9]{1,16}(\\.[0-9]{1,2})?$'};
const revision={type:'integer',minimum:0};
const trueFlag={type:'boolean',enum:[true]};
const locale={type:'string',enum:['bn-BD','en-BD']};
const channel={type:'string',enum:['email','sms','whatsapp']};
const format={type:'string',enum:['json','csv','pdf']};
const choice=(...values:string[])=>({type:'string',enum:values});
const object=(properties:Record<string,Schema>,required:string[]=Object.keys(properties)):Schema=>
  ({ type:'object',properties,required,additionalProperties:false });
const array=(items:Schema):Schema=>({type:'array',items});
const query=(name:string,schema:Schema,required=false)=>({name,in:'query',schema,required});
const lookup=[query('page',{type:'integer',minimum:1,maximum:10000}),query('limit',{type:'integer',minimum:1,maximum:100}),
  query('search',{type:'string',maxLength:160})];
const reportQuery=[query('from',date,true),query('to',date,true),query('format',format),query('group',choice('day','month')),query('locale',locale)];
const receiptRequest=object({amount:positiveMoney,receiptId:uuid,reason:short});
const review=object({detail:short});
const documentDelivery=object({channel:choice('email','whatsapp'),verifiedRecipient:trueFlag});
const deliveryResult=object({id:uuid,status:short});
const timestamp={...time,nullable:true};
const medicine={name:short,barcode:short,generic:short,strength:short,category:short,type:short,price:positiveMoney,lowUnits:revision};
const method=(subject:string,method:Verb,operationId:string,roles:string,options:{body?:Schema;result:Schema;status?:number;
  parameters?:Schema[];downloads?:boolean;customer?:boolean;binary?:string[];jsonWithBinary?:boolean;multipart?:boolean;idType?:Schema}):[string,Verb,Schema]=>{
  const {body,result,status=200,parameters=[],downloads,binary,multipart}=options;
  return [subject,method,{
    operationId,tags:[options.customer?'Customer self-service':'Isolated staff workspace'],description:roles,
    'x-priyopet-response-source':'explicit-fields',
    parameters:[...Array.from(subject.matchAll(/\{([a-zA-Z]+)\}/g),([,name])=>({name,in:'path',required:true,
      schema:name==='id'?options.idType??uuid:uuid})),...parameters],
    security:[{BearerSession:[]}],
    ...(body&&{requestBody:{required:true,content:{[multipart?'multipart/form-data':'application/json']:{schema:body}}}}),
    responses:{
      [status]:{description:'Successful operation',content:{
        ...((!binary||options.jsonWithBinary)&&{'application/json':{schema:object({success:trueFlag,data:result})}}),
        ...Object.fromEntries((binary??[]).map(type=>[type,{schema:{type:'string',format:'binary'}}])),
        ...(downloads&&Object.fromEntries(['application/pdf','text/csv'].map(type=>[type,{schema:{type:'string',format:'binary'}}]))),
      }},
      ...Object.fromEntries([400,401,403,404,409,503].map(code=>[code,{description:'Request rejected',
        content:{'application/json':{schema:{$ref:'#/components/schemas/Error'}}}}])),
    },
  }];
};

const management='administrator, superadmin, manager';
const all='administrator, superadmin, manager, doctor, receptionist';
const appointmentStates=choice('requested','scheduled','checked_in','in_consultation','completed','cancelled','no_show');
const interval={startsAt:time,endsAt:time};
const bool={type:'boolean'};
const text={type:'string'};
const notice={...object({channel,template:short}),nullable:true};
const scheduledNotice={...object({channel,template:short,time:{type:'string',pattern:'^(?:[01]\\d|2[0-3]):[0-5]\\d$'}}),nullable:true};
const appointmentMessages=object({revision,value:object({booked:notice,moved:notice,
  'day-before':scheduledNotice,completed:scheduledNotice}),approved:bool});
const doctorSignature=object({enabled:bool,signature:{...object({id:uuid,createdAt:time}),nullable:true}});
const commissionPolicy=object({revision,value:object({allowCorrections:bool,allowPayouts:bool}),ownerApproved:bool});
const nullableText={...text,nullable:true};
const nullableDate={...date,nullable:true};
const nullableId={...uuid,nullable:true};
const identityResponse=object({id:uuid});
const returnKind=choice('physical_return','paid_cancellation');
const returnRequest=object({key:uuid,lineId:uuid,units:{type:'integer',minimum:1,maximum:Number.MAX_SAFE_INTEGER},reason:short,kind:returnKind},
  ['key','lineId','units','reason']);
const orderReturns=object({orderStatus:short,canRequest:bool,canReview:bool,canDispose:bool,canAuthorize:bool,
  lines:array(object({id:uuid,name:short,variant_label:{...short,nullable:true},quantity:minor,available_units:minor})),
  requests:array(object({id:uuid,line_id:uuid,kind:returnKind,units:minor,reason:{...short,nullable:true},created_at:time,
    intake:{...short,nullable:true},disposition:{...short,nullable:true},financial_decision:{...short,nullable:true},
    amount_minor:{...minor,nullable:true},posted_at:timestamp}))});
const privacyStatus=object({id:uuid,kind:choice('export','erasure'),status:choice('review','approved','declined','processed'),
  created_at:time,reviewed_at:timestamp,downloadable:bool},['id','kind','status','created_at']);
const invoiceLine=object({id:uuid,position:revision,label:short,quantity:revision,unit_minor:minor,discount_minor:minor});
const issuedInvoice=object({id:uuid,number:{...short,nullable:true}});
const moneyInput=positiveMoney;
const businessReport=(name:string,properties:Record<string,Schema>)=>
  method('/reports/'+name,'get','workspace.report-'+name,management,{parameters:reportQuery,downloads:true,result:array(object(properties))});
const cashierRoles=management+', receptionist (own invoices where scoped)';
const quantity={type:'integer',minimum:1,maximum:10000};
const recordKey={key:uuid};
const supplierShape={name:short,phone:short,address:{type:'string',maxLength:400}};
const preventiveCategory=choice('vaccination','deworming','checkup','follow_up');
const preventiveEntry={category:preventiveCategory,label:text,lot_reference:nullableText,administered_on:nullableDate,due_on:nullableDate,note:text};
const registryRole='receptionist or manager (existing registry scope)';
const registryClient={id:uuid,name:text,phone:text,email:nullableText,locale,revision};
const sharedPhoneStatus=choice('pending','approved','declined','revoked','applied');
const attachmentKind=choice('pet_photo','laboratory','xray','medical_pdf','consent');
const fileMetadata=object({id:uuid,kind:attachmentKind,
  media_type:choice('image/jpeg','image/png','application/pdf'),bytes:revision,caption:text,captured_on:nullableDate,uploaded_at:time});
const binaryFile={type:'string',format:'binary'};
const fileUploadFields={file:binaryFile,caption:{type:'string',maxLength:500},capturedOn:date};
const directUploadFields={kind:attachmentKind,mediaType:choice('image/jpeg','image/png','application/pdf'),
  bytes:{type:'integer',minimum:1,maximum:16777216},checksum:{type:'string',pattern:'^[a-f0-9]{64}$'},
  caption:fileUploadFields.caption,capturedOn:date};
const adminRole='administrator or superadmin';
const smsSettings=object({revision,value:object(Object.fromEntries(smsEvents.map(event=>[event,time])),[])});
const clinicalRole='assigned doctor';
const staffRole=choice('admin','doctor','manager','receptionist');
const staffProfile=object({id:staffId,name:text,email:text,role:staffRole});
const prescriptionItem={medicine:short,strength:short,dose:short,frequency:short,duration:short,instructions:text,medicineId:uuid};
const requiredItem=['medicine','strength','dose','frequency','duration'];
const rxItems={...array(object(prescriptionItem,requiredItem)),minItems:1,maxItems:30};
const templateInput={name:short,directions:{type:'string',maxLength:8000},items:rxItems};
const template=object({...templateInput,id:uuid,revision});
const staffSettings=object({clinicLabel:short,defaultLocale:locale,refreshSeconds:revision,clientPhonePolicy:choice('warning','block-new'),
  inventoryVelocityDays:{...revision,nullable:true},inventoryFastUnits:{...revision,nullable:true},inventorySlowUnits:{...revision,nullable:true}});
const clinicProfile=object({displayName:short,phone:{type:'string',maxLength:40},email:{type:'string',maxLength:254},
  address:{type:'string',maxLength:250},documentFooter:{type:'string',maxLength:250}});
const publicPayment={oneOf:[object({mode:choice('inherit')}),object({mode:choice('disabled')}),object({mode:choice('manual'),
  merchant:{type:'string',pattern:'^01[3-9]\\d{8}$'},qrId:nullableId,qrVerified:bool})]};
const businessSettings=object({website:object({published:bool,hoursEn:{type:'string',maxLength:800},hoursBn:{type:'string',maxLength:800},logoId:nullableId}),
  shop:publicPayment,campaign:publicPayment});
const businessSetup=object({settings:businessSettings,revision,clinicConfigured:bool,completedAt:timestamp});
const setupStage=choice('clinic','website','operations','payments','policies','privacy','review');
const setupProgress=object({value:object({step:setupStage,reviewed:array(setupStage),skipped:array(setupStage)}),revision});
const operatingPolicy=object({invoicePrefix:text,invoicePrint:choice('a4','thermal'),maximumDiscountBps:{...revision,nullable:true},
  maximumRefundMinor:{...minor,nullable:true},expiryAlertDays:revision,allowOnlineRegistration:bool,
  notificationChannels:object({email:bool,sms:bool,whatsapp:bool})});
const operatingPolicyResponse=object({value:operatingPolicy,revision,deliveryConfigured:object({email:bool,sms:bool,whatsapp:bool})});
const localizedCopy=object({en:text,bn:text});
const homepage=object({heading:localizedCopy,description:localizedCopy,heroImage:nullableId});
const placementKind=choice('category','campaign','doctor');
const editorialSnapshot=object({value:object({homepage,placements:array(object({kind:placementKind,target:staffId,asset:uuid}))}),revision});
const serviceSettings=object({id:uuid,code:text,label:text,price_minor:minor,active:bool});
const medicalDocumentClass=object({maxBytes:{type:'integer',minimum:1,maximum:16*1024*1024},
  types:{type:'array',minItems:1,maxItems:3,uniqueItems:true,items:choice('application/pdf','image/jpeg','image/png')}});
const medicalDocumentPolicies=object({laboratory:medicalDocumentClass,xray:medicalDocumentClass,medical_pdf:medicalDocumentClass,consent:medicalDocumentClass},[]);
const medicalDocumentSettings=object({revision,policies:medicalDocumentPolicies,canManage:bool});
const area=choice('registry','clinical','inventory','billing','communications','reports');
const requestKind=choice('export','erasure');
const disposition=choice('quarantine','supplier_return','discard');
const nullableMinor={...minor,nullable:true};
const consentPurpose=choice('care_reminder','operational','marketing');
const statusRows=object({status:appointmentStates,count:revision});
const staffOperations=[
  method('/capabilities','get','workspace.capabilities',all,{result:object({
    stockPosting:bool,financePosting:bool,cashPosting:bool,refundPosting:bool,returnDisposition:bool,documentDelivery:bool,
    discountPosting:bool,refundAllocation:bool,cashAdjustments:bool,inventoryLosses:bool,prescriptionDispensing:bool,auditDetails:bool,
  })}),
  method('/staff','post','workspace.createStaff',adminRole,{body:object({name:short,email:{type:'string',format:'email'},
    password:{type:'string',maxLength:72,writeOnly:true},role:staffRole}),result:staffProfile,status:201}),
  method('/staff/{id}','patch','workspace.updateStaff',adminRole,{idType:staffId,
    body:{...object({role:staffRole,active:bool},[]),minProperties:1},result:staffProfile}),
  method('/audit/{id}','get','workspace.auditEvidence','superadmin with separately approved evidence access',{
    idType:minor,result:object({id:minor,action:text,resource_kind:text,occurred_at:time,
      before_state:{type:'object',nullable:true},after_state:{type:'object',nullable:true}}),
  }),
  method('/client-links','get','workspace.linkReviews',adminRole,{parameters:lookup,result:array(object({
    id:uuid,client_id:uuid,client:text,customer_reference:staffId,status:choice('pending','accepted','declined'),created_at:time,
  }))}),
  method('/clients/{id}/link-request','post','workspace.requestLink','receptionist',{
    body:object({customerId:staffId,proofReviewed:trueFlag}),result:identityResponse,status:201,
  }),
  method('/client-links/{id}/decision','post','workspace.reviewLink',adminRole,{
    body:object({decision:choice('accepted','declined'),proofReviewed:trueFlag}),result:object({id:uuid,status:choice('accepted','declined')}),
  }),
  method('/client-merges','get','workspace.mergeReviews',adminRole,{parameters:lookup,result:array(object({
    id:uuid,source:text,target:text,reason:text,proposed_at:time,decision:nullableText,decided_at:timestamp,
  }))}),
  method('/client-merges/{id}/decision','post','workspace.reviewMerge',adminRole,{
    body:object({decision:choice('approved','declined'),evidenceChecked:trueFlag}),result:object({id:uuid,decision:text}),
  }),
  method('/shared-phone-reviews','get','workspace.sharedPhoneReviews','Reception lists their own requests. Administrators review all requests.',{
    result:object({canApprove:bool,hasMore:bool,items:array(object({
      id:uuid,phone:text,applicant_name:text,target_id:nullableId,status:sharedPhoneStatus,
      requested_at:time,holder_count:revision,evidence_reference:text,
    },['id','phone','applicant_name','target_id','status','requested_at','holder_count']))}),
  }),
  method('/shared-phone-reviews','post','workspace.requestSharedPhone','Receptionist',{
    status:201,result:object({id:uuid,status:choice('pending')}),
  }),
  method('/shared-phone-reviews/{id}/decision','post','workspace.decideSharedPhone',adminRole,{
    result:object({id:uuid,status:choice('approved','declined','revoked')}),
  }),
  method('/doctors','get','workspace.doctors',cashierRoles,{result:array(object({id:staffId,name:text}))}),
  method('/doctors/{id}/profile','patch','workspace.doctorProfile',adminRole,{idType:staffId,
    body:object({registration:short,specialty:short},['registration']),result:object({id:staffId})}),
  method('/settings/system','get','workspace.settings',adminRole,{result:object({settings:staffSettings,revision})}),
  method('/settings/business','get','workspace.businessSettings',adminRole,{result:businessSetup}),
  method('/settings/business','patch','workspace.updateBusinessSettings','Administrator, superadmin. Payment instructions require superadmin.',
    {body:object({revision,settings:businessSettings}),result:businessSetup}),
  method('/settings/business/complete','post','workspace.completeBusinessSetup',adminRole,{body:object({revision,reviewed:trueFlag}),result:businessSetup}),
  method('/settings/setup-progress','get','workspace.setupProgress',adminRole,{result:setupProgress}),
  method('/settings/setup-progress','patch','workspace.saveSetupProgress',adminRole,{body:setupProgress,result:setupProgress}),
  method('/settings/operating-policy','get','workspace.operatingPolicy',adminRole,{result:operatingPolicyResponse}),
  method('/settings/operating-policy','patch','workspace.saveOperatingPolicy',adminRole,{body:object({value:operatingPolicy,revision}),result:operatingPolicyResponse}),
  method('/settings/appointment-messages','get','workspace.appointmentMessages',adminRole,{result:appointmentMessages}),
  method('/settings/sms-events','get','workspace.smsEvents',adminRole,{result:smsSettings}),
  method('/settings/sms-events','patch','workspace.saveSmsEvents',adminRole,{result:smsSettings,body:object({revision,enabled:array(choice(...smsEvents))})}),
  method('/settings/sms-events/campaign-link','post','workspace.linkSmsRegistration',adminRole,{body:object({campaignId:staffId,appointmentId:staffId,clientId:uuid}),result:object({revision,value:object({clientId:uuid})})}),
  method('/settings/appointment-messages','patch','workspace.saveAppointmentMessages','superadmin',{result:appointmentMessages}),
  method('/settings/commission-settlement','get','workspace.commissionSettlementPolicy',adminRole,{result:commissionPolicy}),
  method('/settings/commission-settlement','patch','workspace.saveCommissionSettlementPolicy','superadmin',{result:commissionPolicy}),
  method('/settings/editorial','get','workspace.editorialSettings',adminRole,{result:editorialSnapshot}),
  method('/settings/editorial/targets','get','workspace.editorialTargets',adminRole,{parameters:[...lookup,query('kind',placementKind,true)],
    result:object({items:array(object({id:staffId,name:text,slug:nullableText,specialty:nullableText})),hasMore:bool})}),
  method('/settings/editorial/homepage','patch','workspace.saveHomepage',adminRole,{body:object({revision,homepage}),result:editorialSnapshot}),
  method('/settings/editorial/placement','patch','workspace.savePlacement',adminRole,{body:object({revision,kind:placementKind,target:staffId,asset:nullableId}),result:editorialSnapshot}),
  method('/settings/services','get','workspace.serviceSettings',management,{parameters:lookup,result:object({items:array(serviceSettings),hasMore:bool})}),
  method('/settings/services/{id}','patch','workspace.updateService',management,{body:object({label:short,price:positiveMoney,active:bool,
    expected:object({label:short,price_minor:minor,active:bool})}),result:serviceSettings}),
  method('/settings/storage','get','workspace.storageUsage',adminRole,{result:object({status:choice('available','partial','unavailable'),
    retainedBytes:{...revision,nullable:true},allowanceBytes:revision,warning:{type:'integer',enum:[70,85,95,null],nullable:true},versions:revision,checkedAt:timestamp})}),
  method('/settings/system','patch','workspace.saveSettings',adminRole,{
    body:object({settings:staffSettings,revision}),result:object({settings:staffSettings,revision}),
  }),
  method('/settings/permissions','get','workspace.permissions',adminRole,{result:array(object({role:staffRole,area,added_at:time}))}),
  method('/settings/permissions','patch','workspace.savePermission','superadmin',{
    body:object({role:staffRole,area,restricted:bool}),result:object({role:staffRole,area,restricted:bool}),
  }),
  method('/backups','get','workspace.backupHistory',adminRole,{result:array(object({
    artifact_key:text,created_at:time,retain_until:time,verified_at:timestamp,restored_at:timestamp,separate_copy_at:timestamp,local_pruned_at:timestamp,
  }))}),
  method('/data-requests','get','workspace.privacyReviewList',adminRole,{parameters:lookup,result:array(object({
    id:uuid,kind:requestKind,status:text,created_at:time,reviewed_at:timestamp,client:text,release_enabled:bool,
    release_expires_at:timestamp,release_withdrawn_at:timestamp,origin:choice('staff','customer'),
  }))}),
  method('/clients/{id}/data-requests','post','workspace.privacyRequest','receptionist',{
    body:object({kind:requestKind}),result:identityResponse,status:201,
  }),
  method('/data-requests/{id}/review','post','workspace.reviewPrivacy',adminRole,{
    body:object({status:choice('approved','declined'),note:short,identityChecked:trueFlag}),result:object({id:uuid,status:text}),
  }),
  method('/data-requests/{id}/disposition','get','workspace.erasureDisposition',adminRole,{
    result:object({constraints:{...object({linked_account:bool,pet_history:bool,billing_history:bool,identity_review:bool,
      delivery_review:bool}),nullable:true},policyApproved:bool,ready:bool}),
  }),
  method('/data-requests/{id}/minimize','post','workspace.minimizeContact',adminRole,{
    body:object({confirmed:trueFlag}),result:object({id:uuid,status:choice('processed')}),
  }),
  method('/data-requests/{id}/contact-export','post','workspace.exportContact',adminRole,{
    body:object({confirmed:trueFlag}),result:{},binary:['application/json'],
  }),
  method('/api/customer/privacy-requests/{id}/download','post','customer.downloadContact','authorized customer with current release',{
    result:{},binary:['application/json'],customer:true,
  }),
  method('/dashboard','get','workspace.roleDashboard',all,{result:{
    oneOf:[object({appointments:array(statusRows),work:object({open_visits:revision,finalized_visits:revision})}),
      object({appointments:array(statusRows),work:object({own_drafts:revision,own_open_drawers:revision,own_messages_to_review:revision})}),
      object({appointments:array(statusRows),inventory:object({low_stock:revision,lots_due:revision}),
        finance:object({issued_minor:minor,receipts_minor:minor,refunds_minor:minor})})],
  }}),
  method('/dashboard/management','get','workspace.managementDashboard',management,{result:object({
    summary:object({clients:revision,pets:revision,new_month:revision,drawers_closed:revision,drawers_open:revision,
      expired_lots:revision,nearly_expired:revision,preventive_due:revision,month_collected_minor:minor,outstanding_minor:minor}),
    trend:array(object({day:date,service_minor:nullableMinor,product_minor:nullableMinor})),
    top:array(object({sku:nullableText,label:text,units:minor})),asOf:time,
  })}),
  businessReport('doctor-visits',{id:staffId,doctor:text,appointments:revision,completed:revision,cancelled:revision,no_show:revision}),
  businessReport('inventory',{id:uuid,sku:text,name:text,available:minor,expired:minor,near_expiry:minor,purchase_priority:text,
    sold:minor,adjustments:minor,return_intake:minor,movement_band:nullableText}),
];
const pageQuery=lookup.slice(0,2);
const messageFields={code:short,channel,locale};
const doseValue={type:'string',pattern:'^[0-9]{1,10}(\\.[0-9]{1,6})?$'};
const weightValue={type:'string',pattern:'^[0-9]{1,5}(\\.[0-9]{1,3})?$'};
const subscription=object({subscribed:bool});
const inventoryReview=object({id:uuid,medicine:text,product:text,quantity:minor,evidence:text,decision:nullableText,created_at:time});
const clinicalOperations=[
  method('/prescription-templates','get','workspace.savedTemplates','doctor, own templates',{result:array(template)}),
  method('/prescription-templates','post','workspace.createTemplate','doctor',{
    body:object(templateInput,['name','items']),result:identityResponse,status:201,
  }),
  method('/prescription-templates/{id}','patch','workspace.updateTemplate','doctor, own templates',{
    body:object({...templateInput,revision},['name','items','revision']),result:object({id:uuid,revision}),
  }),
  method('/prescription-templates/{id}','delete','workspace.archiveTemplate','doctor, own templates',{result:identityResponse}),
  method('/visits/{id}/prescriptions','get','workspace.visitPrescriptions',clinicalRole,{
    result:array(object({id:uuid,predecessor_id:nullableId,version:revision,issued_at:timestamp,directions:text,created_at:time})),
  }),
  method('/visits/{id}/prescriptions','post','workspace.draftPrescription',clinicalRole,{
    body:{oneOf:[object({templateId:uuid}),object({directions:templateInput.directions,
      items:{...rxItems,items:object({...prescriptionItem,doseReviewId:uuid},requiredItem)}},['items'])]},
    result:object({id:uuid,version:revision}),status:201,
  }),
  method('/prescriptions/{id}/issue','post','workspace.issuePrescription',clinicalRole,{
    result:{oneOf:[object({id:uuid,issued_at:time}),object({id:uuid,issuedAt:time})]},
  }),
  method('/doctor-signature','get','workspace.currentDoctorSignature',clinicalRole,{result:doctorSignature}),
  method('/doctor-signature','patch','workspace.saveDoctorSignature',clinicalRole,{result:doctorSignature}),
  method('/doctor-signature','delete','workspace.withdrawDoctorSignature',clinicalRole,{result:doctorSignature}),
  method('/prescribing/alternatives','get','workspace.compareMedicines','doctor, catalogue lookup only',{
    parameters:[...pageQuery,query('generic',short,true)],
    result:array(object({id:uuid,name:text,generic_name:text,strength:nullableText,base_unit:text,available:minor})),
  }),
  method('/prescribing/rules','get','workspace.doseRules','doctor',{
    parameters:pageQuery,result:array(object({id:uuid,species:text,version:revision,protocol:text,name:text,
      strength:nullableText,proposed_at:time,approved:{...bool,nullable:true},decided_at:timestamp})),
  }),
  method('/prescribing/rules','post','workspace.proposeRule','registered doctor',{
    body:object({medicineId:uuid,species:short,protocol:{type:'string',minLength:3,maxLength:1200},
      rate:doseValue,minWeight:weightValue,maxWeight:weightValue,maxAmount:doseValue}),
    result:object({id:uuid,version:revision}),status:201,
  }),
  method('/prescribing/rules/{id}/decision','post','workspace.reviewRule','independent doctor',{
    body:object({approved:bool,evidence:{type:'string',minLength:10,maxLength:1500}}),result:object({id:uuid,approved:bool}),
  }),
  method('/preventive/regimens','get','workspace.regimens',management+', doctor',{
    result:array(object({id:uuid,category:preventiveCategory,name:text,interval_count:revision,interval_unit:choice('day','month')})),
  }),
  method('/preventive/regimens','post','workspace.configureRegimen',management,{
    body:object({category:preventiveCategory,name:short,interval:{type:'integer',minimum:1,maximum:1200},unit:choice('day','month')}),
    result:identityResponse,status:201,
  }),
  method('/consent-templates','get','workspace.consentTemplates',adminRole+', doctor',{
    result:array(object({id:uuid,code:text,locale,version:revision})),
  }),
  method('/consent-templates','post','workspace.approveConsentTemplate',adminRole,{
    body:object({code:short,locale,body:{type:'string',minLength:1,maxLength:8000},approved:trueFlag}),result:identityResponse,status:201,
  }),
  method('/visits/{id}/consents','get','workspace.visitConsents',clinicalRole,{
    result:array(object({id:uuid,procedure:text,created_at:time,signed_on:nullableDate,attested_at:timestamp})),
  }),
  method('/visits/{id}/consents','post','workspace.prepareConsent',clinicalRole,{
    body:object({templateId:uuid,procedure:short}),result:identityResponse,status:201,
  }),
  method('/consents/{id}/pdf','get','workspace.consentPdf',clinicalRole,{result:{},binary:['application/pdf']}),
];
const operationalContracts=[
  method('/lots/{id}/movements','get','workspace.stockJournal',management,{
    parameters:pageQuery,result:object({lot:object({id:uuid,name:text,sku:text,lot_number:text,expires_on:date,on_hand:revision,
      state:text,available:revision}),movements:array(object({id:minor,kind:text,units:{type:'integer'},reason:nullableText,occurred_at:time}))}),
  }),
  method('/inventory/digest','get','workspace.stockDigest','manager',{
    result:object({enabled:bool,subscribed:bool,history:array(object({id:uuid,business_day:date,status:text,finished_at:timestamp}))}),
  }),
  method('/inventory/digest','patch','workspace.stockSubscription','manager',{body:subscription,result:subscription}),
  method('/inventory/lot-evidence','get','workspace.lotEvidence',management,{
    parameters:[...pageQuery,query('missing',choice('true','false'))],
    result:array(object({id:uuid,kind:choice('Deduction','LegacyDeduction'),occurred_at:timestamp,order_number:text,
      product:text,variant_label:nullableText,deducted:minor,allocated:minor,evidence:choice('matched','missing','mismatch'),
      lots:array(object({id:uuid,lot_number:text,units:quantity,cost_minor:minor,expires_on:date}))})),
  }),
  method('/inventory/reconciliation','get','workspace.reconciliation',management,{
    parameters:pageQuery,result:object({enabled:bool,links:array(object({id:uuid,medicine:text,sku:text,product:text,variant_id:nullableText,
      projected:minor,eligible:minor})),reviews:array(inventoryReview),holds:array(object({id:uuid,medicine:text,units:minor,
      exact_lot_evidence:bool,decision:nullableText,created_at:time}))}),
  }),
  method('/inventory/link-review','post','workspace.requestStockLink',management,{
    body:object({productId:staffId,variantId:staffId,medicineId:uuid,quantity:{...revision,maximum:Number.MAX_SAFE_INTEGER},
      evidence:short,unitsMatch:trueFlag},['productId','medicineId','quantity','evidence','unitsMatch']),result:identityResponse,status:201,
  }),
  method('/inventory/link-review/{id}/decision','post','workspace.reviewStockLink',management,{
    body:object({decision:choice('linked','declined'),reviewed:trueFlag}),result:object({id:uuid,decision:choice('linked','declined')}),
  }),
  method('/inventory/reconciliation/{id}/project','post','workspace.projectStock',management,{result:object({id:uuid,eligible:nullableMinor})}),
  method('/inventory/shop-return-holds/{id}/decision','post','workspace.reviewReturnHold',management,{
    body:object({decision:disposition,note:short}),result:identityResponse,
  }),
  method('/services','get','workspace.serviceCatalogue',cashierRoles,{result:array(object({id:uuid,code:text,label:text,price_minor:minor}))}),
  method('/services','post','workspace.createService',management,{body:object({code:short,label:short,price:moneyInput}),result:identityResponse,status:201}),
  method('/invoices/{id}/returnable','get','workspace.returnableItems',cashierRoles,{
    result:array(object({line_id:uuid,lot_id:uuid,label:text,lot_number:text,eligible_units:revision})),
  }),
  method('/product-returns','post','workspace.intakeReturn',cashierRoles,{
    body:object({...recordKey,lineId:uuid,lotId:uuid,quantity,reason:short}),result:identityResponse,status:201,
  }),
  method('/product-returns','get','workspace.productReturns',management,{
    parameters:pageQuery,result:array(object({id:uuid,units:revision,reason:text,label:text,lot_number:text,created_at:time,
      decision:nullableText,allocated_minor:nullableMinor})),
  }),
  method('/product-returns/{id}/decision','post','workspace.decideReturn',management,{
    body:object({decision:disposition,reason:short}),result:identityResponse,
  }),
  method('/product-returns/{id}/refund-options','get','workspace.refundOptions',management,{
    result:array(object({id:uuid,requested_minor:minor,reason:text,available_minor:minor})),
  }),
  method('/cash','get','workspace.cashSessions','cashier, own drawers',{
    result:array(object({id:uuid,business_day:date,opening_minor:minor,expected_minor:nullableMinor,counted_minor:nullableMinor,
      variance_minor:nullableMinor,opened_at:time,closed_at:timestamp})),
  }),
  method('/cash','post','workspace.openDrawer',cashierRoles,{body:object({opening:moneyInput}),result:identityResponse,status:201}),
  method('/cash/adjustments','get','workspace.cashAdjustments',cashierRoles,{
    parameters:pageQuery,result:array(object({id:uuid,drawer_id:uuid,delta_minor:minor,reason:text,created_at:time,business_day:date,
      status:choice('requested','authorized','declined')})),
  }),
  method('/cash/{id}/close','post','workspace.closeDrawer','cashier, own drawer',{
    body:object({counted:moneyInput,note:short}),result:object({id:uuid,expected:minor,counted:minor,variance:minor}),
  }),
  method('/commission-rates','get','workspace.commissionRates',management,{
    result:array(object({id:uuid,doctor:text,service_code:text,basis_points:revision,effective_on:date})),
  }),
  method('/commission-rates','post','workspace.recordCommissionRate',management,{
    body:object({doctorId:staffId,serviceCode:short,basisPoints:{...revision,maximum:10000},effectiveOn:date}),result:identityResponse,status:201,
  }),
  method('/commission-settlements/entries','get','workspace.commissionPayableEntries',management,{
    result:object({items:array(object({id:uuid,doctor:text,invoice_number:nullableText,service_code:text,
      amount_minor:minor,correction_minor:minor,paid_minor:minor,payable_minor:minor,posted_at:time})),
      hasMore:bool,allowCorrections:bool,allowPayouts:bool}),
  }),
  method('/commission-settlements/requests','get','workspace.commissionSettlementRequests',management,{
    result:object({items:array(object({id:uuid,entry_id:uuid,kind:choice('correction','payout'),amount_minor:minor,
      evidence_reference:text,rationale:text,requested_at:time,decided_at:timestamp,status:choice('pending','posted','declined'),can_review:bool})),hasMore:bool}),
  }),
  method('/commission-settlements/requests','post','workspace.requestCommissionSettlement',management,{status:201,result:identityResponse}),
  method('/commission-settlements/requests/{id}/decision','post','workspace.reviewCommissionSettlement','Independent superadmin',{
    result:object({id:uuid,status:choice('posted','declined')}),
  }),
  method('/clients/{id}/consent','post','workspace.addConsent','receptionist',{
    body:object({channel,purpose:consentPurpose,allowed:bool}),result:identityResponse,status:201,
  }),
  method('/comms/reminders','post','workspace.queueReminders',management,{body:object({channel,template:short}),result:object({queued:revision}),status:201}),
  method('/comms/reconcile','post','workspace.reconcileClaims',management,{result:object({requiresReview:revision})}),
  method('/comms/templates','get','workspace.messageTemplates',management,{
    result:array(object({...messageFields,version:revision,approved_at:timestamp,retired_at:timestamp})),
  }),
  method('/comms/templates','post','workspace.createMessageTemplate',management,{
    body:object({...messageFields,body:{type:'string',minLength:2,maxLength:4000},providerTemplate:short,approve:bool},
      ['code','channel','locale','body']),result:object({code:text,version:revision,approved_at:timestamp}),status:201,
  }),
];
const records=[
  ...clinicalOperations,
  ...operationalContracts,
  ...staffOperations,
  method('/api/customer/orders/{id}/returns','get','customer.orderReturns','Authenticated order owner',
    {result:orderReturns,customer:true,idType:staffId}),
  method('/api/customer/orders/{id}/returns','post','customer.requestOrderReturn','Authenticated order owner',
    {body:returnRequest,result:identityResponse,status:201,customer:true,idType:staffId}),
  method('/api/admin/shop/orders/{id}/returns','get','shop.orderReturns','Administrator or superadmin',{result:orderReturns,idType:staffId}),
  method('/api/admin/shop/orders/{id}/returns','post','shop.requestOrderReturn','Administrator or superadmin',
    {body:returnRequest,result:identityResponse,status:201,idType:staffId}),
  method('/api/admin/shop/orders/{id}/returns/{returnId}','post','shop.reviewOrderReturn','Administrator or superadmin. Independent reviewers are required for stock and financial transitions.',{
    idType:staffId,
    body:{oneOf:[
      object({action:choice('intake'),outcome:choice('received','declined'),note:short}),
      object({action:choice('disposition'),outcome:choice('quarantine','supplier_return','discard'),note:short}),
      object({action:choice('authorize'),outcome:choice('refund','credit_adjustment','declined'),amount:positiveMoney,note:short}),
      object({action:choice('post'),proof:{type:'string',minLength:3,maxLength:160}}),
    ]},result:identityResponse,
  }),
  method('/api/customer/privacy-requests','get','customer.privacyRequests','Authenticated customer',
    {result:object({canRequest:bool,history:array(privacyStatus)}),customer:true}),
  method('/api/customer/privacy-requests','post','customer.requestPrivacyReview','Authenticated customer with an independently verified client link',
    {body:object({kind:choice('export','erasure')}),result:privacyStatus,customer:true,status:201}),
  method('/data-requests/{id}/customer-release','post','workspace.releaseCustomerExport','Independent administrator or superadmin',
    {body:object({confirmed:trueFlag,lifetimeHours:{type:'integer',minimum:1,maximum:168}}),
      result:object({id:uuid,expires_at:time}),status:201}),
  method('/data-requests/{id}/withdraw-release','post','workspace.withdrawCustomerExport','Administrator or superadmin',
    {body:object({confirmed:trueFlag}),result:identityResponse}),
  method('/suppliers','get','workspace.listSuppliers',management,{
    parameters:[...lookup,query('state',choice('active','archived'))],
    result:array(object({id:uuid,...supplierShape,phone:{...short,nullable:true},revision,archived_at:timestamp})),
  }),
  method('/suppliers','post','workspace.createSupplier',management,{
    body:object(supplierShape,['name']),result:identityResponse,status:201,
  }),
  method('/suppliers/{id}','patch','workspace.updateSupplier',management,{
    body:object({...supplierShape,revision},['name','revision']),result:object({id:uuid,revision}),
  }),
  method('/suppliers/{id}/lifecycle','post','workspace.changeSupplierState',management,{
    body:object({archived:bool,revision,reason:short}),result:object({id:uuid,revision}),
  }),
  method('/lots/{id}/losses','post','workspace.recordStockLoss',management,{
    body:object({key:uuid,units:{type:'integer',minimum:1,maximum:2147483647},classification:choice('damaged','expired','missing','supplier_return'),
      supplierReference:short,reason:short,quarantineRemaining:bool},['key','units','classification','reason','quarantineRemaining']),
    result:object({id:uuid,onHand:revision}),status:201,
  }),
  method('/inventory/losses','get','workspace.listStockLosses',management,{
    parameters:[...lookup,query('lot',uuid)],result:array(object({
      id:uuid,classification:short,supplier_reference:{...short,nullable:true},lot_number:short,
      name:short,units:quantity,cost_minor:minor,reason:short,occurred_at:time,
    })),
  }),
  method('/purchases/{id}','get','workspace.purchaseDetail',management,{
    result:object({purchase:object({id:uuid,supplier:short,vendor_reference:short,purchased_on:date,created_at:time}),
      lots:array(object({id:uuid,name:short,lot_number:short,expires_on:date,purchase_unit:short,units_per_purchase:revision,
        on_hand:revision,state:choice('sellable','quarantine'),cost_minor:minor,received:{...revision,nullable:true},original_cost_minor:{...minor,nullable:true}}))}),
  }),
  method('/purchases','post','workspace.receivePurchase',management,{
    body:object({supplierId:uuid,reference:short,purchasedOn:date,lines:{...array(object({
      medicineId:uuid,lot:short,expiresOn:date,purchaseUnit:short,unitsPerPurchase:{type:'integer',minimum:1},
      packages:{type:'integer',minimum:1},unitBaseCost:moneyInput,
    })),minItems:1,maxItems:100}}),result:identityResponse,status:201,
  }),
  method('/billing/clients/{id}/dispensing','get','workspace.dispensingCandidates',cashierRoles,{
    parameters:lookup,result:array(object({id:short,prescription_id:uuid,position:revision,medicine:short,
      sku:short,base_unit:short,visit_id:uuid,pet:short,version:revision,issued_at:time})),
  }),
  method('/invoices','post','workspace.draftInvoice',cashierRoles,{
    body:object({...recordKey,clientId:uuid,visitId:uuid,lines:{type:'array',minItems:1,maxItems:75,items:{oneOf:[
      object({kind:choice('medicine'),medicineId:uuid,quantity}),object({kind:choice('service'),serviceId:uuid,quantity}),
      object({kind:choice('prescribed'),prescriptionId:uuid,position:revision,quantity}),
      object({kind:choice('shop'),productId:staffId,variantId:staffId,quantity},['kind','productId','quantity']),
    ]}}},['key','clientId','lines']),result:identityResponse,status:201,
  }),
  method('/invoices/{id}','get','workspace.invoiceDetail',cashierRoles,{
    result:object({invoice:object({id:uuid,status:choice('draft','issued','void'),number:{...short,nullable:true},buyer_name:short,
      subtotal_minor:minor,discount_minor:minor,total_minor:minor,revision}),lines:array(invoiceLine)}),
  }),
  method('/invoices','get','workspace.listInvoices',cashierRoles,{
    result:array(object({id:uuid,number:nullableText,buyer_name:short,status:choice('draft','issued','void'),total_minor:minor,
      collected_minor:minor,issued_at:timestamp,revision})),
  }),
  method('/billing/clients','get','workspace.billingClients',cashierRoles,{
    result:array(object({id:uuid,name:short,phone:text})),
  }),
  method('/billing/clients/{id}','get','workspace.billingClient',cashierRoles,{
    result:object({id:uuid,name:short,phone:text}),
  }),
  method('/billing/shop-skus','get','workspace.billingShopSkus',cashierRoles,{
    result:array(object({product_id:staffId,variant_id:{...staffId,nullable:true},label:text,selling_minor:minor,
      available:minor,category:nullableText})),
  }),
  method('/billing/clients/{id}/context','get','workspace.billingClientContext',cashierRoles,{
    result:object({visits:array(object({id:uuid,pet:text,finalized_at:time})),
      balance:object({outstanding_minor:minor,collected_minor:minor})}),
  }),
  method('/billing/outstanding','get','workspace.outstandingBalances',cashierRoles,{
    result:array(object({id:uuid,buyer_name:text,invoice_count:revision,outstanding_minor:minor,oldest_issued_at:time})),
  }),
  method('/visits/{id}/history','get','workspace.assignedHistory','assigned doctor, finalized visits within own clinical scope',{
    result:array(object({id:uuid,finalized_at:time,diagnosis:text,appointment_type:nullableText,prescriptions:revision,files:revision})),
  }),
  method('/invoices/{id}/receipts','get','workspace.invoiceReceipts',cashierRoles,{
    result:array(object({id:uuid,tender:choice('cash','bkash','nagad','card','bank'),amount_minor:minor,recorded_at:time})),
  }),
  method('/invoices/{id}/receipts','post','workspace.recordInvoiceReceipt',cashierRoles,{result:identityResponse,status:201}),
  method('/invoices/{id}/issue','post','workspace.issueInvoice',cashierRoles,{
    body:object({confirmed:trueFlag,revision},['confirmed']),result:issuedInvoice,
  }),
  method('/cash/adjustments','post','workspace.requestCashMovement',cashierRoles,{
    body:object({...recordKey,direction:choice('in','out'),amount:moneyInput,reason:short}),result:identityResponse,status:201,
  }),
  method('/cash/adjustments/{id}/decision','post','workspace.reviewCashMovement',management,{
    body:object({approved:bool,reason:short}),result:object({id:uuid,approved:bool}),
  }),
  method('/product-returns/{id}/refund-allocation','post','workspace.allocateRefund',management,{
    body:object({settlementId:uuid,amount:moneyInput,reason:short}),result:identityResponse,status:201,
  }),
  businessReport('inventory-losses',{id:short,sku:short,name:short,classification:short,postings:minor,units:minor,cost_minor:minor}),
  businessReport('daily-finance',{day:short,invoice_count:minor,issued_minor:minor,collected_minor:minor,refunded_minor:minor,
    net_receipts_minor:minor,shop_verified_minor:minor,shop_refunded_minor:minor,shop_credit_minor:minor}),
  method('/comms/inbox','get','workspace.inboundInbox','Administrator, manager or assigned receptionist',{
    parameters:lookup,result:object({enabled:bool,templates:array(object({code:short})),messages:array(object({
      id:uuid,client:short,body:{type:'string',maxLength:2000},received_at:time,reply_status:{...short,nullable:true},
    }))}),
  }),
  method('/comms/inbox/{id}/reply','post','workspace.queueInboundReply','Administrator, manager or assigned receptionist',{
    body:object({template:short}),result:deliveryResult,status:202,
  }),
  method('/settings/ops-health','get','workspace.workerHealth','Administrator or superadmin',{
    result:object({worker:array(object({id:short,last_attempt_at:time,last_success_at:timestamp,consecutive_failures:revision,processed:revision})),
      queues:array(object({id:short,due:revision,stale:revision,review:revision})),scheduled:bool,
      alerts:array(choice('worker_disabled','worker_failed','expired_queue_claim','queue_review_required','verified_backup_overdue',
        'independent_backup_overdue','monthly_restore_due')),
      backup:object({last_archive:timestamp,last_verified:timestamp,last_separate_copy:timestamp,last_restore:timestamp,monthly_restore_due:bool})}),
  }),
  method('/audit','get','workspace.auditDirectory','Administrator or superadmin',{
    result:array(object({id:minor,action:short,resource_kind:short,resource_id:nullableText,occurred_at:time,
      actor:{...staffId,nullable:true},source:choice('recorded','staff','customer','public','automation')})),
  }),
  method('/staff','get','workspace.staffDirectory','Administrator or superadmin',{
    result:array(object({id:staffId,name:text,email:{type:'string',format:'email'},active:bool,
      role:choice('admin','superadmin','doctor','receptionist','manager')})),
  }),
  method('/preferences','get','workspace.preferences',all,{result:object({locale,clinicLabel:short,refreshSeconds:revision,deniedAreas:array(short),invoicePrint:choice('a4','thermal')})}),
  method('/preferences','patch','workspace.setPreferences',all,{body:object({locale}),result:object({locale})}),
  method('/settings/clinic-profile','get','workspace.clinicProfile','Administrator or superadmin',{result:object({profile:clinicProfile,revision})}),
  method('/settings/clinic-profile','patch','workspace.setClinicProfile','Administrator or superadmin',{
    body:object({profile:clinicProfile,revision}),result:object({profile:clinicProfile,revision}),
  }),
  method('/settings/medical-documents','get','workspace.medicalDocuments','Administrator or superadmin',{result:medicalDocumentSettings}),
  method('/settings/medical-documents','patch','workspace.setMedicalDocuments','Administrator or superadmin with approved document policy',{
    body:object({revision,policies:medicalDocumentPolicies}),result:medicalDocumentSettings,
  }),
  method('/appointments','get','workspace.appointments','doctor, receptionist, manager',{
    parameters:[query('date',date,true),query('doctor',staffId),query('status',appointmentStates)],
    result:array(object({id:uuid,schedule_id:uuid,pet_id:uuid,starts_at:time,ends_at:time,status:appointmentStates,
      revision,appointment_type:{...short,nullable:true},reason:{type:'string'},pet:short,client:short,doctor:short,visit_id:{...uuid,nullable:true}})),
  }),
  method('/appointments','post','workspace.createAppointment','receptionist',{
    body:object({...interval,scheduleId:uuid,petId:uuid,reason:{type:'string',maxLength:1000},type:short},
      ['startsAt','endsAt','scheduleId','petId','reason']),result:object({id:uuid}),status:201,
  }),
  method('/schedule-overview','get','workspace.upcomingAppointmentSummary',management,{
    result:array(object({id:uuid,starts_at:time,status:choice('scheduled'),doctor:text})),
  }),
  method('/clients','get','workspace.clientDirectory',registryRole,{
    result:object({data:array(object(registryClient)),total:revision,page:revision,limit:revision}),
  }),
  method('/clients','post','workspace.registerClient','receptionist',{
    result:object({id:uuid,pet:{...identityResponse,nullable:true},duplicatePhone:bool}),status:201,
  }),
  method('/clients/{id}','get','workspace.clientProfile',registryRole,{
    result:object({client:object({...registryClient,whatsapp_phone:nullableText,address:text,notes:text,created_at:time,shared_phone:bool}),
      pets:array(object({id:uuid,name:text,species:text,breed:nullableText,sex:choice('male','female','unknown'),
        birth_date:nullableDate,color:nullableText,microchip:nullableText,notes:text,intake_warning:nullableText,revision})),
      summary:object({outstanding_minor:minor,last_visit:timestamp}),
      consent:array(object({channel,purpose:text,allowed:bool,recorded_at:time}))}),
  }),
  method('/clients/{id}','patch','workspace.editClient','receptionist',{
    result:object({id:uuid,phone:text,revision,duplicatePhone:bool}),
  }),
  method('/clients/{id}/pets','post','workspace.registerPet','receptionist',{result:identityResponse,status:201}),
  method('/pets/{id}','patch','workspace.editPet','receptionist',{result:object({id:uuid,revision})}),
  method('/clients/{id}/appointments','get','workspace.clientAppointmentHistory',registryRole+' and clinical access',{
    result:array(object({id:uuid,starts_at:time,status:appointmentStates,pet:text,doctor:text})),
  }),
  method('/pets/{id}/files','get','workspace.petAttachments','assigned clinician or receptionist',{result:array(fileMetadata)}),
  method('/pets/{id}/files','post','workspace.uploadPetPhoto','assigned clinician or receptionist. JPEG or PNG, up to five MB.',{
    multipart:true,body:object({...fileUploadFields,kind:choice('pet_photo')},['file','kind']),result:identityResponse,status:201,
  }),
  method('/visits/{id}/files','get','workspace.visitAttachments','assigned doctor',{result:array(fileMetadata)}),
  method('/visits/{id}/files','post','workspace.uploadClinicalFile','assigned doctor. File class and size also require approved clinic policy.',{
    multipart:true,body:object({...fileUploadFields,kind:choice('laboratory','xray','medical_pdf','consent')},['file','kind']),
    result:identityResponse,status:201,
  }),
  ...(['pets','visits'] as const).flatMap(resource=>[
    method('/'+resource+'/{id}/files/upload-options','get','workspace.'+resource+'UploadOptions','authorized attachment scope',{
      result:object({direct:{type:'boolean'},proxyMaxBytes:revision}),
    }),
    method('/'+resource+'/{id}/files/upload-intent','post','workspace.'+resource+'UploadIntent','authorized attachment scope with a private upload provider',{
      body:object(directUploadFields,['kind','mediaType','bytes','checksum']),status:201,
      result:object({id:uuid,url:{type:'string',format:'uri'},headers:{type:'object',additionalProperties:text}}),
    }),
    method('/'+resource+'/{id}/files/upload-intent/{uploadId}/complete','post','workspace.'+resource+'CompleteUpload','intent owner in the authorized attachment scope',{
      result:identityResponse,status:201,
    }),
  ]),
  method('/files/{id}/grant','post','workspace.privateFileGrant','authorized owner of the staff access scope',{
    result:object({token:{type:'string',pattern:'^[a-f0-9]{64}$'},expiresIn:{type:'integer',enum:[120]}}),
  }),
  method('/files/{id}/download','post','workspace.downloadPrivateFile','authorized staff. Consume the single-use file grant.',{
    body:object({token:{type:'string',pattern:'^[a-f0-9]{64}$'},transport:choice('signed')},['token']),
    result:object({url:{type:'string',format:'uri'},fileName:text,expiresIn:{type:'integer',enum:[45]}}),
    binary:['application/pdf','image/jpeg','image/png'],jsonWithBinary:true,
  }),
  method('/files/{id}','delete','workspace.withdrawFile','authorized original uploader',{result:identityResponse}),
  method('/settings/public-clinic','get','workspace.publication','admin, superadmin',{
    result:object({doctors:array(object({id:staffId,name:text,specialty:nullableText,published:{...bool,nullable:true},
      bio:nullableText,revision:{...revision,nullable:true},services:array(object({service:uuid,minutes:revision}))})),
      services:array(object({id:uuid,label:text,active:bool,fee:minor}))}),
  }),
  method('/settings/public-clinic/{id}','patch','workspace.publishClinic','admin, superadmin',{idType:staffId,result:object({id:staffId})}),
  method('/schedules/{id}/blocks','patch','workspace.blockSchedule',management,{result:identityResponse}),
  method('/schedules','get','workspace.schedules',all,{
    result:array(object({id:uuid,starts_at:time,ends_at:time,doctor:text,blocks:array(object({starts_at:time,ends_at:time}))})),
  }),
  method('/schedules','post','workspace.createSchedule',management,{result:identityResponse,status:201}),
  method('/schedules/{id}','delete','workspace.closeSchedule',management,{result:identityResponse}),
  method('/appointments/{id}/reschedule','patch','workspace.rescheduleAppointment','receptionist',{result:object({id:uuid,revision})}),
  method('/appointments/{id}/status','patch','workspace.setAppointmentStatus','receptionist',{result:object({id:uuid,status:appointmentStates})}),
  method('/appointments/{id}/visit','post','workspace.startVisit','assigned doctor',{result:identityResponse,status:201}),
  method('/visits/{id}','get','workspace.visitDetail','assigned doctor',{
    result:object({
      visit:object({id:uuid,appointment_id:uuid,pet_id:uuid,pet:text,species:text,breed:nullableText,color:nullableText,
        birth_date:nullableDate,intake_warning:nullableText,guardian:text,reason:text,symptoms:text,diagnosis:text,notes:text,
        revision,finalized_at:timestamp,created_at:time}),
      preventive:array(object(preventiveEntry)),
      preventiveHistory:array(object({...preventiveEntry,id:uuid,recorded_by:text})),
      weights:array(object({id:uuid,weight_kg:text,temperature_c:nullableText,measured_at:time,current_visit:bool})),
      addenda:array(object({body:text,occurred_at:time})),
      history:array(object({id:uuid,finalized_at:time,diagnosis:text})),
    }),
  }),
  method('/visits/{id}','patch','workspace.updateVisit','assigned doctor',{result:object({id:uuid,revision,finalized_at:timestamp})}),
  method('/visits/{id}/addenda','post','workspace.addVisitNote','assigned doctor',{result:object({id:minor,occurred_at:time}),status:201}),
  method('/visits/{id}/measurements','post','workspace.recordMeasurement','assigned doctor',{
    result:object({id:uuid,weight_kg:text,temperature_c:nullableText,measured_at:time}),status:201,
  }),
  method('/visits/{id}/preventive','post','workspace.recordPreventiveCare','assigned doctor',{
    result:object({id:uuid,due_on:nullableDate}),status:201,
  }),
  method('/preventive/due','get','workspace.preventiveDue','Date range for assigned doctor, assigned receptionist or manager. State query for manager, administrator or superadmin.',{
    result:{anyOf:[array(object({id:uuid,category:preventiveCategory,due_on:date,pet_id:uuid,pet:text,
      client_id:uuid,client:text,label:nullableText,visit_id:nullableId})),
      array(object({id:uuid,category:preventiveCategory,label:text,due_on:date,pet:text}))]},
  }),
  method('/pets/{id}/alerts','get','workspace.petAlerts','assigned doctor or receptionist with redacted projection',{
    result:array(object({id:uuid,severity:choice('warning','critical'),category:choice('allergy','behavior','other'),
      body:nullableText,resolved_at:timestamp,created_at:time})),
  }),
  method('/pets/{id}/alerts','post','workspace.createPetAlert','assigned doctor',{result:identityResponse,status:201}),
  method('/alerts/{id}','delete','workspace.resolvePetAlert','assigned doctor',{result:identityResponse}),
  method('/prescriptions/{id}','get','workspace.prescriptionDetail','assigned doctor',{
    result:object({id:uuid,visit_id:uuid,version:revision,issued_at:timestamp,directions:text,
      items:array(object({position:revision,medicine:text,strength:text,dose:text,frequency:text,duration:text,instructions:text}))}),
  }),
  method('/prescriptions/{id}/pdf','get','workspace.prescriptionPdf','assigned doctor. Issued version only.',{
    result:{},binary:['application/pdf'],
  }),
  method('/invoices/{id}/pdf','get','workspace.invoicePdf',cashierRoles+'; issued invoices only',{
    parameters:[query('format',choice('a4','thermal'))],result:{},binary:['application/pdf'],
  }),
  method('/clients/{id}/merge-review','post','workspace.requestClientMerge','receptionist',{
    body:object({targetId:uuid,reason:short,evidenceChecked:trueFlag}),result:object({id:uuid}),status:201,
  }),
  method('/visits/{id}/dose-review','post','workspace.reviewDose','assigned doctor',{
    body:object({ruleId:uuid,measurementId:uuid,confirmed:{type:'boolean',default:false}},['ruleId','measurementId']),
    result:object({id:uuid,medicineId:uuid,amount:{type:'string'},weight:{type:'string'},name:short,version:revision,
      confirmed:{type:'boolean'}},['medicineId','amount','weight','name','version','confirmed']),
  }),
  method('/consents/{id}/attest','post','workspace.attestConsent','assigned doctor',{
    body:object({fileId:uuid,signedOn:date,verified:trueFlag}),result:object({id:uuid,signedOn:date}),
  }),
  method('/prescriptions/{id}/delivery','post','workspace.sharePrescription','assigned doctor',{
    body:documentDelivery,result:deliveryResult,status:202,
  }),
  method('/reports/commissions','get','workspace.commissionReport',management,{
    parameters:[query('from',date,true),query('to',date,true),query('format',format),query('locale',locale),query('doctorId',staffId),
      query('serviceCode',short),query('breakdown',choice('doctor','rate','invoice'))],
    downloads:true,result:array(object({id:text,doctor:text,visits:minor,basis:minor,commission:minor,adjustment:minor,paid:minor,payable:minor,
      service:text,rate_bps:revision,rate_date:date,
      invoice_number:nullableText,issued_on:nullableDate},
      ['id','doctor','visits','basis','commission','adjustment','paid','payable'])),
  }),
  method('/medicines','post','workspace.createMedicine',management,{
    body:object({...medicine,sku:short,unit:short},['name','sku','unit','price']),result:object({id:uuid}),status:201,
  }),
  method('/medicines/{id}','patch','workspace.editMedicine',management,{
    body:object({...medicine,revision},['name','price','revision']),result:object({id:uuid,revision}),
  }),
  method('/medicines','get','workspace.listMedicines',all,{
    result:array(object({id:uuid,sku:text,barcode:nullableText,name:text,generic_name:nullableText,strength:nullableText,
      base_unit:text,selling_minor:minor,low_units:revision,catalogue_category:nullableText,item_type:nullableText,revision,available:minor,
      linked:bool,online_policy:choice('approved','prescription','hidden')})),
  }),
  method('/medicines/{id}/online','patch','workspace.onlineMedicine','admin, superadmin',{result:identityResponse}),
  method('/medicines/{id}','delete','workspace.archiveMedicine',management,{result:identityResponse}),
  method('/lots','get','workspace.listLots',management,{
    result:array(object({id:uuid,name:text,sku:text,lot_number:text,expires_on:date,on_hand:revision,
      state:choice('sellable','quarantine'),cost_minor:minor,purchase_unit:text,units_per_purchase:revision,vendor_reference:text})),
  }),
  method('/lots/{id}/release','post','workspace.releaseLot',management,{result:object({id:uuid,state:choice('sellable')})}),
  method('/lots/{id}/adjustments','post','workspace.adjustLot',management,{result:object({id:uuid,onHand:revision})}),
  method('/purchases','get','workspace.purchases',management,{
    parameters:lookup,result:array(object({id:uuid,vendor_reference:short,purchased_on:date,supplier:short,lot_count:revision})),
  }),
  method('/invoices/{id}/discount','patch','workspace.setInvoiceDiscount',management,{
    body:object({lineId:uuid,discount:positiveMoney,reason:short,revision}),result:object({id:uuid,revision,totalMinor:minor}),
  }),
  method('/invoices/{id}/delivery','post','workspace.shareInvoice',management+', issuing receptionist',{
    body:documentDelivery,result:deliveryResult,status:202,
  }),
  method('/refunds','get','workspace.refunds',management,{parameters:lookup,result:array(object({
    id:uuid,receipt_id:uuid,requested_minor:minor,reason:short,requested_at:time,approved:{type:'boolean',nullable:true},
    detail:{...short,nullable:true},authorized_at:timestamp,status:choice('requested','authorized','settled','declined'),
  }))}),
  method('/refunds','post','workspace.requestRefund',management,{body:receiptRequest,result:object({id:uuid}),status:201}),
  method('/refunds/{id}/authorize','post','workspace.authorizeRefund',management,{body:review,result:object({id:uuid,authorized:trueFlag})}),
  method('/refunds/{id}/decision','post','workspace.recordRefundDecision',management,{
    body:{oneOf:[object({approved:trueFlag,detail:short,proof:short}),object({approved:{type:'boolean',enum:[false]},detail:short})]},
    result:object({id:uuid,approved:{type:'boolean'}}),
  }),
  method('/comms','get','workspace.communications',all.replace(', doctor',''),{
    parameters:[...lookup,query('filter',choice('all','review'))],result:array(object({
      id:uuid,client_id:uuid,channel,purpose:short,status:short,due_at:time,attempt_count:revision,
    })),
  }),
  method('/comms/{id}/attempts','get','workspace.communicationAttempts',all.replace(', doctor',''),{
    result:array(object({id:short,outcome:short,issued_at:time})),
  }),
  method('/comms/emergency','post','workspace.queueEmergency',management,{
    body:object({doctorId:staffId,date,channel,template:short,confirmed:trueFlag}),result:object({notice:uuid,queued:revision}),status:201,
  }),
  method('/reports/products','get','workspace.productReport',management,{
    parameters:reportQuery,downloads:true,result:array(object({
      id:short,sku_key:short,channel:choice('pharmacy','pos-shop','web-verified'),sku:{...short,nullable:true},label:short,
      units:minor,gross_minor:minor,discount_minor:{...minor,nullable:true},sales_minor:minor,return_intake:{...minor,nullable:true},
      cogs_minor:{...minor,nullable:true},gross_margin_minor:{...minor,nullable:true},
      settled_refunds_minor:{...minor,nullable:true},credit_minor:{...minor,nullable:true},after_allocations_minor:{...minor,nullable:true},
    })),
  }),
];

export function addWorkspaceOperations(paths:Record<string,Record<string,unknown>>) {
  for(const [path,verb,operation] of records) {
    const full=path.startsWith('/api/')?path:'/api/workspace'+path;
    paths[full]??={};
    paths[full][verb]=operation;
  }
  paths['/api/providers/sms/webhook']={post:{
    operationId:'providers.smsCallback',description:'Requires the configured local gateway signature.',
    'x-priyopet-response-source':'explicit-fields',security:[],responses:{204:{description:'Event accounted for'},400:{description:'Invalid event'},
      403:{description:'Invalid signature'},413:{description:'Request exceeds 8 KiB'},415:{description:'Unsupported request format'}},
  }};
  paths['/api/providers/whatsapp/webhook']={
    get:{operationId:'providers.verifyWhatsApp',description:'Available only when the approved callback receiver is configured.',
      'x-priyopet-response-source':'explicit-fields',security:[],responses:{
        200:{description:'Provider challenge',content:{'text/plain':{schema:{type:'string',pattern:'^[0-9]{1,100}$'}}}},
        403:{description:'Invalid verification request'},
      }},
    post:{operationId:'providers.receiveWhatsApp',description:'Provider signature is checked against the unmodified JSON body. Available only with the approved receiver.',
      'x-priyopet-response-source':'explicit-fields',security:[],responses:{204:{description:'Event accounted for'},
        403:{description:'Invalid signature or event'},413:{description:'Request exceeds 256 KiB'},415:{description:'Unsupported request format'}},
    },
  };
  for(const [path,name] of [['maintenance','runMaintenance'],['delivery','runDelivery']]) {
    const state=(success:boolean,status:string)=>object({success:{type:'boolean',enum:[success]},data:object({status:choice(status)})});
    const json=(description:string,schema:Schema)=>({description,content:{'application/json':{schema}}});
    paths['/api/internal/'+path]={get:{operationId:'operator.'+name,description:'Conditional serverless worker route authorized by the configured operator credential.',
      'x-priyopet-response-source':'explicit-fields',security:[{WorkerBearer:[]}],responses:{
        200:json('Worker completed',state(true,'complete')),202:json('Work is already claimed',state(true,'running')),
        401:json('Missing or invalid worker credential',{$ref:'#/components/schemas/Error'}),
        503:json('Worker needs review',state(false,'review_required')),
      },
    }};
  }
}

type Schema=Record<string,unknown>;
type Paths=Record<string,Record<string,unknown>>;
const text={type:'string'};
const bool={type:'boolean'};
const number={type:'number'};
const integer={type:'integer'};
const time={type:'string',format:'date-time'};
const id={type:'string',pattern:'^[a-f0-9]{24}$'};
const nullable=(schema:Schema)=>({...schema,nullable:true});
const choice=(...values:string[])=>({type:'string',enum:values});
const array=(items:Schema)=>({type:'array',items});
function shape(required:Record<string,Schema>,optional:Record<string,Schema>={}) {
  return {type:'object',properties:{...required,...optional},required:Object.keys(required)};
}
const page=(item:Schema)=>shape({data:array(item),page:integer,limit:integer,total:integer,totalPages:integer});
const contact={id,name:text,email:{type:'string',format:'email'}};
const staff=shape({...contact,role:choice('admin','superadmin','doctor','receptionist','manager')});
const customer=shape({...contact,address:text,district:text},{phone:text});
const directoryCustomer=shape({...contact,address:text,district:text,isActive:bool},{phone:text,createdAt:time});
const session=(realm:'admin'|'customer')=>shape({[realm]:realm==='admin'?staff:customer,sessionId:id,accessToken:text});
const enroll=shape({kind:choice('enrollment'),id,secret:text,enrollmentToken:text,expiresAt:time});
const challenge=shape({kind:choice('challenge'),challengeToken:text,expiresAt:time});
const category=shape({_id:id,name:text,slug:text,isActive:bool},{archivedAt:time,createdAt:time,updatedAt:time});
const amounts={priceRegular:number,priceDiscounted:number};
const variant=shape({_id:id,label:text,stock:integer,isEnabled:bool,isRetired:bool},{...amounts,imageUrl:text,availabilityOnly:bool});
const publicProduct=shape({_id:id,name:text,slug:text,description:text,images:array(text),
  hasVariants:bool,stock:integer,variants:array(variant),isEnabled:bool},
  {...amounts,availabilityOnly:bool,brand:text,featured:bool,attributes:{type:'object'},categoryId:id,createdAt:time,updatedAt:time});
const product=shape({_id:id,name:text,slug:text,description:text,images:array(text),imageAssets:array(shape({url:text},{publicId:text})),
  imagePublicIds:array(text),hasVariants:bool,stock:integer,variants:array(variant),isEnabled:bool,catalogRevision:integer,inventoryRevision:integer},
{...amounts,brand:text,featured:bool,attributes:{type:'object'},categoryId:id,archivedAt:time,createdAt:time,updatedAt:time});
const settings=shape({_id:id,deliveryChargeBdt:number,revision:integer},{createdAt:time,updatedAt:time});
const cartLine=shape({lineId:text,productId:id,productSlug:text,name:text,image:text,variantId:nullable(id),variantLabel:nullable(text),
  ...amounts,quantity:integer,lineTotal:number,availableStock:integer,isAvailable:bool},{unavailableReason:text,availabilityOnly:bool});
const cart=shape({items:array(cartLine),subtotal:number,deliveryCharge:number,total:number,quote:text},{hasPendingCheckout:bool});
const orderItem=shape({productId:id,variantId:nullable(id),name:text,image:text,variantLabel:nullable(text),quantity:integer,
  unitPriceRegular:number,unitPriceDiscounted:number,lineTotal:number});
const order=shape({_id:id,orderNumber:text,customerId:id,items:array(orderItem),shippingName:text,shippingPhone:text,shippingAddress:text,
  shippingDistrict:text,notes:text,subtotal:number,deliveryCharge:number,total:number,
  orderStatus:choice('Pending','Approved','Processing','Shipped','Delivered','Cancelled'),isActive:bool,paymentMethod:choice('bKash'),
  paymentStatus:choice('Pending Verification','Verified','Rejected'),paymentReference:text,paymentConfirmedByUser:nullable(bool),
  statusHistory:array(shape({status:text,at:nullable(time),changedBy:nullable(text)})),createdAt:nullable(time),updatedAt:nullable(time)},
{paymentAmount:number,verifiedBy:id,verifiedAt:time,paymentRejectionReason:text,paymentReferenceNeedsReview:bool,
  stockRestorationStatus:choice('Pending','Completed'),stockRestorationIssue:text});
const heldCheckout=shape({_id:id,createdAt:nullable(time),kind:choice('checkout-reconciliation'),checkoutState:choice('Held'),
  requiresReview:{type:'boolean',enum:[true]}});
const orderSummary=shape({totalOrders:integer,pendingOrders:integer,completedOrders:integer,totalSpent:number});
const date={type:'string',format:'date'};
const slotNumber={type:'integer',minimum:1};
const slot=shape({slotNumber,startTime:text,status:choice('available','booked','blocked','past')},{blockReason:text});
const availability=shape({date,total:integer,remaining:integer,slots:array(slot)});
const appointmentStates=choice('Pending','Confirmed','Cancelled','Completed');
const receipt=shape({id,appointmentDate:date,appointmentTime:text,slotNumber,bookingStatus:choice('Pending')});
const campaignSummary={_id:id,slug:text,title:text,isActive:bool,dates:array(date)};
const campaignFields={slug:text,title:text,sponsor:text,organizer:text,venue:text,venueMapQuery:text,dates:array(date),
  dailyStartTime:text,slotDurationMinutes:integer,maxSlotsPerDay:integer,registrationOpensAt:time,registrationClosesAt:time,
  dayStatus:{type:'object',additionalProperties:choice('closed')}};
const campaignAppointment=shape({_id:id,campaignId:id,guardianName:text,mobileNumber:text,petName:text,appointmentDate:date,appointmentTime:text,
  bookingStatus:appointmentStates,slotNumber,isActive:bool,consentAcknowledged:nullable(bool),source:text,notes:text,
  createdAt:nullable(time),updatedAt:nullable(time),ticketReference:text},{
  alternateMobileNumber:text,email:text,animalType:array(text),breed:text,gender:text,age:text,weight:text,colorMarkings:text,
  previousVaccinationInfo:text,currentHealthStatus:text,hearAboutCampaign:text,consentTextVersion:nullable(integer),appointmentNumber:text,
  paymentMethod:choice('bKash'),paymentAmount:number,paymentReference:text,paymentStatus:choice('Pending Verification','Verified','Rejected'),
  paymentConfirmedByUser:bool,verifiedBy:id,verifiedAt:time,paymentRejectionReason:text,paymentReferenceNeedsReview:bool,
});

export function addLegacyResponses(paths:Paths) {
  function operation(method:string,path:string,operationId:string,content:Schema,security:Schema[]=[]){
    const existing=paths[path]?.[method] as Schema|undefined;
    const params=Array.from(path.matchAll(/\{(\w+)\}/g),([,name])=>({name,in:'path',required:true,
      schema:name==='slug'?text:path.startsWith('/api/files/')?{type:'string',format:'uuid'}:id}));
    const otherParams=(Array.isArray(existing?.parameters)?existing.parameters:[]).filter(param=>param.in!=='path');
    const result:Schema={operationId,security,...existing,parameters:[...params,...otherParams],
      responses:{...existing?.responses as Record<string,unknown>,'200':{description:'Successful operation',content}},
      'x-priyopet-response-source':'explicit-fields'};
    paths[path]??={};
    paths[path][method]=result;
    return result;
  }
  const success={'application/json':{schema:shape({success:{type:'boolean',enum:[true]},message:text})}};
  const sessionRequired=[{BearerSession:[]}];
  const binary={schema:{type:'string',format:'binary'}};
  for(const name of ['health','readiness'])operation('get','/api/'+name,'system.'+name,success);
  const qr='/api/document-verification/{reference}';
  const qrOperation=operation('get',qr,'system.documentStatus',{},[]);
  qrOperation.parameters=[{name:'reference',in:'path',required:true,schema:{type:'string',pattern:'^[a-f0-9]{64}$'}}];
  qrOperation.description='Available when public minimal document verification has been approved. Returns status only.';
  response('get',qr,shape({status:choice('valid','no_longer_current','unrecognized')}));
  operation('get','/api/files/product-images/{id}','shop.productImage',{'image/jpeg':binary,'image/png':binary,'image/webp':binary});
  const b2Image=operation('get','/api/files/b2-images/{id}','shop.privateBucketPublicImage',{'image/webp':binary});
  b2Image.parameters=[{name:'id',in:'path',required:true,schema:{type:'string',format:'uuid'}},
    {name:'width',in:'query',required:false,schema:{...choice('480','1280'),default:'1280'}}];
  operation('get','/api/public/business-profile','website.businessProfile',{});
  response('get','/api/public/business-profile',nullable(shape({displayName:text,phone:text,email:text,address:text,
    hoursEn:text,hoursBn:text,logoUrl:nullable(text)})));
  operation('get','/api/public/editorial','website.editorialContent',{});
  const clinic='/api/public/clinic',visits='/api/customer/appointments',uuid={type:'string',format:'uuid'};
  const status=choice('requested','scheduled','checked_in','in_consultation','completed','cancelled','no_show');
  operation('get',clinic,'clinic.directory',{});
  response('get',clinic,array(shape({id,name:text,specialty:nullable(text),bio:nullable(text),
    services:array(shape({id:uuid,label:text,fee:text,minutes:integer}))},{image:text})));
  operation('get',clinic+'/slots','clinic.availableTimes',{});
  response('get',clinic+'/slots',array(time));
  operation('get',visits,'clinic.customerAppointments',{},sessionRequired);
  response('get',visits,shape({pets:array(shape({id:uuid,name:text,species:text})),
    bookings:array(shape({id:uuid,status,starts_at:time,ends_at:time,pet:text,service:text,fee:text,doctor:text}))}));
  operation('post',visits,'clinic.requestVisit',{},sessionRequired).responses={};
  response('post',visits,shape({id:uuid,status}),201);
  const bilingual=shape({en:text,bn:text});
  response('get','/api/public/editorial',shape({heading:bilingual,description:bilingual,heroImage:nullable(text),
    placements:array(shape({kind:choice('category','campaign','doctor'),id,name:text,slug:nullable(text),specialty:nullable(text),image:text}))}));
  for(const realm of ['admin','customer']){
    const login=operation('post','/api/'+realm+'/auth/logout',realm+'.logout',success);
    login.security=[{},...sessionRequired,{[realm==='admin'?'StaffRefresh':'CustomerRefresh']:[]}];
    login.requestBody={required:false,content:{'application/json':{schema:shape({},{sessionId:id,preserveCookie:bool})}}};
    operation('patch','/api/'+realm+'/auth/password',realm+'.changePassword',success,sessionRequired);
  }
  for(const [path,name] of [['/api/admin/shop/products/{id}','shop.archiveProduct'],
    ['/api/admin/shop/categories/{id}','shop.archiveCategory'],
    ['/api/admin/campaigns/{slug}/appointments/{id}','campaign.archiveAppointment']]){
    operation('delete',path,name,success,sessionRequired);
  }
  for(const [path,name] of [['/api/customer/orders/{id}/invoice.pdf','customer.orderInvoice'],
    ['/api/admin/shop/orders/{id}/invoice.pdf','shop.orderInvoice'],
    ['/api/admin/campaigns/{slug}/appointments/{id}/ticket.pdf','campaign.ticket']]){
    operation('get',path,name,{'application/pdf':binary},sessionRequired);
  }
  const upload='/api/admin/shop/products/upload-image';
  const remove=operation('delete',upload,'shop.removeDraftImage',success,sessionRequired);
  remove.parameters=[{name:'publicId',in:'query',required:true,schema:text}];
  const image=operation('post',upload,'shop.uploadImage',{},sessionRequired);
  image.requestBody={required:true,content:{'multipart/form-data':{schema:shape({image:{type:'string',format:'binary'}})}}};
  image.responses={};
  function response(method:string,path:string,result:Schema,status=200) {
    const operation=paths[path]?.[method] as {responses?:Record<string,unknown>;[key:string]:unknown}|undefined;
    if(!operation)return;
    const prior=operation.responses?.[status] as {description?:string}|undefined;
    operation.responses={...operation.responses,[status]:{description:prior?.description??'Successful operation',
      content:{'application/json':{schema:shape({success:{type:'boolean',enum:[true]},data:result},{message:text})}}}};
    operation['x-priyopet-response-source']='explicit-fields';
  }
  for(const realm of ['admin','customer'] as const) {
    const prefix='/api/'+realm+'/auth';
    const result=session(realm);
    response('post',prefix+'/login',realm==='admin'?{anyOf:[result,enroll,challenge]}:result);
    response('post',prefix+'/refresh',result);
    response('get',prefix+'/me',shape({[realm]:realm==='admin'?staff:customer}));
  }
  response('post','/api/customer/auth/register',session('customer'),201);
  response('patch','/api/customer/auth/profile',shape({customer}));
  response('post','/api/admin/auth/mfa/challenge',session('admin'));
  response('post','/api/admin/auth/mfa/enrollment',shape({recoveryCodes:array(text)}));
  response('post','/api/admin/auth/mfa/reset/{id}',shape({secret:text,enrollmentToken:text,expiresAt:time}));
  const store='/api/public/shop';
  const shop='/api/admin/shop';
  response('post',upload,shape({url:text,publicId:text}),201);
  const counts={type:'object',additionalProperties:integer};
  const stats=shop+'/dashboard/stats';
  operation('get',stats,'shop.dashboard',{},sessionRequired);
  response('get',stats,shape({totalOrders:integer,byOrderStatus:counts,byPaymentStatus:counts,revenue:number,
    totalProducts:integer,lowStockProducts:integer,newCustomers:integer}));
  response('get',store+'/products',page(publicProduct));
  response('get',store+'/products/{slug}',shape({product:publicProduct,related:array(publicProduct)}));
  response('get',store+'/categories',array(category));
  response('get',store+'/payment-info',shape({method:choice('bKash'),bkashNumber:text,deliveryChargeBdt:number},{qrUrl:text}));
  response('get',shop+'/products',page(product));
  response('get',shop+'/products/{id}',product);
  response('post',shop+'/products',product,201);
  response('patch',shop+'/products/{id}',product);
  response('get',shop+'/categories',array(category));
  response('post',shop+'/categories',category,201);
  response('patch',shop+'/categories/{id}',category);
  response('get',shop+'/settings',settings);
  response('patch',shop+'/settings',settings);
  response('get','/api/customer/cart',cart);
  for(const method of ['post','patch','delete'])response(method,'/api/customer/cart/items',cart);
  const orders='/api/customer/orders';
  response('post',orders,order,201);
  response('post',orders+'/checkout/recover',order);
  response('get',orders,page(order));
  response('get',orders+'/summary',orderSummary);
  response('get',orders+'/{id}',order);
  response('patch',orders+'/{id}/cancel',order);
  response('get',shop+'/orders',{anyOf:[page(order),page(heldCheckout)]});
  response('get',shop+'/orders/{id}',order);
  response('post',shop+'/orders/{id}/recover-checkout',order);
  for(const action of ['status','verify-payment','reject-payment'])response('patch',shop+'/orders/{id}/'+action,order);
  response('get',shop+'/customers',page(directoryCustomer));
  response('get',shop+'/customers/{id}',shape({
    customer:directoryCustomer,stats:orderSummary,recentOrders:array(order),orderPage:integer,orderPages:integer,
  }));
  const publicCampaign='/api/public/campaigns/{slug}';
  const adminCampaign='/api/admin/campaigns/{slug}';
  const appointments=adminCampaign+'/appointments';
  response('get',publicCampaign,shape({...campaignFields,paymentInfo:shape({method:choice('bKash'),bkashNumber:text,amountBdt:number},{qrUrl:text})}));
  response('get',publicCampaign+'/slots',availability);
  response('post',publicCampaign+'/appointments',receipt,201);
  response('get','/api/admin/campaigns',array(shape(campaignSummary)));
  response('get',adminCampaign+'/slots',availability);
  response('patch',adminCampaign+'/config',shape({...campaignFields,_id:id,isActive:bool,slotDurationLocked:bool,createdAt:time,updatedAt:time}));
  for(const [suffix,name] of [['day-status','dayStatus'],['slots/block','blockSlot'],['slots/unblock','unblockSlot']]){
    operation('patch',adminCampaign+'/'+suffix,'campaign.'+name,success,sessionRequired);
  }
  response('get',adminCampaign+'/dashboard/stats',shape({
    totalApplications:integer,todaysAppointments:integer,today:date,
    byStatus:{type:'object',additionalProperties:integer},byPaymentStatus:{type:'object',additionalProperties:integer},
    dayBreakdown:array(shape({date,capacity:integer,booked:integer,blocked:integer,remaining:integer})),grossVerifiedFees:number,
  }));
  response('get',appointments,page(campaignAppointment));
  const campaignExport=operation('get',appointments+'/export','campaign.export',{
    'text/csv':binary,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':binary,
  },sessionRequired);
  const exportResponse=(campaignExport.responses as Record<string,Schema>)['200'];
  exportResponse.headers={'Content-Disposition':{schema:text}};
  response('get',appointments+'/{id}',campaignAppointment);
  response('post',appointments,campaignAppointment,201);
  for(const action of ['status','notes','verify-payment','reject-payment'])response('patch',appointments+'/{id}/'+action,campaignAppointment);
}

import PointOfSale from './PointOfSale';
import { useDeferredValue, useState } from 'react';
import { Link,useSearchParams } from 'react-router-dom';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { StockReview } from './Operational';
import { ServicesSettings } from './SettingsPanels';
import { DocumentDelivery } from './DocumentDelivery';
import { WorkspaceSections, useWorkspaceSection } from './WorkspaceSections';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import { DataFreshness, Panel, Rows, FormFields, useLocale, useText, useWorkspace, useCommand, dhakaToday, download, type Row, type Field } from './ui';

function options(rows:Row[]|undefined,name='name') {
  return (rows??[]).map(row=>({value:String(row.id),label:String(row[name]??row.id)}));
}
const minor = (name:string,label:string):Field=>({name,label,required:true});
const dateField = (name:string,label:string):Field=>({name,label,required:true,type:'date',initial:dhakaToday()});

export function Pharmacy() {
  const locale=useLocale();
  const t=useText();
  const {admin}=useAdminAuth();
  const management=admin?.role!=='doctor';
  const sections=[
    {key:'catalogue',label:t('Medicine catalogue','ওষুধের তালিকা')},
    ...(management?[
      {key:'purchases',label:t('Suppliers and purchases','সরবরাহকারী ও ক্রয়')},
      {key:'batches',label:t('Batches and adjustments','ব্যাচ ও সমন্বয়')},
      {key:'reconciliation',label:t('Stock reconciliation','মজুত পুনর্মিলন')},
    ]:[]),
  ];
  const section=useWorkspaceSection(sections);
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(1);
  const [purchasePage,setPurchasePage]=useState(1);
  const [purchaseSearch,setPurchaseSearch]=useState('');
  const [purchaseId,setPurchaseId]=useState('');
  const [supplierPage,setSupplierPage]=useState(1);
  const [supplierSearch,setSupplierSearch]=useState('');
  const [archivedSuppliers,setArchivedSuppliers]=useState(false);
  const [supplierChange,setSupplierChange]=useState<Row|null>(null);
  const [selected,setSelected]=useState<Row|null>(null);
  const [historyLot,setHistoryLot]=useState('');
  const [movementPage,setMovementPage]=useState(1);
  const [lossLot,setLossLot]=useState<Row|null>(null);
  const [lossKey,setLossKey]=useState('');
  const [editingMedicine,setEditingMedicine]=useState<Row|null>(null);
  const [editingSupplier,setEditingSupplier]=useState<Row|null>(null);
  const [adjustmentKey,setAdjustmentKey]=useState('');
  const [receiptSearch,setReceiptSearch]=useState('');
  const receiptTerm=useDeferredValue(receiptSearch);
  const receiptMedicines=useWorkspace<Row[]>(section.current==='purchases'?'/medicines?limit=100&search='+encodeURIComponent(receiptTerm):null);
  const [receiptChoices,setReceiptChoices]=useState<Record<string,Row>>({});
  const purchaseItems=Array.from(new Map([...Object.values(receiptChoices),...(receiptMedicines.data??[])].map(row=>[String(row.id),row])).values());
  const stockTerm=useDeferredValue(search);
  const medicines=useWorkspace<Row[]>(section.current==='catalogue'?'/medicines?'+new URLSearchParams({search:stockTerm,page:String(page)}):null,true);
  const supplierParams=new URLSearchParams({page:String(supplierPage),search:supplierSearch,state:archivedSuppliers?'archived':'active'});
  const suppliers=useWorkspace<Row[]>(management?'/suppliers?'+supplierParams:null);
  const activeSuppliers=useWorkspace<Row[]>(management?'/suppliers?limit=100':null);
  const lots=useWorkspace<Row[]>(section.current==='batches'?'/lots?'+new URLSearchParams({search:stockTerm,page:String(page)}):null,true);
  const movements=useWorkspace<{lot:Row;movements:Row[]}>(section.current==='batches'&&historyLot?
    '/lots/'+encodeURIComponent(historyLot)+'/movements?page='+movementPage:null,true);
  const purchases=useWorkspace<Row[]>(management?'/purchases?'+new URLSearchParams({page:String(purchasePage),search:purchaseSearch}):null);
  const purchase=useWorkspace<{purchase:Row;lots:Row[]}>(management&&purchaseId?'/purchases/'+purchaseId:null);
  const losses=useWorkspace<Row[]>(management?'/inventory/losses':null,true);
  const command=useCommand();
  const capabilities=useWorkspace<{stockPosting:boolean;inventoryLosses:boolean}>('/capabilities');
  const canPostStock=capabilities.data?.stockPosting===true;
  const [lines,setLines]=useState(1);
  const supplierFields=(record?:Row):Field[]=>[
    {name:'name',label:t('Supplier','সরবরাহকারী'),required:true,initial:String(record?.name??'')},
    {name:'phone',label:t('Phone','ফোন'),initial:String(record?.phone??'')},
    {name:'address',label:t('Address','ঠিকানা'),initial:String(record?.address??'')},
  ];
  const medicineFields=(record?:Row):Field[]=>[
    {name:'name',label:t('Medicine','ওষুধ'),required:true,initial:String(record?.name??'')},
    ...(!record?[{name:'sku',label:'SKU',required:true},{name:'unit',label:t('Base unit','মূল একক'),required:true}]:[]),
    {name:'barcode',label:t('Barcode','বারকোড'),initial:String(record?.barcode??'')},
    {name:'generic',label:t('Generic name','জেনেরিক নাম'),initial:String(record?.generic_name??'')},
    {name:'strength',label:t('Strength','মাত্রাশক্তি'),initial:String(record?.strength??'')},
    {name:'category',label:t('Category','বিভাগ'),initial:String(record?.catalogue_category??'')},
    {name:'type',label:t('Item type','পণ্যের ধরন'),initial:String(record?.item_type??'')},
    {...minor('price',t('Selling price (BDT)','বিক্রয়মূল্য (টাকা)')),initial:record?String(record.selling_minor).padStart(3,'0').replace(/(..)$/,'.$1'):''},
    {name:'lowUnits',label:t('Low stock level','কম মজুতের সীমা'),type:'number',initial:String(record?.low_units??0)},
  ];
  const saveMedicine=(v:Record<string,string>)=>({...v,lowUnits:Number(v.lowUnits),barcode:v.barcode||undefined,generic:v.generic||undefined,
    strength:v.strength||undefined,category:v.category||undefined,type:v.type||undefined});
  const linesFields=Array.from({length:lines},(_,i)=>[
    {name:'medicineId'+i,label:t('Medicine','ওষুধ')+' '+(i+1),required:true,options:options(purchaseItems),onChange:(id:string)=>{
      const item=purchaseItems.find(row=>row.id===id);
      if(item)setReceiptChoices(previous=>({...previous,[id]:item}));
    }},
    {name:'lot'+i,label:t('Lot number','ব্যাচ নম্বর'),required:true},
    dateField('expiresOn'+i,t('Expiry','মেয়াদ')),
    {name:'purchaseUnit'+i,label:t('Purchase unit','ক্রয় একক'),required:true},
    {name:'unitsPerPurchase'+i,label:t('Base units per purchase unit','প্রতি প্যাকেটের মূল একক'),required:true,type:'number'},
    {name:'packages'+i,label:t('Purchased packages','কেনা প্যাকেট'),required:true,type:'number'},
    minor('unitBaseCost'+i,t('Cost per base unit (BDT)','একক ক্রয়মূল্য (টাকা)')),
  ]).flat();
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {(section.current==='catalogue'||section.current==='batches')&&<div className="space-y-2">
      <label className="block max-w-sm">{t('Search medicine, SKU or barcode','ওষুধ, SKU বা বারকোড খুঁজুন')}
        <Input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/>
      </label>
    </div>}
    {section.current==='catalogue'&&<Panel title={t('Medicine catalogue','ওষুধের তালিকা')}>
      <Rows rows={medicines.data??[]} loading={medicines.isLoading} error={medicines.isError} columns={[
        {field:'sku',label:'SKU'},{field:'name',label:t('Medicine','ওষুধ')},{field:'generic_name',label:t('Generic','জেনেরিক')},
        {field:'strength',label:t('Strength','মাত্রাশক্তি')},{field:'base_unit',label:t('Unit','একক')},
        {field:'available',label:t('Available','উপলব্ধ')},{field:'selling_minor',type:'money',label:t('Selling price','বিক্রয়মূল্য')},
        {field:'catalogue_category',label:t('Category','বিভাগ')},{field:'item_type',label:t('Type','ধরন')},
      ]} action={management?row=><div className="flex justify-end gap-2">
        {(admin?.role==='admin'||admin?.role==='superadmin')&&<label className="text-xs">{t('Online sale','অনলাইন বিক্রয়')}
          <select className="ml-1 rounded border p-1" disabled={command.busy} value={String(row.online_policy)} onChange={async e=>{
            const policy=e.target.value;
            if(policy==='approved'&&!window.confirm(t('Confirm this item is non-prescription and approved for online sale at the linked shop price.',
              'নিশ্চিত করুন এটি প্রেসক্রিপশন ছাড়া বিক্রয়যোগ্য এবং সংযুক্ত দোকানের মূল্যে অনলাইনে বিক্রির অনুমোদন আছে।')))return;
            await command.run('patch','/medicines/'+row.id+'/online',{policy,revision:row.revision});
          }}>
            <option value="hidden">{t('Hidden','গোপন')}</option>
            <option value="prescription">{t('Prescription only','শুধু প্রেসক্রিপশনে')}</option>
            <option value="approved" disabled={!row.linked||row.online_policy==='prescription'}>{row.linked?t('Approved OTC','অনুমোদিত'):t('Link SKU first','প্রথমে SKU যুক্ত করুন')}</option>
          </select></label>}
        <Button size="sm" variant="outline" onClick={()=>setEditingMedicine(row)}>{t('Edit','সম্পাদনা')}</Button>
        <Button size="sm" variant="ghost" disabled={command.busy} onClick={async()=>{
          if(window.confirm(t('Archive this catalogue entry?','এই ক্যাটালগ এন্ট্রি আর্কাইভ করবেন?'))&&
            await command.run('delete','/medicines/'+row.id))setEditingMedicine(null);
        }}>{t('Archive','আর্কাইভ')}</Button>
      </div>:undefined}/>
      <div className="my-3 flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','পূর্ববর্তী')}</Button>
        <span>{page}</span>
        <Button size="sm" variant="outline" disabled={(medicines.data?.length??0)<25}
          onClick={()=>setPage(page+1)}>{t('Next','পরবর্তী')}</Button>
      </div>
      {editingMedicine&&<FormFields key={String(editingMedicine.id)} busy={command.busy} submit={t('Save medicine','ওষুধ সংরক্ষণ করুন')}
        fields={medicineFields(editingMedicine)} run={async v=>{
          if(await command.run('patch','/medicines/'+editingMedicine.id,{...saveMedicine(v),revision:editingMedicine.revision}))setEditingMedicine(null);
        }}/>}
      {management&&<details className="mt-3"><summary className="mb-2 cursor-pointer">{t('Add medicine','ওষুধ যোগ করুন')}</summary>
        <FormFields busy={command.busy} submit={t('Save medicine','ওষুধ সংরক্ষণ করুন')} fields={medicineFields()}
          run={async (v,form)=>{if(await command.run('post','/medicines',saveMedicine(v)))form.reset();}} /></details>}
    </Panel>}
    {section.current==='reconciliation'&&<StockReview/>}
    {section.current==='purchases'&&
      <Panel title={t('Suppliers and purchases','সরবরাহকারী ও ক্রয়')}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input className="max-w-64" value={supplierSearch} aria-label={t('Search suppliers','সরবরাহকারী খুঁজুন')}
            onChange={e=>{setSupplierSearch(e.target.value);setSupplierPage(1);}}/>
          <label><input type="checkbox" checked={archivedSuppliers} onChange={e=>{setArchivedSuppliers(e.target.checked);setSupplierPage(1);}}/>
            {' '}{t('Archived suppliers','আর্কাইভ করা সরবরাহকারী')}</label>
        </div>
        <Rows rows={suppliers.data??[]} loading={suppliers.isLoading} error={suppliers.isError} columns={[
          {field:'name',label:t('Supplier','সরবরাহকারী')},{field:'phone',label:t('Phone','ফোন')},{field:'address',label:t('Address','ঠিকানা')}]}
          action={row=><div className="flex flex-wrap justify-end gap-2">
            {!row.archived_at&&<Button size="sm" variant="outline" onClick={()=>setEditingSupplier(row)}>{t('Edit','সম্পাদনা')}</Button>}
            <Button size="sm" variant="outline" onClick={()=>setSupplierChange(row)}>
              {row.archived_at?t('Restore','পুনরায় চালু করুন'):t('Archive','আর্কাইভ')}</Button>
          </div>}/>
        <div className="my-3 flex items-center gap-3">
          <Button size="sm" variant="outline" disabled={supplierPage===1} onClick={()=>setSupplierPage(supplierPage-1)}>{t('Previous','পূর্ববর্তী')}</Button>
          <span>{supplierPage}</span>
          <Button size="sm" variant="outline" disabled={(suppliers.data?.length??0)<25} onClick={()=>setSupplierPage(supplierPage+1)}>{t('Next','পরবর্তী')}</Button>
        </div>
        {supplierChange&&<FormFields key={String(supplierChange.id)} busy={command.busy}
          submit={supplierChange.archived_at?t('Restore supplier','সরবরাহকারী পুনরায় চালু করুন'):t('Archive supplier','সরবরাহকারী আর্কাইভ করুন')}
          fields={[{name:'reason',label:t('Reason','কারণ'),required:true}]} run={async v=>{
            if(await command.run('post','/suppliers/'+supplierChange.id+'/lifecycle',
              {...v,archived:!supplierChange.archived_at,revision:supplierChange.revision}))setSupplierChange(null);
          }}/>}
        {editingSupplier&&<FormFields key={String(editingSupplier.id)} busy={command.busy} submit={t('Save supplier','সরবরাহকারী সংরক্ষণ করুন')}
          fields={supplierFields(editingSupplier)} run={async v=>{
            if(await command.run('patch','/suppliers/'+editingSupplier.id,{...v,phone:v.phone||undefined,revision:editingSupplier.revision}))setEditingSupplier(null);
          }}/>}
        <details className="mt-4"><summary className="mb-2 cursor-pointer">{t('Add supplier','সরবরাহকারী যোগ করুন')}</summary>
          <FormFields busy={command.busy} submit={t('Save supplier','সরবরাহকারী সংরক্ষণ করুন')} fields={supplierFields()}
            run={async (v,form)=>{if(await command.run('post','/suppliers',{...v,phone:v.phone||undefined}))form.reset();}} /></details>
        <h3 className="mt-4 font-semibold">{t('Purchase history','ক্রয়ের ইতিহাস')}</h3>
        <Input className="my-2 max-w-64" value={purchaseSearch} aria-label={t('Find purchases by supplier or reference','সরবরাহকারী বা রেফারেন্স দিয়ে ক্রয় খুঁজুন')}
          onChange={e=>{setPurchaseSearch(e.target.value);setPurchasePage(1);}}/>
        <Rows rows={purchases.data??[]} loading={purchases.isLoading} error={purchases.isError} columns={[
          {field:'vendor_reference',label:t('Supplier reference','সরবরাহকারীর রেফারেন্স')},{field:'supplier',label:t('Supplier','সরবরাহকারী')},
          {field:'purchased_on',label:t('Purchase date','ক্রয়ের তারিখ')},{field:'lot_count',label:t('Lots','ব্যাচ')},
        ]} action={row=><Button size="sm" variant="outline" onClick={()=>setPurchaseId(String(row.id))}>{t('View lots','ব্যাচ দেখুন')}</Button>}/>
        {purchaseId&&<div className="my-3 rounded-xl border p-3">
          <h4 className="font-semibold">{purchase.data?.purchase.vendor_reference}</h4>
          <Rows rows={purchase.data?.lots??[]} loading={purchase.isLoading} error={purchase.isError} columns={[
            {field:'name',label:t('Medicine','ওষুধ')},{field:'lot_number',label:t('Lot','ব্যাচ')},{field:'expires_on',label:t('Expiry','মেয়াদ')},
            {field:'received',label:t('Originally received','মূল প্রাপ্ত একক')},{field:'on_hand',label:t('Current units','বর্তমান একক')},
            {field:'original_cost_minor',type:'money',label:t('Original cost','মূল ক্রয়মূল্য')},
          ]}/>
          <Button size="sm" variant="ghost" onClick={()=>setPurchaseId('')}>{t('Close','বন্ধ করুন')}</Button>
        </div>}
        <div className="my-3 flex items-center gap-3">
          <Button size="sm" variant="outline" disabled={purchasePage===1} onClick={()=>setPurchasePage(purchasePage-1)}>{t('Previous','পূর্ববর্তী')}</Button>
          <span>{purchasePage}</span>
          <Button size="sm" variant="outline" disabled={(purchases.data?.length??0)<25} onClick={()=>setPurchasePage(purchasePage+1)}>{t('Next','পরবর্তী')}</Button>
        </div>
        <details className="mt-4"><summary className="mb-2 cursor-pointer">{t('Receive supplier stock','সরবরাহকারীর মজুত গ্রহণ')}</summary>
          <label className="mb-3 block max-w-sm">{t('Find medicine for purchase lines','ক্রয় তালিকার জন্য ওষুধ খুঁজুন')}
            <Input value={receiptSearch} onChange={e=>setReceiptSearch(e.target.value)}/>
          </label>
          {receiptMedicines.isError&&<p role="alert">{t('Unable to load medicines.','ওষুধের তালিকা লোড করা যায়নি।')}</p>}
          <label className="mb-3 block max-w-40">{t('Purchase lines','ক্রয় পণ্যের সংখ্যা')}<Input type="number" min="1" max="30" value={lines}
            onChange={e=>setLines(Math.max(1,Math.min(30,Number(e.target.value))))}/></label>
          {!canPostStock&&<p className="mb-2 text-sm text-muted-foreground">{t('Stock posting is awaiting policy approval.','মজুত পোস্টিং অনুমোদনের অপেক্ষায়।')}</p>}
          <FormFields busy={command.busy||!canPostStock} submit={t('Record purchase','ক্রয় সংরক্ষণ করুন')} fields={[
            {name:'supplierId',label:t('Supplier','সরবরাহকারী'),options:options(activeSuppliers.data),required:true},
            {name:'reference',label:t('Supplier reference','সরবরাহকারীর রেফারেন্স'),required:true},dateField('purchasedOn',t('Purchase date','ক্রয়ের তারিখ')),...linesFields,
          ]} run={async (v,form)=>{
            const received=Array.from({length:lines},(_,i)=>({medicineId:v['medicineId'+i],lot:v['lot'+i],expiresOn:v['expiresOn'+i],
              purchaseUnit:v['purchaseUnit'+i],unitsPerPurchase:Number(v['unitsPerPurchase'+i]),packages:Number(v['packages'+i]),unitBaseCost:v['unitBaseCost'+i]}));
            const receipt=await command.run<{id:string}>('post','/purchases',{supplierId:v.supplierId,reference:v.reference,purchasedOn:v.purchasedOn,lines:received});
            if(receipt){setPurchaseId(receipt.id);form.reset();setReceiptChoices({});}
          }} /></details>
      </Panel>}
    {section.current==='batches'&&<Panel title={t('Batch inventory','ব্যাচভিত্তিক মজুত')}>
        <Rows rows={lots.data??[]} loading={lots.isLoading} error={lots.isError} columns={[
          {field:'name',label:t('Medicine','ওষুধ')},{field:'lot_number',label:t('Lot','ব্যাচ')},{field:'expires_on',label:t('Expiry','মেয়াদ')},
          {field:'on_hand',type:'number',label:t('Physical units','প্রকৃত মজুত')},{field:'state',type:'state',label:t('State','অবস্থা')},
          {field:'cost_minor',type:'money',label:t('Unit cost','একক ক্রয়মূল্য')},
        ]} action={row=><div className="flex justify-end gap-2">
          <Button size="sm" variant="outline" onClick={()=>{setHistoryLot(String(row.id));setMovementPage(1);}}>
            {t('Movements','মজুত চলাচল')}</Button>
          {row.state==='quarantine'&&<Button size="sm" variant="outline" disabled={command.busy||!canPostStock} onClick={()=>{
            if(window.confirm(t('Confirm the lot was inspected and can be released.','ব্যাচটি পরীক্ষা করা হয়েছে ও বিক্রয়ের জন্য ছাড়া যাবে নিশ্চিত করুন।')))
              void command.run('post','/lots/'+row.id+'/release',{inspected:true});
          }}>{t('Release','ছাড় করুন')}</Button>}
          <Button size="sm" variant="ghost" disabled={!canPostStock} onClick={()=>{setSelected(row);setAdjustmentKey(crypto.randomUUID());}}>{t('Adjust','সমন্বয়')}</Button>
          {capabilities.data?.inventoryLosses&&canPostStock&&Number(row.on_hand)>0&&<Button size="sm" variant="outline"
            onClick={()=>{setLossLot(row);setLossKey(crypto.randomUUID());}}>{t('Record loss','ক্ষতি নথিভুক্ত করুন')}</Button>}
        </div>} />
        <div className="my-3 flex items-center gap-3">
          <Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','পূর্ববর্তী')}</Button>
          <span>{page}</span>
          <Button size="sm" variant="outline" disabled={(lots.data?.length??0)<25} onClick={()=>setPage(page+1)}>{t('Next','পরবর্তী')}</Button>
        </div>
        {selected&&<FormFields key={String(selected.id)} busy={command.busy} submit={t('Save lot adjustment','ব্যাচ সমন্বয় সংরক্ষণ করুন')} fields={[
          {name:'units',label:t('Signed base unit change','মূল এককের পরিবর্তন'),type:'number',required:true},
          {name:'reason',label:t('Reason','কারণ'),required:true},
        ]} run={async v=>{if(await command.run('post','/lots/'+selected.id+'/adjustments',{key:adjustmentKey,units:Number(v.units),reason:v.reason}))setSelected(null);}} />}
        {lossLot&&<FormFields key={String(lossLot.id)} busy={command.busy} submit={t('Record batch loss','ব্যাচের ক্ষতি নথিভুক্ত করুন')} fields={[
          {name:'classification',label:t('Classification','শ্রেণি'),required:true,options:[
            {value:'damaged',label:t('Damaged','ক্ষতিগ্রস্ত')},{value:'expired',label:t('Expired','মেয়াদোত্তীর্ণ')},
            {value:'missing',label:t('Missing stock','অনুপস্থিত মজুত')},{value:'supplier_return',label:t('Returned to supplier','সরবরাহকারীকে ফেরত')}]},
          {name:'units',label:t('Lost units','হারানো একক'),type:'number',required:true},
          {name:'supplierReference',label:t('Supplier return reference','সরবরাহকারী ফেরত রেফারেন্স')},
          {name:'reason',label:t('Reason','কারণ'),required:true},
          {name:'quarantineRemaining',label:t('Remaining stock','অবশিষ্ট মজুত'),required:true,options:[
            {value:'keep',label:t('Keep current status','বর্তমান অবস্থা রাখুন')},{value:'quarantine',label:t('Quarantine remaining units','অবশিষ্ট একক পৃথক রাখুন')}]},
        ]} run={async v=>{
          if(await command.run('post','/lots/'+lossLot.id+'/losses',{...v,key:lossKey,units:Number(v.units),
            supplierReference:v.supplierReference||undefined,quarantineRemaining:v.quarantineRemaining==='quarantine'}))setLossLot(null);
        }}/>}
        <h4 className="mt-4 font-semibold">{t('Recent inventory losses','সাম্প্রতিক মজুত ক্ষতি')}</h4>
        <Rows rows={losses.data??[]} loading={losses.isLoading} error={losses.isError} columns={[
          {field:'name',label:t('Medicine','ওষুধ')},{field:'lot_number',label:t('Lot','ব্যাচ')},{field:'classification',label:t('Classification','শ্রেণি')},
          {field:'units',label:t('Quantity','পরিমাণ')},{field:'cost_minor',type:'money',label:t('Lost cost','ক্ষতির মূল্য')},
          {field:'occurred_at',type:'dateTime',label:t('Recorded','নথিভুক্ত')},
        ]}/>
      </Panel>}
    <Dialog open={section.current==='batches'&&Boolean(historyLot)} onOpenChange={open=>{if(!open)setHistoryLot('');}}>
      <DialogContent lang={locale} className="workspace-record-dialog max-h-[88dvh] w-[94vw] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('Batch movements','ব্যাচের মজুত চলাচল')}</DialogTitle>
          <DialogDescription>{movements.data?.lot.name} {movements.data?.lot.lot_number}</DialogDescription>
        </DialogHeader>
        {movements.data&&<Rows rows={[movements.data.lot]} columns={[
          {field:'on_hand',type:'number',label:t('Physical units','প্রকৃত মজুত')},
          {field:'available',type:'number',label:t('Available to sell','বিক্রয়যোগ্য')},
          {field:'state',type:'state',label:t('Batch state','ব্যাচের অবস্থা')},
          {field:'expires_on',type:'date',label:t('Expires','মেয়াদ শেষ')},
        ]}/>}
        <Rows rows={movements.data?.movements??[]} loading={movements.isLoading} error={movements.isError} columns={[
          {field:'occurred_at',type:'dateTime',label:t('Recorded','নথিভুক্ত')},{field:'kind',type:'state',label:t('Movement','চলাচল')},
          {field:'units',type:'number',label:t('Units','একক')},{field:'reason',label:t('Reason','কারণ')},
        ]}/>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={movementPage===1} onClick={()=>setMovementPage(value=>value-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
          <Button size="sm" variant="outline" disabled={(movements.data?.movements.length??0)<25}
            onClick={()=>setMovementPage(value=>value+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}

export function Billing() {
  const t=useText();
  const preferredPrint=useWorkspace<{invoicePrint:'a4'|'thermal'}>('/preferences').data?.invoicePrint??'a4';
  const {admin}=useAdminAuth();
  const approval=admin?.role!=='receptionist';
  const [params]=useSearchParams();
  const linkedClient=params.get('client')??'';
  const linkedVisit=params.get('visit')??'';
  const sections=[
    {key:'pos',label:t('Point of sale','বিক্রয় কেন্দ্র')},
    {key:'invoices',label:t('Invoices and payments','চালান ও পরিশোধ')},
    {key:'outstanding',label:t('Outstanding balances','বকেয়া হিসাব')},
    {key:'cash',label:t('Cash drawer','নগদ হিসাব')},
    ...(approval?[{key:'returns',label:t('Returns and refunds','পণ্য ও অর্থ ফেরত')}]:[]),
  ];
  const section=useWorkspaceSection(sections);
  const [invoicePage,setInvoicePage]=useState(1);
  const [balancePage,setBalancePage]=useState(1);
  const balances=useWorkspace<Row[]>(section.current==='outstanding'?'/billing/outstanding?page='+balancePage:null,true);
  const [invoiceSearch,setInvoiceSearch]=useState('');
  const [invoiceState,setInvoiceState]=useState('');
  const invoiceTerm=useDeferredValue(invoiceSearch);
  const command=useCommand();
  const capabilities=useWorkspace<{
    financePosting:boolean;cashPosting:boolean;refundPosting:boolean;returnDisposition:boolean;documentDelivery:boolean;
    discountPosting:boolean;refundAllocation:boolean;cashAdjustments:boolean;prescriptionDispensing:boolean;
  }>('/capabilities');
  const canInvoice=capabilities.data?.financePosting===true;
  const canCash=canInvoice&&capabilities.data?.cashPosting===true;
  const [filterClient,setFilterClient]=useState(Boolean(linkedClient));
  const invoices=useWorkspace<Row[]>(section.current==='invoices'?'/invoices?'+new URLSearchParams({
    page:String(invoicePage),search:invoiceTerm,...(invoiceState?{status:invoiceState}:{}),
    ...(filterClient&&linkedClient?{clientId:linkedClient}:{}),
  }):null,true);
  const [selected,setSelected]=useState<Row|null>(null);
  const [draft,setDraft]=useState('');
  const invoiceDetail=useWorkspace<{invoice:Row;lines:Row[]}>(draft?'/invoices/'+draft:null);
  const receipts=useWorkspace<Row[]>(selected?'/invoices/'+selected.id+'/receipts':null,true);
  const returnable=useWorkspace<Row[]>(selected?'/invoices/'+selected.id+'/returnable':null);
  const returns=useWorkspace<Row[]>(approval?'/product-returns':null);
  const refunds=useWorkspace<Row[]>(approval?'/refunds':null);
  const cash=useWorkspace<Row[]>('/cash',section.current==='cash'||!!selected);
  const cashMovements=useWorkspace<Row[]>(capabilities.data?.cashAdjustments?'/cash/adjustments':null,true);
  const [paymentKey,setPaymentKey]=useState(()=>crypto.randomUUID());
  const [drawer,setDrawer]=useState<Row|null>(null);
  const [cashReview,setCashReview]=useState<Row|null>(null);
  const [cashMovementKey,setCashMovementKey]=useState(()=>crypto.randomUUID());
  const [refund,setRefund]=useState<Row|null>(null);
  const [returnDecision,setReturnDecision]=useState<Row|null>(null);
  const [allocation,setAllocation]=useState<Row|null>(null);
  const settlements=useWorkspace<Row[]>(allocation?'/product-returns/'+allocation.id+'/refund-options':null);
  const [returnKey,setReturnKey]=useState(()=>crypto.randomUUID());
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {section.current==='outstanding'&&<Panel title={t('Outstanding on issued invoices','ইস্যু করা চালানের বকেয়া')}>
      <p className="workspace-panel-note mb-3">{approval?
        t('Balances are grouped by client. The name comes from the latest outstanding invoice.','অভিভাবক অনুযায়ী বকেয়া দেখানো হয়েছে। নামটি সর্বশেষ বকেয়া চালান থেকে নেওয়া।'):
        t('Only invoices you created are included.','শুধু আপনার তৈরি চালান অন্তর্ভুক্ত রয়েছে।')}</p>
      <Rows rows={balances.data??[]} loading={balances.isLoading} error={balances.isError} columns={[
        {field:'buyer_name',label:t('Client on invoice','চালানে অভিভাবকের নাম')},
        {field:'invoice_count',type:'number',label:t('Unpaid or partial','অপরিশোধিত বা আংশিক পরিশোধিত')},
        {field:'oldest_issued_at',type:'date',label:t('Oldest invoice','সবচেয়ে পুরোনো চালান')},
        {field:'outstanding_minor',type:'money',label:t('Outstanding','বকেয়া')},
      ]} action={row=><Button asChild size="sm" variant="outline"><Link to={'?view=billing&section=invoices&client='+row.id}>
        {t('View invoices','চালান দেখুন')}</Link></Button>}/>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="outline" disabled={balancePage<=1} onClick={()=>setBalancePage(balancePage-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <Button size="sm" variant="outline" disabled={(balances.data?.length??0)<25} onClick={()=>setBalancePage(balancePage+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>
    </Panel>}
    {section.current==='invoices'&&<Panel title={t('Invoices and payments','চালান ও পরিশোধ')}>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label>{t('Search by invoice number or client','চালান নম্বর বা অভিভাবক খুঁজুন')}
          <Input value={invoiceSearch} onChange={e=>{setInvoiceSearch(e.target.value);setInvoicePage(1);}}/>
        </label>
        <label className="grid gap-1">{t('Invoice status','চালানের অবস্থা')}
          <select className="h-10 rounded border px-3" value={invoiceState} onChange={e=>{setInvoiceState(e.target.value);setInvoicePage(1);}}>
            <option value="">{t('All statuses','সব অবস্থা')}</option>
            <option value="draft">{t('Draft','খসড়া')}</option><option value="issued">{t('Issued','ইস্যু করা হয়েছে')}</option>
            <option value="void">{t('Void','বাতিল')}</option>
          </select>
        </label>
        {linkedClient&&<label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={filterClient}
          onChange={e=>{setFilterClient(e.target.checked);setInvoicePage(1);}}/>{t('Only the linked client','শুধু সংযুক্ত অভিভাবকের চালান')}</label>}
      </div>
      <Rows rows={invoices.data??[]} loading={invoices.isLoading} error={invoices.isError} columns={[
        {field:'number',label:t('Invoice','চালান')},{field:'buyer_name',label:t('Client','অভিভাবক')},{field:'status',label:t('Status','অবস্থা')},
        {field:'total_minor',type:'money',label:t('Total','মোট')},{field:'collected_minor',type:'money',label:t('Collected','জমা')},
      ]} action={row=><div className="flex justify-end gap-2">
        {row.status==='draft'&&<Button size="sm" variant="outline" onClick={()=>setDraft(String(row.id))}>{t('Review draft','খসড়া পর্যালোচনা')}</Button>}
        {row.status==='issued'&&<><Button size="sm" variant="outline" onClick={()=>{setSelected(row);setPaymentKey(crypto.randomUUID());}}>{t('Payments','পরিশোধ')}</Button>
          {(['a4','thermal'] as const).map(format=><Button key={format} size="sm" variant={preferredPrint===format?'outline':'ghost'}
            aria-label={format===preferredPrint?t('Preferred invoice format','চালানের পছন্দের ফরম্যাট')+' '+(format==='a4'?'A4':'80 mm'):undefined}
            onClick={()=>download('/invoices/'+row.id+'/pdf'+(format==='thermal'?'?format=thermal':''),format==='thermal'?'invoice-80mm.pdf':'invoice.pdf')}>
            {format==='a4'?'A4':'80 mm'}</Button>)}</>}
      </div>} />
      <div className="mt-3 flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={invoicePage===1} onClick={()=>setInvoicePage(invoicePage-1)}>{t('Previous','পূর্ববর্তী')}</Button>
        <span>{invoicePage}</span>
        <Button size="sm" variant="outline" disabled={(invoices.data?.length??0)<25} onClick={()=>setInvoicePage(invoicePage+1)}>{t('Next','পরবর্তী')}</Button>
      </div>
    </Panel>}
    {section.current==='pos'&&<>
      <PointOfSale key={linkedClient+'|'+linkedVisit} linkedClient={linkedClient} linkedVisit={linkedVisit} finance={canInvoice}
        dispensing={capabilities.data?.prescriptionDispensing===true} onDraft={setDraft}/>
      {approval&&<ServicesSettings/>}
    </>}
    <Dialog open={Boolean(draft&&['pos','invoices'].includes(section.current??''))} onOpenChange={open=>{if(!open)setDraft('');}}>
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-auto">
      <DialogHeader><DialogTitle>{t('Review invoice draft','চালানের খসড়া পর্যালোচনা')}</DialogTitle>
        <DialogDescription>{t('These prices were saved by the server.','সার্ভার এই মূল্যগুলো সংরক্ষণ করেছে।')}</DialogDescription>
      </DialogHeader>
      <Rows rows={invoiceDetail.data?.lines??[]} loading={invoiceDetail.isLoading} error={invoiceDetail.isError} columns={[
        {field:'label',label:t('Product or service','পণ্য বা সেবা')},{field:'quantity',label:t('Quantity','পরিমাণ')},
        {field:'unit_minor',type:'money',label:t('Unit price','একক মূল্য')},{field:'discount_minor',type:'money',label:t('Discount','ছাড়')},
      ]}/>
      {invoiceDetail.data&&<><Rows rows={[invoiceDetail.data.invoice]} columns={[
        {field:'subtotal_minor',type:'money',label:t('Subtotal','উপমোট')},{field:'discount_minor',type:'money',label:t('Discount','ছাড়')},
        {field:'total_minor',type:'money',label:t('Payable','পরিশোধযোগ্য')},
      ]}/>
      {canInvoice&&approval&&capabilities.data?.discountPosting&&invoiceDetail.data.invoice.status==='draft'&&
        <FormFields key={draft+':'+invoiceDetail.data.invoice.revision} busy={command.busy} submit={t('Save line discount','আইটেমের ছাড় সংরক্ষণ করুন')} fields={[
          {name:'lineId',label:t('Line','আইটেম'),required:true,options:options(invoiceDetail.data.lines,'label')},
          minor('discount',t('Discount amount (BDT)','ছাড়ের পরিমাণ (টাকা)')),
          {name:'reason',label:t('Reason','কারণ'),required:true},
        ]} run={async v=>{await command.run('patch','/invoices/'+draft+'/discount',{...v,revision:invoiceDetail.data?.invoice.revision});}}/>}
      {!canInvoice&&invoiceDetail.data.invoice.status==='draft'&&<p className="workspace-notice">
        {t('Invoice issuance and payment collection await approval.','চালান ইস্যু ও পরিশোধ সংগ্রহ অনুমোদনের অপেক্ষায়।')}</p>}
      <div className="mt-3 flex gap-2"><Button variant="outline" onClick={()=>setDraft('')}>{t('Close','বন্ধ করুন')}</Button>
        {invoiceDetail.data.invoice.status==='draft'&&<Button disabled={command.busy||!canInvoice} onClick={async()=>{
          if(window.confirm(t('Issue this reviewed invoice?','পর্যালোচিত চালানটি ইস্যু করবেন?'))&&
            await command.run('post','/invoices/'+draft+'/issue',{confirmed:true,revision:invoiceDetail.data?.invoice.revision}))setDraft('');
        }}>{t('Issue','ইস্যু')}</Button>}
      </div></>}
      </DialogContent>
    </Dialog>
    {selected&&section.current==='invoices'&&<Panel title={String(selected.number)}>
      <Rows rows={[{total_minor:selected.total_minor,collected_minor:
        receipts.data?.reduce((sum,row)=>sum+BigInt(String(row.amount_minor??0)),0n).toString()??selected.collected_minor}]}
        columns={[{field:'total_minor',type:'money',label:t('Invoice total','চালানের মোট')},
          {field:'collected_minor',type:'money',label:t('Collected','জমা')}]}/>
      {!canInvoice&&<p className="workspace-notice">{t('Payment collection is awaiting approval. Existing receipts remain visible.',
        'পরিশোধ সংগ্রহ অনুমোদনের অপেক্ষায়। আগের রসিদ দেখা যায়।')}</p>}
      <Rows rows={receipts.data??[]} loading={receipts.isLoading} error={receipts.isError} columns={[
        {field:'tender',label:t('Tender','পরিশোধ পদ্ধতি')},{field:'amount_minor',label:t('Amount','পরিমাণ'),type:'money'},
        {field:'recorded_at',label:t('Recorded','তারিখ'),type:'date'},
      ]} action={approval?row=><Button size="sm" variant="outline" onClick={()=>setRefund({...row,request:true})}>{t('Request refund','ফেরতের আবেদন')}</Button>:undefined}/>
      <FormFields busy={command.busy||!canInvoice} submit={t('Record received payment','গৃহীত পরিশোধ সংরক্ষণ')} fields={[
        {name:'tender',label:t('Tender','পরিশোধ পদ্ধতি'),required:true,options:[{value:'cash',label:t('Cash','নগদ')},{value:'bkash',label:'bKash'},
          {value:'nagad',label:'Nagad'},{value:'card',label:t('Card','কার্ড')},{value:'bank',label:t('Bank','ব্যাংক')}]},
        minor('amount',t('Received amount (BDT)','গৃহীত পরিমাণ (টাকা)')),{name:'reference',label:t('External reference, if applicable','রেফারেন্স, প্রযোজ্য হলে')},
      ]} run={async (v,form)=>{if(await command.run('post','/invoices/'+selected.id+'/receipts',{...v,key:paymentKey,reference:v.reference||undefined})){
        form.reset();setPaymentKey(crypto.randomUUID());}}} />
      <details className="mt-4"><summary className="cursor-pointer mb-3">{t('Record a physical return','ফেরত পণ্য রেকর্ড করুন')}</summary>
        <FormFields busy={command.busy} submit={t('Record return','ফেরত সংরক্ষণ করুন')} fields={[
          {name:'line',label:t('Original invoice lot','চালানের মূল ব্যাচ'),required:true,options:(returnable.data??[])
            .filter(row=>Number(row.eligible_units)>0).map(row=>({value:row.line_id+':'+row.lot_id,label:row.label+' · '+row.lot_number+' · '+row.eligible_units}))},
          {name:'quantity',label:t('Returned units','ফেরত একক'),type:'number',required:true},
          {name:'reason',label:t('Reason','কারণ'),required:true},
        ]} run={async (v,form)=>{
          const [lineId,lotId]=v.line.split(':');
          if(await command.run('post','/product-returns',{key:returnKey,lineId,lotId,quantity:Number(v.quantity),reason:v.reason})){
            setReturnKey(crypto.randomUUID());form.reset();
          }
        }}/></details>
    </Panel>}
    {section.current==='cash'&&<Panel title={t('Cash drawer','নগদ হিসাব')}>
      <DataFreshness updatedAt={cash.dataUpdatedAt} isError={cash.isRefetchError}/>
      {!canCash&&<p className="workspace-notice">{t('Cash drawer operations are awaiting approval.','নগদ হিসাব পরিচালনা অনুমোদনের অপেক্ষায়।')}</p>}
      <Rows rows={cash.data??[]} loading={cash.isLoading} error={cash.isError} columns={[
        {field:'business_day',label:t('Business day','কার্যদিবস')},{field:'opening_minor',type:'money',label:t('Opening','প্রারম্ভিক')},
        {field:'expected_minor',type:'money',label:t('Expected','প্রত্যাশিত')},{field:'counted_minor',type:'money',label:t('Counted','গণনা করা')},
        {field:'variance_minor',type:'money',label:t('Variance','পার্থক্য')},
      ]} action={row=>!row.closed_at&&<Button size="sm" variant="outline" disabled={!canCash} onClick={()=>setDrawer(row)}>{t('Close drawer','নগদ হিসাব বন্ধ করুন')}</Button>} />
      {drawer?<FormFields fields={[minor('counted',t('Cash counted (BDT)','গণনা করা নগদ (টাকা)')),{name:'note',label:t('Closing note','সমাপনী নোট'),required:true}]}
        busy={command.busy} submit={t('Close drawer','নগদ হিসাব বন্ধ করুন')} run={async v=>{if(await command.run('post','/cash/'+drawer.id+'/close',v))setDrawer(null);}} />
        :<FormFields fields={[minor('opening',t('Opening cash (BDT)','প্রারম্ভিক নগদ (টাকা)'))]} busy={command.busy||!canCash}
          submit={t('Open drawer','নগদ হিসাব খুলুন')} run={async (v,form)=>{if(await command.run('post','/cash',v))form.reset();}} />}
      {capabilities.data?.cashAdjustments&&<details className="mt-4"><summary className="cursor-pointer">{t('Cash movement review','নগদ চলাচল পর্যালোচনা')}</summary>
        <Rows rows={cashMovements.data??[]} loading={cashMovements.isLoading} error={cashMovements.isError} columns={[
          {field:'business_day',label:t('Business day','কার্যদিবস')},{field:'delta_minor',type:'money',label:t('Movement','চলাচল')},
          {field:'reason',label:t('Reason','কারণ')},{field:'status',type:'state',label:t('Status','অবস্থা')},
        ]} action={approval?row=>row.status==='requested'&&<Button size="sm" variant="outline" onClick={()=>setCashReview(row)}>
          {t('Review','পর্যালোচনা')}</Button>:undefined}/>
        {cashReview&&<FormFields key={String(cashReview.id)} busy={command.busy||!canCash} submit={t('Record decision','সিদ্ধান্ত সংরক্ষণ')} fields={[
          {name:'decision',label:t('Decision','সিদ্ধান্ত'),required:true,options:[
            {value:'approve',label:t('Approve','অনুমোদন')},{value:'decline',label:t('Decline','প্রত্যাখ্যান')}]},
          {name:'reason',label:t('Reason','কারণ'),required:true},
        ]} run={async v=>{if(await command.run('post','/cash/adjustments/'+cashReview.id+'/decision',
          {approved:v.decision==='approve',reason:v.reason}))setCashReview(null);}}/>}
        {cash.data?.some(row=>!row.closed_at&&String(row.business_day).slice(0,10)===dhakaToday())&&
          <FormFields busy={command.busy||!canCash} submit={t('Request cash movement','নগদ চলাচলের অনুরোধ')} fields={[
            {name:'direction',label:t('Direction','দিক'),required:true,options:[
              {value:'in',label:t('Cash in','নগদ জমা')},{value:'out',label:t('Cash out','নগদ বের')}]},
            minor('amount',t('Amount (BDT)','পরিমাণ (টাকা)')),{name:'reason',label:t('Reason','কারণ'),required:true},
          ]} run={async (v,form)=>{if(await command.run('post','/cash/adjustments',{...v,key:cashMovementKey})){
            setCashMovementKey(crypto.randomUUID());form.reset();
          }}}/>}
      </details>}
    </Panel>}
    {section.current==='returns'&&<Panel title={t('Stock return review','ফেরত মজুত পর্যালোচনা')}>
      <Rows rows={returns.data??[]} loading={returns.isLoading} error={returns.isError} columns={[
        {field:'label',label:t('Product','পণ্য')},{field:'lot_number',label:t('Lot','ব্যাচ')},
        {field:'units',label:t('Units','একক')},{field:'reason',label:t('Reason','কারণ')},{field:'decision',label:t('Disposition','নিষ্পত্তি')},
        {field:'allocated_minor',type:'money',label:t('Allocated refund','বরাদ্দ ফেরত')},
      ]} action={row=><div className="flex justify-end gap-2">
        {!row.decision&&<Button size="sm" variant="outline" disabled={!capabilities.data?.returnDisposition}
          onClick={()=>setReturnDecision(row)}>{t('Review','পর্যালোচনা')}</Button>}
        {capabilities.data?.refundAllocation&&canInvoice&&!row.allocated_minor&&<Button size="sm" variant="outline"
          onClick={()=>setAllocation(row)}>{t('Allocate settled refund','সম্পন্ন ফেরত বরাদ্দ করুন')}</Button>}
      </div>}/>
      {returnDecision&&<FormFields busy={command.busy} submit={t('Record disposition','নিষ্পত্তি সংরক্ষণ করুন')} fields={[
        {name:'decision',label:t('Disposition','নিষ্পত্তি'),required:true,options:[
          {value:'quarantine',label:t('Quarantine','পৃথক রাখুন')},{value:'supplier_return',label:t('Return to supplier','সরবরাহকারীকে ফেরত')},
          {value:'discard',label:t('Discard','বাতিল করুন')}]},{name:'reason',label:t('Reason','কারণ'),required:true},
      ]} run={async v=>{if(await command.run('post','/product-returns/'+returnDecision.id+'/decision',v))setReturnDecision(null);}}/>}
      {allocation&&<FormFields key={String(allocation.id)} busy={command.busy||settlements.isLoading} submit={t('Record allocation','বরাদ্দ সংরক্ষণ করুন')} fields={[
        {name:'settlementId',label:t('Settled refund for this invoice','এই চালানের সম্পন্ন ফেরত'),required:true,options:options(
          (settlements.data??[]).filter(row=>BigInt(String(row.available_minor))>0n),'reason')},
        minor('amount',t('Amount (BDT)','পরিমাণ (টাকা)')),{name:'reason',label:t('Reason','কারণ'),required:true},
      ]} run={async v=>{
        if(await command.run('post','/product-returns/'+allocation.id+'/refund-allocation',v))setAllocation(null);
      }}/>}
    </Panel>}
    {section.current==='invoices'&&capabilities.data?.documentDelivery&&selected?.status==='issued'&&
      <Panel title={t('Invoice document','চালান নথি')}><DocumentDelivery path={'/invoices/'+selected.id}/></Panel>}
    {section.current==='returns'&&<Panel title={t('Refund review','ফেরত পর্যালোচনা')}>
      <Rows rows={refunds.data??[]} loading={refunds.isLoading} error={refunds.isError} columns={[
        {field:'requested_minor',type:'money',label:t('Amount requested','আবেদনের পরিমাণ')},{field:'reason',label:t('Reason','কারণ')},
        {field:'status',type:'state',label:t('Status','অবস্থা')},{field:'detail',label:t('Decision note','সিদ্ধান্ত নোট')},
      ]} action={row=>row.approved===null&&<Button size="sm" variant="outline" disabled={!canInvoice||!capabilities.data?.refundPosting}
        onClick={()=>setRefund(row)}>{t('Record decision','সিদ্ধান্ত সংরক্ষণ')}</Button>} />
      {refund&&(refund.request?<FormFields busy={command.busy} submit={t('Request refund','ফেরতের আবেদন')} fields={[
        minor('amount',t('Amount (BDT)','পরিমাণ (টাকা)')),{name:'reason',label:t('Reason','কারণ'),required:true},
      ]} run={async v=>{if(await command.run('post','/refunds',{...v,receiptId:refund.id}))setRefund(null);}} />
      :<FormFields busy={command.busy} submit={t('Record decision','সিদ্ধান্ত সংরক্ষণ')} fields={[
        {name:'decision',label:t('Decision','সিদ্ধান্ত'),required:true,options:[
          refund.authorized_at?{value:'settle',label:t('Record completed payout','সম্পন্ন ফেরত রেকর্ড করুন')}:
            {value:'authorize',label:t('Authorize payout','ফেরত দেওয়ার অনুমোদন দিন')},
          {value:'decline',label:t('Decline','প্রত্যাখ্যান')}]},
        ...(refund.authorized_at?[{name:'proof',label:t('Completed payout evidence','সম্পন্ন ফেরতের প্রমাণ')}]:[]),
        {name:'detail',label:t('Note','নোট'),required:true},
      ]} run={async ({decision,proof,detail})=>{
        const path='/refunds/'+refund.id;
        const saved=decision==='authorize'?await command.run('post',path+'/authorize',{detail}):
          await command.run('post',path+'/decision',{detail,approved:decision==='settle',proof:decision==='settle'?proof||undefined:undefined});
        if(saved)setRefund(null);
      }} />)}
    </Panel>}
  </>;
}

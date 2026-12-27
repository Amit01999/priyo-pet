import {useState} from 'react';
import {Link} from 'react-router-dom';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormFields, Panel, Rows, dhakaToday, download, moneyMinor, useCommand, useLocale, useText, useWorkspace, type Column, type Row } from './ui';

export function ManagementOverview({inventory=true}:{inventory?:boolean}){
  const t=useText();
  const locale=useLocale();
  const {admin}=useAdminAuth();
  const digest=useWorkspace<{enabled:boolean;subscribed:boolean;history:Row[]}>(admin?.role==='manager'&&inventory?'/inventory/digest':null);
  const command=useCommand();
  const data=useWorkspace<{summary:Row;trend:Row[];top:Row[];asOf:string}>('/dashboard/management',true);
  const today=dhakaToday(), manager=admin?.role==='manager';
  const shop=useWorkspace<Row[]>(manager?'/reports/products?'+new URLSearchParams({
    from:today.slice(0,8)+'01',to:today,channel:'web-verified',locale,
  }):null,true);
  const purchases=useWorkspace<Row[]>(manager&&inventory?'/purchases?limit=4':null,true);
  const summary=data.data?.summary;
  const number=new Intl.NumberFormat(locale);
  const metrics=summary?[
    [t('New clients this month','এই মাসে নতুন অভিভাবক'),number.format(Number(summary.new_month))],
    [t('Cash drawers open','খোলা নগদ হিসাব'),number.format(Number(summary.drawers_open))],
    [t('Cash drawers closed today','আজ বন্ধ নগদ হিসাব'),number.format(Number(summary.drawers_closed))],
    [t('Expired batches','মেয়াদোত্তীর্ণ ব্যাচ'),number.format(Number(summary.expired_lots))],
    [t('Clinic collections this month','এই মাসে ক্লিনিকে জমা'),moneyMinor(summary.month_collected_minor,locale)],
    [t('Outstanding clinic balance','ক্লিনিকের বকেয়া'),moneyMinor(summary.outstanding_minor,locale)],
  ]:[];
  return <Panel title={t('Management overview','পরিচালনার সারসংক্ষেপ')}>
    {data.isLoading&&<p role="status">{t('Loading performance summary…','পরিচালনার তথ্য লোড হচ্ছে…')}</p>}
    {data.isError&&<p role="alert">{t('Performance summary unavailable.','পরিচালনার তথ্য পাওয়া যায়নি।')}</p>}
    <dl className="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
      {metrics.map(([label,value])=><div key={label} className="flex items-baseline justify-between gap-3 border-b pb-2">
        <dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    {data.data&&<><p className="mt-3 text-sm text-muted-foreground">{t('Updated','হালনাগাদ')} {new Intl.DateTimeFormat(locale,{
      dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Dhaka',
    }).format(new Date(data.data.asOf))}</p>
    <div className="workspace-overview-grid mt-4">
    <section><h3 className="mb-2 font-semibold">{t('Billed services and products, last 30 days','গত ৩০ দিনের সেবা ও পণ্যের চালান')}</h3>
      <Rows rows={data.data.trend} columns={[{field:'day',type:'date',label:t('Day','দিন')},{field:'service_minor',type:'money',label:t('Services','সেবা')},
        {field:'product_minor',type:'money',label:t('Products','পণ্য')}]}/>
    </section>
    <section><h3 className="mb-2 font-semibold">{t('Top items on issued invoices','ইস্যু করা চালানে বেশি বিক্রিত পণ্য')}</h3>
      <Rows rows={data.data.top} columns={[{field:'sku',label:'SKU'},{field:'label',label:t('Item','পণ্য')},{field:'units',type:'number',label:t('Units','একক')}]}/>
    </section></div></>}
    {manager&&<div className="workspace-overview-grid mt-4">
      <section><h3 className="mb-2 font-semibold">{t('Top verified online products this month','এই মাসে যাচাইকৃত অনলাইন বিক্রিতে শীর্ষ পণ্য')}</h3>
        <Rows rows={(shop.data??[]).filter(row=>Number(row.units)>0).slice(0,10)} loading={shop.isLoading} error={shop.isError} columns={[
          {field:'label',label:t('Product','পণ্য')},{field:'units',type:'number',label:t('Units','একক')},
          {field:'sales_minor',type:'money',label:t('After discounts','ছাড়ের পর')}]}/>
        <Button size="sm" variant="ghost" asChild><Link to="/admin/workspace?view=reports&section=products">
          {t('View product reports','পণ্য প্রতিবেদন দেখুন')}</Link></Button>
      </section>
      {inventory&&<section><h3 className="mb-2 font-semibold">{t('Recent supplier purchases','সাম্প্রতিক সরবরাহকারী ক্রয়')}</h3>
        <Rows rows={purchases.data??[]} loading={purchases.isLoading} error={purchases.isError} columns={[
          {field:'supplier',label:t('Supplier','সরবরাহকারী')},{field:'purchased_on',type:'date',label:t('Purchased','ক্রয়ের তারিখ')},
          {field:'lot_count',type:'number',label:t('Batches','ব্যাচ')}]}/>
        <Button size="sm" variant="ghost" asChild><Link to="/admin/workspace?view=pharmacy&section=purchases">
          {t('Review purchases','ক্রয় দেখুন')}</Link></Button>
      </section>}
    </div>}
    {digest.data&&<details className="mt-4"><summary className="cursor-pointer">{t('Inventory alert email','মজুত সতর্কতা ইমেইল')}</summary>
      <p className="my-2 text-sm text-muted-foreground">{t('Daily alerts use your staff address and Dhaka time.','দৈনিক সতর্কতা আপনার কর্মী ইমেইলে ঢাকা সময়ে পাঠানো হয়।')}</p>
      <Button type="button" variant="outline" disabled={command.busy||(!digest.data.enabled&&!digest.data.subscribed)}
        onClick={()=>command.run('patch','/inventory/digest',{subscribed:!digest.data?.subscribed})}>
        {digest.data.subscribed?t('Stop inventory emails','মজুত ইমেইল বন্ধ করুন'):t('Enable inventory emails','মজুত ইমেইল চালু করুন')}
      </Button>
      <Rows rows={digest.data.history} columns={[{field:'business_day',label:t('Dhaka day','ঢাকার তারিখ')},
        {field:'status',type:'state',label:t('Dispatch status','পাঠানোর অবস্থা')}]}/>
    </details>}
  </Panel>;
}

export function OperationalReports(){
  const t=useText();
  const locale=useLocale();
  const [kind,setKind]=useState<'daily-finance'|'monthly-finance'|'doctor-visits'|'inventory'|'inventory-losses'>('daily-finance');
  const [from,setFrom]=useState(dhakaToday),[to,setTo]=useState(dhakaToday);
  const path='/reports/'+(kind==='monthly-finance'?'daily-finance':kind)+'?'+new URLSearchParams({from,to,locale,group:kind==='monthly-finance'?'month':'day'});
  const invalid=!from||!to||to<from||Date.parse(to)-Date.parse(from)>366*86_400_000;
  const data=useWorkspace<Row[]>(invalid?null:path,true);
  const cols:Record<Exclude<typeof kind,'monthly-finance'>,Column[]> = {
    'daily-finance':[
      {field:'day',label:t('Dhaka day','ঢাকার তারিখ')},{field:'invoice_count',label:t('Invoices','চালান')},
      {field:'issued_minor',type:'money',label:t('Billed','বিল করা হয়েছে')},{field:'collected_minor',type:'money',label:t('Collected','জমা')},
      {field:'refunded_minor',type:'money',label:t('Refunded','ফেরত')},{field:'net_receipts_minor',type:'money',label:t('Net receipts','নিট জমা')},
      {field:'shop_verified_minor',type:'money',label:t('Verified shop payments','দোকানের যাচাইকৃত পরিশোধ')},
      {field:'shop_refunded_minor',type:'money',label:t('Posted shop refunds','দোকানের নথিভুক্ত ফেরত')},
      {field:'shop_credit_minor',type:'money',label:t('Posted shop credits','দোকানের নথিভুক্ত ক্রেডিট')},
    ],
    'doctor-visits':[
      {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'appointments',label:t('Appointments','অ্যাপয়েন্টমেন্ট')},
      {field:'completed',label:t('Completed','সম্পন্ন')},{field:'cancelled',label:t('Cancelled','বাতিল')},{field:'no_show',label:t('No show','অনুপস্থিত')},
    ],
    'inventory':[
      {field:'sku',label:'SKU'},{field:'name',label:t('Medicine','ওষুধ')},{field:'available',label:t('Available','উপলব্ধ')},
      {field:'expired',label:t('Expired','মেয়াদোত্তীর্ণ')},{field:'near_expiry',label:t('Near expiry','মেয়াদ প্রায় শেষ')},
      {field:'purchase_priority',label:t('Reorder','পুনরায় ক্রয়')},{field:'sold',label:t('Sold','বিক্রি')},
      {field:'adjustments',label:t('Adjusted','সমন্বয়')},{field:'return_intake',label:t('Returns','ফেরত')},{field:'movement_band',label:t('Velocity','বিক্রয়ের গতি')},
    ],
    'inventory-losses':[
      {field:'sku',label:'SKU'},{field:'name',label:t('Medicine','ওষুধ')},
      {field:'classification',type:'state',label:t('Loss class','ক্ষতির শ্রেণি')},
      {field:'postings',label:t('Movements','চলাচল')},{field:'units',label:t('Removed units','সরানো একক')},
      {field:'cost_minor',type:'money',label:t('Recorded cost','নথিভুক্ত মূল্য')},
    ],
  };
  return <Panel title={t('Operational reports','কার্যক্রমের প্রতিবেদন')}>
    <div className="flex flex-wrap gap-3 mb-3">
      <label>{t('Report','প্রতিবেদন')} <select className="block rounded border p-2" value={kind} onChange={e=>setKind(e.target.value as typeof kind)}>
        <option value="daily-finance">{t('Daily finance','দৈনিক আর্থিক হিসাব')}</option>
        <option value="monthly-finance">{t('Monthly finance','মাসিক আর্থিক হিসাব')}</option>
        <option value="doctor-visits">{t('Doctor visits','চিকিৎসকের পরামর্শ')}</option>
        <option value="inventory">{t('Inventory and reorder','মজুত ও পুনরায় ক্রয়')}</option>
        <option value="inventory-losses">{t('Inventory losses','মজুত ক্ষতি')}</option>
      </select></label>
      <label>{t('From','শুরু')}<Input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>{t('To','শেষ')}<Input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <div className="flex items-end gap-2">{['csv','pdf'].map(format=><Button key={format} variant="outline" disabled={invalid}
        onClick={()=>download(path+'&format='+format,kind+'.'+format)}>{format.toUpperCase()}</Button>)}</div>
    </div>
    {invalid?<p role="alert">{t('Choose a date range of up to 366 days.','সর্বোচ্চ ৩৬৬ দিনের সময়সীমা বেছে নিন।')}</p>:
      <Rows rows={data.data??[]} columns={cols[kind==='monthly-finance'?'daily-finance':kind]} loading={data.isLoading} error={data.isError}/>}
  </Panel>;
}

function LotEvidence(){
  const t=useText();
  const [page,setPage]=useState(1);
  const [onlyMissing,setOnlyMissing]=useState(false);
  const [selected,setSelected]=useState<string>();
  const evidence=useWorkspace<Array<{id:string;order_number:string;product:string;variant_label:string|null;occurred_at:string|null;
    deducted:string;allocated:string;evidence:'matched'|'missing'|'mismatch';lots:Row[]}>>('/inventory/lot-evidence?page='+page+'&missing='+onlyMissing);
  const record=evidence.data?.find(row=>row.id===selected);
  const status={matched:t('Matched','মিলেছে'),missing:t('Missing','প্রমাণ নেই'),mismatch:t('Mismatch','অমিল')};
  return <section className="mt-6 border-t pt-4">
    <h3 className="font-medium">{t('Shop deductions for linked medicines','সংযুক্ত ওষুধের দোকান থেকে বিক্রির হিসাব')}</h3>
    <p className="my-2 text-sm text-muted-foreground">{t(
      'Only recorded lot allocations are shown. Older sales may predate the link. Review missing evidence before making any stock decision.',
      'শুধু নথিভুক্ত ব্যাচ বরাদ্দ দেখানো হয়েছে। কিছু বিক্রি সংযোগের আগের হতে পারে। মজুতের সিদ্ধান্ত নেওয়ার আগে প্রমাণ যাচাই করুন।')}</p>
    <label className="mb-3 block"><input type="checkbox" checked={onlyMissing} onChange={event=>{
      setOnlyMissing(event.target.checked);setSelected(undefined);setPage(1);
    }}/> {t('Only missing or mismatched evidence','শুধু প্রমাণ নেই বা অমিল আছে এমন রেকর্ড')}</label>
    <Rows rows={(evidence.data??[]).map(({lots,...row})=>({...row,evidence:status[row.evidence]}))}
      loading={evidence.isLoading} error={evidence.isError} columns={[
        {field:'order_number',label:t('Order','অর্ডার')},{field:'product',label:t('Product','পণ্য')},
        {field:'variant_label',label:t('Variant','ধরন')},{field:'occurred_at',type:'dateTime',label:t('Recorded','নথিভুক্ত')},
        {field:'deducted',type:'number',label:t('Deducted','কাটা হয়েছে')},{field:'allocated',type:'number',label:t('Allocated','বরাদ্দ')},
        {field:'evidence',label:t('Evidence','প্রমাণ')},
      ]} action={row=><Button size="sm" variant="outline" onClick={()=>setSelected(String(row.id))}>
        {t('View lots','ব্যাচ দেখুন')}</Button>}/>
    {record&&<div className="mt-3 rounded-md border p-3">
      <h4 className="mb-2 font-medium">{record.order_number} · {record.product}</h4>
      {record.lots.length?<Rows rows={record.lots} columns={[
        {field:'lot_number',label:t('Lot','ব্যাচ')},{field:'expires_on',type:'date',label:t('Expiry','মেয়াদ')},
        {field:'units',type:'number',label:t('Units','একক')},{field:'cost_minor',type:'money',label:t('Recorded unit cost','নথিভুক্ত একক খরচ')},
      ]}/>:<p>{t('No lot allocation was recorded for this deduction.','এই বিক্রির জন্য কোনো ব্যাচ বরাদ্দ নথিভুক্ত নেই।')}</p>}
      <Button variant="ghost" size="sm" onClick={()=>setSelected(undefined)}>{t('Close','বন্ধ করুন')}</Button>
    </div>}
    <div className="mt-3 flex gap-2">
      <Button variant="outline" disabled={page<=1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
      <Button variant="outline" disabled={(evidence.data?.length??0)<25} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
    </div>
  </section>;
}

export function StockReview(){
  const t=useText();
  const action=useCommand();
  const [page,setPage]=useState(1);
  const [hold,setHold]=useState<Row|null>(null);
  const data=useWorkspace<{links:Row[];reviews:Row[];holds:Row[];enabled:boolean}>('/inventory/reconciliation?page='+page,true);
  const medicines=useWorkspace<Row[]>('/medicines?limit=100');
  return <Panel title={t('Shared stock reconciliation','সমন্বিত মজুত যাচাই')}>
    <Rows rows={data.data?.links??[]} loading={data.isLoading} error={data.isError} columns={[
      {field:'product',label:t('Shop product','দোকানের পণ্য')},{field:'medicine',label:t('Medicine','ওষুধ')},
      {field:'projected',label:t('Published quantity','প্রকাশিত পরিমাণ')},{field:'eligible',label:t('Eligible lots','যোগ্য ব্যাচ')},
    ]} action={row=>String(row.projected)!==String(row.eligible)&&<Button variant="outline" size="sm" disabled={!data.data?.enabled||action.busy}
      onClick={()=>action.run('post','/inventory/reconciliation/'+row.id+'/project')}>{t('Refresh projection','প্রকাশিত পরিমাণ হালনাগাদ')}</Button>}/>
    <Rows rows={data.data?.reviews??[]} columns={[
      {field:'product',label:t('Shop product','দোকানের পণ্য')},{field:'medicine',label:t('Medicine','ওষুধ')},
      {field:'quantity',label:t('Verified quantity','যাচাইকৃত পরিমাণ')},{field:'evidence',label:t('Evidence','প্রমাণ')},{field:'decision',label:t('Decision','সিদ্ধান্ত')},
    ]} action={row=>!row.decision&&<div className="flex gap-2 justify-end">{['linked','declined'].map(decision=><Button key={decision} size="sm" variant="outline"
      disabled={action.busy||(decision==='linked'&&!data.data?.enabled)} onClick={()=>{
        if(window.confirm(t('Confirm review of the SKU mapping and opening quantities.','SKU সংযোগ ও শুরুর পরিমাণ যাচাই নিশ্চিত করুন।')))
          void action.run('post','/inventory/link-review/'+row.id+'/decision',{decision,reviewed:true});
      }}>{decision==='linked'?t('Link','সংযোগ করুন'):t('Decline','প্রত্যাখ্যান')}</Button>)}</div>}/>
    <details className="my-4"><summary className="cursor-pointer">{t('Propose a shared SKU','সমন্বিত SKU প্রস্তাব করুন')}</summary>
      <FormFields busy={action.busy} submit={t('Request review','পর্যালোচনার অনুরোধ')} fields={[
        {name:'productId',label:t('Shop product reference','দোকানের পণ্যের রেফারেন্স'),required:true},
        {name:'variantId',label:t('Shop variant reference','দোকানের ভ্যারিয়েন্ট রেফারেন্স')},
        {name:'medicineId',label:t('Medicine','ওষুধ'),required:true,options:(medicines.data??[]).map(row=>({label:String(row.name),value:String(row.id)}))},
        {name:'quantity',label:t('Count in matching base units','একই মূল এককে গণনা'),required:true,type:'number'},
        {name:'evidence',label:t('Count and unit evidence','গণনা ও এককের প্রমাণ'),required:true},
      ]} run={async (v,form)=>{
        if(window.confirm(t('Confirm that one shop unit equals one pharmacy base unit.','দোকানের এক একক ফার্মেসির এক মূল এককের সমান নিশ্চিত করুন।'))&&
          await action.run('post','/inventory/link-review',{...v,variantId:v.variantId||undefined,quantity:Number(v.quantity),unitsMatch:true}))form.reset();
      }}/>
    </details>
    <h3 className="font-medium">{t('Shop return holds','দোকানের ফেরত পণ্য পর্যালোচনা')}</h3>
    <Rows rows={data.data?.holds??[]} columns={[{field:'medicine',label:t('Medicine','ওষুধ')},{field:'units',label:t('Units','একক')},
      {field:'exact_lot_evidence',type:'state',label:t('Lot evidence','ব্যাচের প্রমাণ')},{field:'decision',label:t('Disposition','নিষ্পত্তি')}]}
      action={row=>!row.decision&&<Button size="sm" variant="outline" onClick={()=>setHold(row)}>{t('Review','পর্যালোচনা')}</Button>}/>
    {hold&&<FormFields key={hold.id} busy={action.busy} submit={t('Save disposition','নিষ্পত্তি সংরক্ষণ করুন')} fields={[
      {name:'decision',label:t('Disposition','নিষ্পত্তি'),required:true,options:[{value:'quarantine',label:t('Quarantine','পৃথক রাখুন')},
        {value:'supplier_return',label:t('Return to supplier','সরবরাহকারীকে ফেরত')},{value:'discard',label:t('Discard','বাতিল করুন')}]},
      {name:'note',label:t('Decision note','সিদ্ধান্তের নোট'),required:true},
    ]} run={async v=>{if(await action.run('post','/inventory/shop-return-holds/'+hold.id+'/decision',v))setHold(null);}}/>}
    <div className="mt-3 flex gap-2"><Button variant="outline" disabled={page<=1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
      <Button variant="outline" disabled={(data.data?.links.length??0)<25&&(data.data?.reviews.length??0)<25&&(data.data?.holds.length??0)<25}
        onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button></div>
    <LotEvidence/>
  </Panel>;
}

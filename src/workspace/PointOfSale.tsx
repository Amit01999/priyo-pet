import {useDeferredValue,useRef,useState,type FormEvent} from 'react';
import {Minus,Package,Plus,Search,ShoppingBasket,Trash2} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Sheet,SheetContent,SheetDescription,SheetHeader,SheetTitle} from '@/components/ui/sheet';
import {formatDhakaDate} from '@/lib/commercialFormat';
import {moneyMinor,useCommand,useLocale,useText,useWorkspace,type Row} from './ui';

type Kind='medicine'|'shop'|'service'|'prescribed';
type Item={key:string;kind:Kind;id:string;variant?:string;position?:number;name:string;code?:string;category?:string;price?:string;stock?:number};
type Line={item:Item;quantity:string};

function minor(price?:string) {
  return price&&/^\d+$/.test(price)?BigInt(price):null;
}
function quantity(value:string) {
  const number=Number(value);
  return /^[0-9]+$/.test(value)&&number>=1&&number<=10000?number:null;
}
function linePayload({item,quantity:value}:Line) {
  const units=Number(value);
  if(item.kind==='medicine')return {kind:item.kind,medicineId:item.id,quantity:units};
  if(item.kind==='shop')return {kind:item.kind,productId:item.id,variantId:item.variant,quantity:units};
  if(item.kind==='prescribed')return {kind:item.kind,prescriptionId:item.id,position:item.position,quantity:units};
  return {kind:item.kind,serviceId:item.id,quantity:units};
}

export default function PointOfSale({linkedClient,linkedVisit,finance,dispensing,onDraft}:{linkedClient:string;linkedVisit:string;
  finance:boolean;dispensing:boolean;onDraft:(id:string)=>void}) {
  const t=useText(),locale=useLocale(),command=useCommand(),number=new Intl.NumberFormat(locale);
  const [search,setSearch]=useState('');
  const [clientSearch,setClientSearch]=useState('');
  const [client,setClient]=useState(linkedClient);
  const [visit,setVisit]=useState(linkedVisit);
  const [kind,setKind]=useState<Kind|'all'>('all');
  const [category,setCategory]=useState('');
  const [catalogPage,setCatalogPage]=useState(1);
  const [page,setPage]=useState(1);
  const [rxPage,setRxPage]=useState(1);
  const [lines,setLines]=useState<Line[]>([]);
  const [mobile,setMobile]=useState(false);
  const attempt=useRef<{fingerprint:string;key:string}>();
  const term=useDeferredValue(search.trim());
  const clientTerm=useDeferredValue(clientSearch.trim());
  const catalogParams='?'+new URLSearchParams({search:term,limit:'100',page:String(catalogPage)});
  const medicine=useWorkspace<Row[]>(kind==='all'||kind==='medicine'?'/medicines'+catalogParams:null,true);
  const shop=useWorkspace<Row[]>(kind==='all'||kind==='shop'?'/billing/shop-skus'+catalogParams:null,true);
  const services=useWorkspace<Row[]>('/services');
  const clients=useWorkspace<Row[]>('/billing/clients?'+new URLSearchParams({search:clientTerm}));
  const selected=useWorkspace<Row>(client?'/billing/clients/'+encodeURIComponent(client):null);
  const context=useWorkspace<{visits:Row[];balance:Row}>(client?'/billing/clients/'+encodeURIComponent(client)+'/context':null);
  const prescriptions=useWorkspace<Row[]>(client&&dispensing&&kind==='prescribed'?'/billing/clients/'+encodeURIComponent(client)+'/dispensing?page='+rxPage:null);
  const options=Array.from(new Map([...(clients.data??[]),...(selected.data?[selected.data]:[])].map(row=>[row.id,row])).values());
  const labels={medicine:t('Medicines','ওষুধ'),shop:t('Shop products','দোকানের পণ্য'),service:t('Services','সেবা'),
    prescribed:t('Prescription items','প্রেসক্রিপশনের পণ্য')};
  const all:Item[]=[
    ...(medicine.data??[]).map(row=>({key:'medicine:'+row.id,id:String(row.id),kind:'medicine' as const,name:String(row.name),
      code:String(row.sku),category:row.catalogue_category?String(row.catalogue_category):undefined,price:String(row.selling_minor),stock:Number(row.available)})),
    ...(shop.data??[]).map(row=>({key:'shop:'+row.product_id+':'+(row.variant_id??''),id:String(row.product_id),kind:'shop' as const,
      variant:row.variant_id?String(row.variant_id):undefined,name:String(row.label),category:row.category?String(row.category):undefined,
      price:String(row.selling_minor),stock:row.available==null?undefined:Number(row.available)})),
    ...(catalogPage===1?services.data??[]:[]).map(row=>({key:'service:'+row.id,id:String(row.id),kind:'service' as const,name:String(row.label),
      code:String(row.code),price:String(row.price_minor)})),
    ...(prescriptions.data??[]).map(row=>({key:'rx:'+row.prescription_id+':'+row.position,id:String(row.prescription_id),kind:'prescribed' as const,
      name:String(row.medicine)+' · '+row.pet,code:String(row.sku),position:Number(row.position)})),
  ];
  const matching=all.filter(item=>(kind==='all'||item.kind===kind)&&
    ((item.kind!=='service'&&item.kind!=='prescribed')||[item.name,item.code].some(value=>value?.toLocaleLowerCase().includes(term.toLocaleLowerCase()))));
  const categories=[...new Set(matching.flatMap(item=>item.category?[item.category]:[]))].sort();
  const results=matching.filter(item=>!category||item.category===category);
  const current=lines.map(line=>({...line,item:all.find(item=>item.key===line.item.key)??line.item}));
  const totals=current.map(line=>{
    const price=minor(line.item.price), units=quantity(line.quantity);
    return price===null||units===null?null:price*BigInt(units);
  });
  const known=totals.reduce<bigint>((sum,value)=>sum+(value??0n),0n);
  const pendingPrice=totals.some(value=>value===null);
  const priceText=(price:bigint|null)=>price===null?t('Confirmed on draft','খসড়ায় নিশ্চিত হবে'):moneyMinor(price.toString(),locale);
  const count=current.reduce((sum,line)=>sum+(quantity(line.quantity)??0),0);
  const unavailable=current.some(({item,quantity:value})=>quantity(value)===null||item.stock!==undefined&&Number(value)>item.stock);
  const validVisit=!visit||context.data?.visits.some(item=>item.id===visit);
  const canSave=Boolean(selected.data?.id===client&&validVisit&&lines.length&&!unavailable&&!command.busy);

  function add(item:Item) {
    setLines(previous=>{
      const line=previous.find(row=>row.item.key===item.key);
      const next=(quantity(line?.quantity??'')??0)+1;
      if(next>10000||item.stock!==undefined&&next>item.stock)return previous;
      if(line)return previous.map(row=>row.item.key===item.key?{item,quantity:String(next)}:row);
      return previous.length<75?[...previous,{item,quantity:'1'}]:previous;
    });
  }
  function update(key:string,value:string) {
    setLines(previous=>previous.map(line=>line.item.key===key?{...line,quantity:value}:line));
  }
  async function save(event:FormEvent) {
    event.preventDefault();
    if(!canSave)return;
    const payload={clientId:client,visitId:visit||undefined,lines:current.map(linePayload)};
    const fingerprint=JSON.stringify(payload);
    if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};
    const saved=await command.run<{id:string}>('post','/invoices',{...payload,key:attempt.current.key});
    if(saved){attempt.current=undefined;setLines([]);setMobile(false);onDraft(saved.id);}
  }
  function changeClient(id:string) {
    setClient(id);setVisit('');setRxPage(1);
    setLines(previous=>previous.filter(line=>line.item.kind!=='prescribed'));
  }

  const cart=(suffix:string)=><form className="pos-cart" onSubmit={save} aria-label={t('Invoice draft','চালানের খসড়া')}>
    <div className="pos-cart-head"><h2>{t('Current invoice','বর্তমান চালান')}</h2><span>{number.format(count)} {t(count===1?'unit':'units','একক')}</span></div>
    <div className="pos-receiver">
      <label>{t('Find a client','অভিভাবক খুঁজুন')}<Input value={clientSearch} disabled={command.busy}
        maxLength={160} onChange={event=>setClientSearch(event.target.value)}/></label>
      <label>{t('Billing client','বিলের অভিভাবক')}
        <select value={client} disabled={command.busy} onChange={event=>changeClient(event.target.value)}>
          <option value="">{t('Select client','অভিভাবক নির্বাচন করুন')}</option>
          {options.map(row=><option key={row.id} value={row.id}>{row.name} · {row.phone}</option>)}
        </select>
      </label>
      {clients.isError||selected.isError||context.isError?<p role="alert">{t('Billing context is unavailable.','বিলিংয়ের তথ্য পাওয়া যায়নি।')}</p>:null}
      {context.data&&<>
        <label>{t('Pet and finalized visit','পোষা প্রাণী ও চূড়ান্ত পরামর্শ')}
          <select value={visit} disabled={command.busy} onChange={event=>setVisit(event.target.value)}>
            <option value="">{t('No visit linked','পরামর্শ সংযুক্ত নেই')}</option>
            {context.data.visits.map(row=><option key={row.id} value={row.id}>{row.pet} · {formatDhakaDate(String(row.finalized_at),locale)}</option>)}
          </select>
        </label>
        <div className="pos-balance"><span>{t('Outstanding on issued invoices','ইস্যু করা চালানের বকেয়া')}</span>
          <strong>{moneyMinor(context.data.balance.outstanding_minor,locale)}</strong></div>
        <div className="pos-balance"><span>{t('Previously collected','আগে সংগৃহীত')}</span><strong>{moneyMinor(context.data.balance.collected_minor,locale)}</strong></div>
      </>}
    </div>
    {current.length?<ul className="pos-lines">{current.map(({item,quantity:value},index)=><li key={item.key}>
      <div className="pos-line-title"><strong>{item.name}</strong>
        <Button type="button" size="icon" variant="ghost" disabled={command.busy} aria-label={t('Remove','সরান')+' · '+item.name}
          onClick={()=>setLines(previous=>previous.filter(line=>line.item.key!==item.key))}><Trash2 size={15}/></Button>
      </div>
      <div className="pos-line-controls">
        <span>{priceText(minor(item.price))}</span>
        <div className="pos-stepper">
          <Button type="button" size="icon" variant="ghost" aria-label={t('Decrease quantity','পরিমাণ কমান')+' · '+item.name}
            disabled={command.busy||(quantity(value)??1)<=1} onClick={()=>update(item.key,String(Number(value)-1))}><Minus size={15}/></Button>
          <Input id={'pos-qty-'+suffix+'-'+index} inputMode="numeric" value={value} disabled={command.busy}
            onChange={event=>update(item.key,event.target.value)}
            aria-label={t('Quantity','পরিমাণ')+' · '+item.name} aria-invalid={quantity(value)===null||undefined}/>
          <Button type="button" size="icon" variant="ghost" aria-label={t('Increase quantity','পরিমাণ বাড়ান')+' · '+item.name}
            disabled={command.busy||Number(value)>=Math.min(item.stock??10000,10000)}
            onClick={()=>update(item.key,String((quantity(value)??0)+1))}><Plus size={15}/></Button>
        </div>
        <strong>{priceText(totals[index])}</strong>
      </div>
      {(quantity(value)===null||item.stock!==undefined&&Number(value)>item.stock)&&<p className="text-sm text-destructive">
        {t('Check the quantity and available stock.','পরিমাণ ও উপলব্ধ মজুত যাচাই করুন।')}</p>}
    </li>)}</ul>:<div className="pos-empty"><ShoppingBasket size={24}/><p>{t('Add products, medicines or services.','পণ্য, ওষুধ অথবা সেবা যোগ করুন।')}</p></div>}
    <div className="pos-totals">
      <div><span>{pendingPrice?t('Known subtotal','দাম জানা পণ্যের উপমোট'):t('Subtotal','উপমোট')}</span><strong>{priceText(known)}</strong></div>
      <div><span>{t('Estimated total','আনুমানিক মোট')}</span><strong>{priceText(pendingPrice?null:known)}</strong></div>
      <p>{finance?t('Review pricing, discounts and issuance after saving.','খসড়া সংরক্ষণের পর দাম, ছাড় ও ইস্যু পর্যালোচনা করুন।'):
        t('Drafts are available. Issuance and payment collection await approval.','খসড়া সংরক্ষণ করা যায়। ইস্যু ও পরিশোধ সংগ্রহ অনুমোদনের অপেক্ষায়।')}</p>
      <Button type="submit" disabled={!canSave} className="workspace-primary w-full">
        {command.busy?t('Saving…','সংরক্ষণ হচ্ছে…'):t('Save and review draft','খসড়া সংরক্ষণ ও পর্যালোচনা করুন')}
      </Button>
    </div>
  </form>;

  return <div className="pos-workspace">
    <section className="workspace-card pos-catalogue">
      <div className="pos-cart-head"><h2>{t('Item catalogue','পণ্য ও সেবার তালিকা')}</h2><Package size={19} aria-hidden="true"/></div>
      <label className="pos-search"><Search size={17} aria-hidden="true"/><Input type="search" value={search} maxLength={160}
        aria-label={t('Find medicines and shop items','ওষুধ ও দোকানের পণ্য খুঁজুন')} placeholder={t('Search name or SKU','নাম অথবা SKU খুঁজুন')}
        onChange={event=>{setSearch(event.target.value);setPage(1);setCatalogPage(1);setCategory('');}}/></label>
      <div className="pos-filters">
        <label>{t('Item type','পণ্যের ধরন')}<select value={kind} onChange={event=>{
          setKind(event.target.value as typeof kind);setCategory('');setPage(1);setCatalogPage(1);
        }}>
          <option value="all">{t('All items','সব পণ্য')}</option>
          {Object.entries(labels).filter(([value])=>value!=='prescribed'||dispensing&&client).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>{t('Category','বিভাগ')}<select value={category} onChange={event=>{setCategory(event.target.value);setPage(1);}}>
          <option value="">{t('All categories','সব বিভাগ')}</option>
          {categories.map(value=><option key={value}>{value}</option>)}
        </select></label>
      </div>
      {(medicine.isError||shop.isError||services.isError||prescriptions.isError)&&<p role="alert" className="workspace-notice">
        {t('Some catalogue results could not be loaded.','তালিকার কিছু ফলাফল লোড করা যায়নি।')}</p>}
      {(medicine.isLoading||shop.isLoading||services.isLoading||prescriptions.isLoading)&&<p role="status">{t('Loading catalogue…','পণ্যের তালিকা লোড হচ্ছে…')}</p>}
      {!results.length&&!medicine.isFetching&&!shop.isFetching&&!services.isFetching&&!prescriptions.isFetching&&
        <p className="pos-empty">{t('No matching items.','কোনো পণ্য পাওয়া যায়নি।')}</p>}
      <ul className="pos-results">{results.slice((page-1)*12,page*12).map(item=>{
        const units=quantity(current.find(line=>line.item.key===item.key)?.quantity??'')??0;
        return <li key={item.key}>
          <div><strong>{item.name}</strong><small>{[item.code,item.category??labels[item.kind]].filter(Boolean).join(' · ')}</small></div>
          <div className="pos-result-price"><strong>{priceText(minor(item.price))}</strong>
            {item.stock!==undefined&&<small>{item.stock>0?number.format(item.stock)+' '+t('available','উপলব্ধ'):t('Out of stock','মজুত নেই')}</small>}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={command.busy||item.stock!==undefined&&units>=item.stock||!units&&lines.length>=75}
            aria-label={t('Add','যোগ করুন')+' · '+item.name} onClick={()=>add(item)}><Plus size={16}/>{t('Add','যোগ করুন')}</Button>
        </li>;
      })}</ul>
      {results.length>12&&<div className="pos-pager">
        <Button type="button" variant="outline" size="sm" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <span>{number.format(page)} / {number.format(Math.ceil(results.length/12))}</span>
        <Button type="button" variant="outline" size="sm" disabled={page*12>=results.length} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>}
      {(catalogPage>1||(medicine.data?.length??0)>=100||(shop.data?.length??0)>=100)&&<div className="pos-pager">
        <Button type="button" variant="outline" size="sm" disabled={catalogPage===1}
          onClick={()=>{setCatalogPage(catalogPage-1);setPage(1);setCategory('');}}>{t('Earlier results','আগের ফলাফল')}</Button>
        <Button type="button" variant="outline" size="sm" disabled={(medicine.data?.length??0)<100&&(shop.data?.length??0)<100}
          onClick={()=>{setCatalogPage(catalogPage+1);setPage(1);setCategory('');}}>{t('More catalogue results','তালিকার আরও ফলাফল')}</Button>
      </div>}
      {kind==='prescribed'&&prescriptions.data&&<div className="pos-pager">
        <Button type="button" variant="outline" size="sm" disabled={rxPage===1} onClick={()=>{setRxPage(rxPage-1);setPage(1);}}>{t('Earlier prescription results','আগের প্রেসক্রিপশনের ফল')}</Button>
        <Button type="button" variant="outline" size="sm" disabled={prescriptions.data.length<25} onClick={()=>{setRxPage(rxPage+1);setPage(1);}}>{t('More prescription results','আরও প্রেসক্রিপশনের ফল')}</Button>
      </div>}
    </section>
    <aside className="pos-desktop workspace-card">{cart('desktop')}</aside>
    <div className="pos-mobile-bar">
      <span>{t('Invoice total','চালানের মোট')} <strong>{priceText(pendingPrice?null:known)}</strong></span>
      <Button type="button" className="workspace-primary" onClick={()=>setMobile(true)}>{t('Review cart','কার্ট দেখুন')} · {number.format(count)}</Button>
    </div>
    <Sheet open={mobile} onOpenChange={setMobile}><SheetContent side="bottom" className="pos-mobile-sheet">
      <SheetHeader className="sr-only"><SheetTitle>{t('Invoice cart','চালানের কার্ট')}</SheetTitle>
        <SheetDescription>{t('Select a billing client and review draft items.','বিলের অভিভাবক নির্বাচন ও খসড়ার পণ্য পর্যালোচনা করুন।')}</SheetDescription></SheetHeader>
      {cart('mobile')}
    </SheetContent></Sheet>
  </div>;
}

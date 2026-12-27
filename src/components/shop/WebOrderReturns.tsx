import {useState} from 'react';
import {useMutation,useQuery,useQueryClient,type QueryKey} from '@tanstack/react-query';
import type {AxiosInstance} from 'axios';
import {Button} from '@/components/ui/button';
import {getApiErrorMessage,type ApiSuccess} from '@/lib/api/client';
import {FormFields,Rows,type Field,type Row} from '@/workspace/ui';

type ReturnView = {
  orderStatus:string;
  canRequest:boolean;
  canReview:boolean;
  canDispose:boolean;
  canAuthorize:boolean;
  lines:Row[];
  requests:Row[];
};

const labels:Record<string,string>={
  physical_return:'পণ্য ফেরত / Physical return',paid_cancellation:'বাতিল অর্ডারের পেমেন্ট / Paid cancellation',
  received:'গ্রহণ করা হয়েছে / Received',declined:'প্রত্যাখ্যাত / Declined',pending:'অপেক্ষমাণ / Pending',
  refund:'অর্থ ফেরত / Refund',credit_adjustment:'ক্রেডিট সমন্বয় / Credit adjustment',
};
const describe=(value:unknown)=>labels[String(value)]??String(value??'—');
const reason:Field={name:'note',label:'কারণ / Note',required:true};
const select=(name:string,label:string,items:Record<string,string>):Field=>({name,label,required:true,
  options:Object.entries(items).map(([value,label])=>({value,label}))});

export default function WebOrderReturns({path,client,cacheKey}:{path:string;client:AxiosInstance;cacheKey:QueryKey}) {
  const cache=useQueryClient();
  const [requestKey,setRequestKey]=useState(()=>crypto.randomUUID());
  const [review,setReview]=useState<{row:Row;action:string}|null>(null);
  const query=useQuery({queryKey:cacheKey,queryFn:async({signal})=>(await client.get<ApiSuccess<ReturnView>>(path,{signal})).data.data});
  const mutation=useMutation({
    mutationFn:async({route,body}:{route:string;body:unknown})=>client.post(route,body),
    onSuccess:async()=>cache.invalidateQueries({queryKey:cacheKey}),
  });
  async function submit(route:string,body:unknown) {
    try { await mutation.mutateAsync({route,body});return true; } catch { return false; }
  }
  const data=query.data;
  const requestLines=(data?.lines??[]).filter(row=>Number(row.available_units)>0);
  const requestFields:Field[]=[
    select('lineId','পণ্য / Order item',Object.fromEntries(requestLines.map(row=>[String(row.id),
      [row.name,row.variant_label,row.available_units].filter(value=>value!=null&&value!=='').join(' · ')]))),
    {name:'units',label:'একক / Units',type:'number',initial:'1',required:true},{...reason,name:'reason'},
  ];
  function reviewFields(action:string):Field[] {
    if(action==='intake')return [select('outcome','গ্রহণ / Intake',review?.row.kind==='paid_cancellation'?
      {declined:labels.declined}:{received:labels.received,declined:labels.declined}),reason];
    if(action==='disposition')return [select('outcome','মজুত সিদ্ধান্ত / Disposition',{
      quarantine:'পৃথক রাখুন / Quarantine',supplier_return:'সরবরাহকারীকে ফেরত / Supplier return',discard:'বাতিল / Discard',
    }),reason];
    if(action==='authorize')return [select('outcome','সিদ্ধান্ত / Decision',{
      refund:labels.refund,credit_adjustment:labels.credit_adjustment,declined:labels.declined,
    }),{name:'amount',label:'পরিমাণ / Amount (BDT)',required:true},reason];
    return [{name:'proof',label:'সম্পন্ন ফেরত বা সমন্বয়ের প্রমাণ / Completed refund or credit evidence',required:true}];
  }
  return <section className="my-4 space-y-3 rounded-2xl border border-[#1a3d1a]/10 p-4" aria-label="পণ্য ফেরত / Order returns">
    <h3 className="font-semibold text-[#1a3d1a]">পণ্য ফেরত / Order returns</h3>
    {query.isError&&<p role="alert">{getApiErrorMessage(query.error,'ফেরতের তথ্য লোড করা যায়নি / Could not load returns')}</p>}
    {mutation.error&&<p role="alert">{getApiErrorMessage(mutation.error,'অনুরোধটি সম্পন্ন হয়নি / Request failed')}</p>}
    {data&&<Rows loading={query.isLoading} rows={data.requests.map(row=>({
      ...row,product:data.lines.find(line=>line.id===row.line_id)?.name,
      kindLabel:describe(row.kind),intakeLabel:describe(row.intake??'pending'),decisionLabel:describe(row.financial_decision),
    }))} columns={[
      {field:'product',label:'পণ্য / Item'},{field:'kindLabel',label:'ধরন / Type'},{field:'units',label:'একক / Units'},
      {field:'intakeLabel',label:'গ্রহণ / Intake'},{field:'decisionLabel',label:'সিদ্ধান্ত / Decision'},
      {field:'amount_minor',label:'পরিমাণ / Amount',type:'money'},{field:'posted_at',label:'নথিভুক্ত / Posted',type:'dateTime'},
    ]} action={data.canReview?row=><div className="flex flex-wrap justify-end gap-2">
      {!row.intake&&!row.financial_decision&&<Button size="sm" variant="outline" onClick={()=>setReview({row,action:'intake'})}>
        গ্রহণ / Intake</Button>}
      {data.canDispose&&row.intake==='received'&&!row.disposition&&<Button size="sm" variant="outline" onClick={()=>setReview({row,action:'disposition'})}>
        মজুত / Disposition</Button>}
      {data.canAuthorize&&row.intake!=='declined'&&(row.intake==='received'||row.kind==='paid_cancellation')&&!row.financial_decision&&
        <Button size="sm" variant="outline" onClick={()=>setReview({row,action:'authorize'})}>সিদ্ধান্ত / Authorize</Button>}
      {data.canAuthorize&&['refund','credit_adjustment'].includes(String(row.financial_decision))&&!row.posted_at&&
        <Button size="sm" variant="outline" onClick={()=>setReview({row,action:'post'})}>ফেরত নথিভুক্ত / Record settlement</Button>}
    </div>:undefined}/>}
    {data?.canRequest&&requestLines.length>0&&<details><summary className="cursor-pointer">ফেরতের আবেদন / Request a return</summary>
      <FormFields busy={mutation.isPending} fields={requestFields} submit="আবেদন পাঠান / Submit request" run={async (values,form)=>{
        const saved=await submit(path,{...values,key:requestKey,units:Number(values.units),
          kind:data.orderStatus==='Cancelled'?'paid_cancellation':'physical_return'});
        if(saved){form.reset();setRequestKey(crypto.randomUUID());}
      }}/>
    </details>}
    {review&&<div className="space-y-2">
      <FormFields key={String(review.row.id)+review.action} busy={mutation.isPending} fields={reviewFields(review.action)}
        submit="সংরক্ষণ / Save" run={async values=>{
          if(await submit(path+'/'+review.row.id,{action:review.action,...values}))setReview(null);
        }}/>
      <Button type="button" variant="ghost" onClick={()=>setReview(null)}>বন্ধ / Close</Button>
    </div>}
  </section>;
}

import {useRef,useState} from 'react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {useAdminAuth} from '@/contexts/AdminAuthContext';
import {DataFreshness,FormFields,Panel,Rows,useCommand,useText,useWorkspace,type Row} from './ui';

type EntryPage={items:Row[];hasMore:boolean;allowCorrections:boolean;allowPayouts:boolean};
type Policy={revision:number;ownerApproved:boolean;value:{allowCorrections:boolean;allowPayouts:boolean}};
const endpoint='/commission-settlements';
const settings='/settings/commission-settlement';

export function CommissionSettlementSettings(){
  const t=useText(),action=useCommand();
  const {admin}=useAdminAuth();
  const resource=useWorkspace<Policy>(settings);
  const config=resource.data;
  const choices=[{value:'off',label:t('Disabled','বন্ধ')},{value:'on',label:t('Enabled','চালু')}];
  return <Panel title={t('Commission settlement policy','কমিশন নিষ্পত্তির নীতি')}>
    {resource.isLoading&&<p role="status">{t('Loading policy…','নীতি লোড হচ্ছে…')}</p>}
    {resource.isError&&<p role="alert">{t('Could not load the policy.','নীতি লোড করা যায়নি।')}</p>}
    {config&&(!config.ownerApproved||admin?.role!=='superadmin')&&<p>{config.ownerApproved?
      t('Only Super Admin can change this policy.','শুধু প্রধান প্রশাসক এই নীতি পরিবর্তন করতে পারেন।'):
      t('Commission adjustments and payouts await owner approval.','কমিশন সমন্বয় ও পরিশোধ মালিকের অনুমোদনের অপেক্ষায় আছে।')}</p>}
    {config&&config.ownerApproved&&admin?.role==='superadmin'&&<FormFields key={config.revision} busy={action.busy}
      submit={t('Save commission policy','কমিশন নীতি সংরক্ষণ করুন')} fields={[
        {name:'corrections',label:t('Record reviewed corrections','পর্যালোচিত সমন্বয় নথিভুক্ত করুন'),
          initial:config.value.allowCorrections?'on':'off',options:choices,required:true},
        {name:'payouts',label:t('Record externally settled payouts','বাইরে পরিশোধিত কমিশন নথিভুক্ত করুন'),
          initial:config.value.allowPayouts?'on':'off',options:choices,required:true},
      ]} run={async values=>{
        await action.run('patch',settings,{revision:config.revision,
          value:{allowCorrections:values.corrections==='on',allowPayouts:values.payouts==='on'}});
      }}/>}
  </Panel>;
}

export default function CommissionSettlements(){
  const t=useText(),action=useCommand();
  const [search,setSearch]=useState('');
  const [term,setTerm]=useState('');
  const [page,setPage]=useState(1);
  const [historyPage,setHistoryPage]=useState(1);
  const [entry,setEntry]=useState('');
  const replay=useRef<{fingerprint:string;key:string}>();
  const ledger=useWorkspace<EntryPage>(endpoint+'/entries?'+new URLSearchParams({page:String(page),search:term}),true);
  const history=useWorkspace<{items:Row[];hasMore:boolean}>(endpoint+'/requests?'+new URLSearchParams({
    page:String(historyPage),...(entry?{entryId:entry}:{}),
  }),true);
  const data=ledger.data;
  const selected=data?.items.find(row=>row.id===entry);
  const kinds=[
    ...(data?.allowCorrections?[{value:'correction',label:t('Correction','সমন্বয়')}]:[]),
    ...(data?.allowPayouts?[{value:'payout',label:t('Payout already made','ইতিমধ্যে পরিশোধিত কমিশন')}]:[]),
  ];
  const previous=t('Previous','আগের পৃষ্ঠা'), next=t('Next','পরের পৃষ্ঠা');
  return <>
    <Panel title={t('Commission balances','কমিশনের বকেয়া')}>
      <p className="mb-3 text-sm">{t('Record corrections and payments already made using a unique evidence reference. Posting a payment here updates the ledger.',
        'স্বতন্ত্র প্রমাণের রেফারেন্স দিয়ে সমন্বয় ও ইতিমধ্যে পরিশোধিত কমিশন নথিভুক্ত করুন। এখানে নথিভুক্ত করলে হিসাব হালনাগাদ হবে।')}</p>
      <form className="my-3 flex flex-wrap gap-2" onSubmit={event=>{event.preventDefault();setPage(1);setTerm(search.trim());setEntry('');setHistoryPage(1);}}>
        <Input className="max-w-sm" aria-label={t('Search doctor or invoice','চিকিৎসক বা চালান খুঁজুন')} value={search}
          onChange={event=>setSearch(event.target.value)}/>
        <Button type="submit" variant="outline">{t('Search','খুঁজুন')}</Button>
      </form>
      <DataFreshness updatedAt={ledger.dataUpdatedAt} isError={ledger.isRefetchError}/>
      <Rows rows={data?.items??[]} loading={ledger.isLoading} error={ledger.isError} columns={[
        {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'invoice_number',label:t('Invoice','চালান')},
        {field:'service_code',label:t('Service','সেবা')},{field:'amount_minor',type:'money',label:t('Original','মূল কমিশন')},
        {field:'correction_minor',type:'money',label:t('Corrections','সমন্বয়')},
        {field:'paid_minor',type:'money',label:t('Paid','পরিশোধিত')},{field:'payable_minor',type:'money',label:t('Payable','বকেয়া')},
      ]} action={row=><Button size="sm" variant="outline" onClick={()=>{setEntry(String(row.id));setHistoryPage(1);replay.current=undefined;}}>
        {t('Open entry','কমিশনের রেকর্ড খুলুন')}</Button>}/>
      <div className="my-3 flex gap-2">
        <Button variant="outline" disabled={page===1} onClick={()=>{setPage(page-1);setEntry('');setHistoryPage(1);}}>{previous}</Button>
        <Button variant="outline" disabled={!data?.hasMore} onClick={()=>{setPage(page+1);setEntry('');setHistoryPage(1);}}>{next}</Button>
      </div>
      {selected&&<div className="rounded border p-3">
        <h3 className="mb-3 font-semibold">{selected.doctor} · {selected.invoice_number} · {selected.service_code}</h3>
        {kinds.length>0?<FormFields key={entry} busy={action.busy} submit={t('Send for independent review','স্বতন্ত্র পর্যালোচনায় পাঠান')} fields={[
          {name:'kind',label:t('Operation','কার্যক্রম'),options:kinds,required:true},
          {name:'amount',label:t('Amount in BDT (negative for a reduction)','টাকার পরিমাণ (কমানোর জন্য ঋণাত্মক সংখ্যা)'),required:true},
          {name:'evidenceReference',label:t('Unique evidence or settlement reference','স্বতন্ত্র প্রমাণ বা পরিশোধের রেফারেন্স'),required:true},
          {name:'rationale',label:t('Reason','কারণ'),required:true},
        ]} run={async (values,form)=>{
          const fingerprint=JSON.stringify([entry,values]);
          if(replay.current?.fingerprint!==fingerprint)replay.current={fingerprint,key:crypto.randomUUID()};
          if(await action.run('post',endpoint+'/requests',{entryId:entry,requestKey:replay.current.key,...values})){
            replay.current=undefined;form.reset();
          }
        }}/>:<p>{t('Commission settlement is disabled by policy.','নীতি অনুযায়ী কমিশন নিষ্পত্তি বন্ধ।')}</p>}
        <Button className="mt-2" variant="ghost" onClick={()=>{setEntry('');setHistoryPage(1);}}>{t('Show all requests','সব আবেদন দেখুন')}</Button>
      </div>}
    </Panel>
    <Panel title={t('Commission decisions','কমিশনের সিদ্ধান্ত')}>
      <Rows rows={history.data?.items??[]} loading={history.isLoading} error={history.isError} columns={[
        {field:'kind',type:'state',label:t('Operation','কার্যক্রম')},
        {field:'amount_minor',type:'money',label:t('Amount','পরিমাণ')},
        {field:'evidence_reference',label:t('Evidence reference','প্রমাণের রেফারেন্স')},
        {field:'rationale',label:t('Reason','কারণ')},{field:'status',type:'state',label:t('Decision','সিদ্ধান্ত')},
      ]} action={row=>row.can_review===true&&<div className="flex flex-wrap gap-2">
        {(['posted','declined'] as const).map(decision=><Button key={decision} size="sm" variant="outline"
          disabled={action.busy||(decision==='posted'&&!(row.kind==='correction'?data?.allowCorrections:data?.allowPayouts))}
          onClick={()=>{
            if(window.confirm(t('Confirm independent review of the amount and evidence.','পরিমাণ ও প্রমাণ স্বাধীনভাবে যাচাই করেছেন নিশ্চিত করুন।')))
              void action.run('post',endpoint+'/requests/'+row.id+'/decision',{decision,evidenceChecked:true});
          }}>{decision==='posted'?t('Post to ledger','হিসাবে নথিভুক্ত করুন'):t('Decline','প্রত্যাখ্যান করুন')}</Button>)}
      </div>}/>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" disabled={historyPage===1} onClick={()=>setHistoryPage(historyPage-1)}>{previous}</Button>
        <Button variant="outline" disabled={!history.data?.hasMore} onClick={()=>setHistoryPage(historyPage+1)}>{next}</Button>
      </div>
    </Panel>
  </>;
}

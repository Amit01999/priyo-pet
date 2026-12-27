import { useState } from 'react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { download, FormFields, Panel, Rows, useCommand, useText, useWorkspace, type Row } from './ui';

export function Alerts({petId,clinical=false}:{petId:string;clinical?:boolean}) {
  const t=useText();
  const action=useCommand();
  const data=useWorkspace<Row[]>('/pets/'+petId+'/alerts');
  const active=(data.data??[]).filter(row=>!row.resolved_at);
  const history=(data.data??[]).filter(row=>row.resolved_at);
  const categories={allergy:t('Medicine allergy','ওষুধে অ্যালার্জি'),behavior:t('Behavior warning','আচরণগত সতর্কতা'),other:t('Other alert','অন্যান্য সতর্কতা')};
  const showCategory=(row:Row)=>({...row,category:categories[row.category as keyof typeof categories]});
  return <div className="space-y-3 my-4">
    {data.isError&&<p role="alert">{t('Medical alerts could not be loaded.','চিকিৎসা সতর্কতা লোড করা যায়নি।')}</p>}
    {active.length ? <div className="rounded-lg border border-destructive/50 bg-destructive/5 p-3">
      <h3 className="font-semibold text-destructive">{t('Active medical alert','সক্রিয় চিকিৎসা সতর্কতা')}</h3>
      <Rows rows={active.map(showCategory)} columns={[{field:'category',label:t('Alert','সতর্কতা')},{field:'severity',label:t('Severity','গুরুত্ব')},
        ...(clinical?[{field:'body',label:t('Clinical information','চিকিৎসার তথ্য')}]:[])]} action={clinical?row=>
        <Button variant="outline" size="sm" disabled={action.busy} onClick={()=>{
          if(window.confirm(t('Resolve this alert?','সতর্কতাটি নিষ্পত্তি করবেন?')))void action.run('delete','/alerts/'+row.id);
        }}>{t('Resolve','নিষ্পত্তি')}</Button>:undefined}/>
    </div>:null}
    {clinical&&history.length>0&&<details><summary className="cursor-pointer">{t('Resolved alert history','নিষ্পন্ন সতর্কতার ইতিহাস')}</summary>
      <Rows rows={history.map(showCategory)} columns={[{field:'category',label:t('Alert','সতর্কতা')},
        {field:'body',label:t('Clinical information','চিকিৎসার তথ্য')},{field:'resolved_at',type:'date',label:t('Resolved','নিষ্পত্তি')}]}/></details>}
    {clinical&&<details><summary className="cursor-pointer mb-2">{t('Add a medical alert','চিকিৎসা সতর্কতা যোগ করুন')}</summary>
      <FormFields busy={action.busy} submit={t('Record alert','সতর্কতা সংরক্ষণ করুন')} fields={[
        {name:'category',label:t('Alert type','সতর্কতার ধরন'),required:true,
          options:Object.entries(categories).map(([value,label])=>({value,label}))},
        {name:'severity',label:t('Severity','গুরুত্ব'),required:true,options:[{value:'warning',label:t('Warning','সতর্কতা')},
          {value:'critical',label:t('Critical','গুরুতর')}]},
        {name:'body',label:t('Clinical information','চিকিৎসার তথ্য'),type:'memo',required:true},
      ]} run={async (v,form)=>{if(await action.run('post','/pets/'+petId+'/alerts',v))form.reset();}} />
    </details>}
  </div>;
}
export function ConsentForms({visit}:{visit:string}) {
  const t=useText();
  const action=useCommand();
  const list=useWorkspace<Row[]>('/visits/'+visit+'/consents');
  const [selected,setSelected]=useState('');
  const templates=useWorkspace<Row[]>('/consent-templates');
  const attachments=useWorkspace<Row[]>(selected?'/visits/'+visit+'/files':null);
  return <details className="mt-3"><summary className="cursor-pointer mb-3">{t('Procedure consent forms','প্রক্রিয়ার সম্মতি ফর্ম')}</summary>
    <Rows rows={list.data??[]} loading={list.isLoading} error={list.isError} columns={[{field:'procedure',label:t('Procedure','প্রক্রিয়া')},
      {field:'created_at',type:'date',label:t('Prepared','প্রস্তুত')},{field:'signed_on',label:t('Signed on','স্বাক্ষরের তারিখ')}]}
      action={row=><div className="flex justify-end gap-2">
        <Button size="sm" variant="outline" onClick={()=>download('/consents/'+row.id+'/pdf','consent.pdf')}>PDF</Button>
        {!row.signed_on&&<Button size="sm" variant="outline" onClick={()=>setSelected(String(row.id))}>{t('Verify signed copy','স্বাক্ষরিত কপি যাচাই')}</Button>}
      </div>}/>
    {selected&&<FormFields key={selected} busy={action.busy} submit={t('Attest to signed consent','স্বাক্ষরিত সম্মতি প্রত্যয়ন করুন')} fields={[
      {name:'fileId',label:t('Signed consent attachment','স্বাক্ষরিত সম্মতির সংযুক্তি'),required:true,
        options:(attachments.data??[]).filter(file=>file.kind==='consent').map(file=>({value:String(file.id),label:String(file.caption||file.uploaded_at)}))},
      {name:'signedOn',label:t('Date signed','স্বাক্ষরের তারিখ'),type:'date',required:true},
      {name:'verified',label:t('Signed copy personally verified','স্বাক্ষরিত কপি নিজে যাচাই করেছি'),required:true,
        options:[{value:'verified',label:t('I verified this copy','কপিটি যাচাই করেছি')}]},
    ]} run={async ({fileId,signedOn,verified})=>{
      if(await action.run('post','/consents/'+selected+'/attest',{fileId,signedOn,verified:verified==='verified'}))setSelected('');
    }}/>}
    <FormFields busy={action.busy} submit={t('Prepare consent PDF','সম্মতি PDF প্রস্তুত করুন')} fields={[
      {name:'templateId',label:t('Approved form','অনুমোদিত ফর্ম'),required:true,options:(templates.data??[]).map(row=>({value:String(row.id),label:row.code+' · '+row.locale}))},
      {name:'procedure',label:t('Procedure','প্রক্রিয়া'),required:true},
    ]} run={async (v,form)=>{if(await action.run('post','/visits/'+visit+'/consents',v))form.reset();}}/>
  </details>;
}
export function PreventiveSettings() {
  const t=useText();
  const {admin}=useAdminAuth();
  const allowTemplates=admin?.role==='admin'||admin?.role==='superadmin';
  const [filter,setFilter]=useState<'upcoming'|'overdue'>('upcoming');
  const list=useWorkspace<Row[]>('/preventive/due?state='+filter);
  const regimens=useWorkspace<Row[]>('/preventive/regimens');
  const action=useCommand();
  return <Panel title={t('Preventive care schedule','প্রতিরোধমূলক চিকিৎসাসূচি')}>
    <div className="my-2 flex gap-2"><Button variant={filter==='upcoming'?'default':'outline'} onClick={()=>setFilter('upcoming')}>{t('Next 7 days','আগামী ৭ দিন')}</Button>
      <Button variant={filter==='overdue'?'default':'outline'} onClick={()=>setFilter('overdue')}>{t('Overdue','সময় পেরিয়েছে')}</Button></div>
    <Rows rows={list.data??[]} loading={list.isLoading} error={list.isError} columns={[
      {field:'pet',label:t('Pet','পোষা প্রাণী')},{field:'category',label:t('Category','ধরন')},{field:'label',label:t('Name','নাম')},{field:'due_on',label:t('Date due','পরবর্তী তারিখ')},
    ]}/>
    <Rows rows={regimens.data??[]} columns={[{field:'name',label:t('Approved regimen','অনুমোদিত চিকিৎসাসূচি')},{field:'category',label:t('Category','বিভাগ')},
      {field:'interval_count',label:t('Interval','সময়ের ব্যবধান')},{field:'interval_unit',label:t('Unit','একক')}]}/>
    <FormFields busy={action.busy} submit={t('Save clinic-approved regimen','অনুমোদিত চিকিৎসাসূচি সংরক্ষণ করুন')} fields={[
      {name:'name',label:t('Approved regimen name','অনুমোদিত চিকিৎসাসূচির নাম'),required:true},
      {name:'category',label:t('Category','ধরন'),required:true,options:[{value:'vaccination',label:t('Vaccination','টিকাদান')},
        {value:'deworming',label:t('Deworming','কৃমিনাশক')},{value:'checkup',label:t('Checkup','স্বাস্থ্য পরীক্ষা')},
        {value:'follow_up',label:t('Follow-up','ফলো-আপ')}]},
      {name:'interval',label:t('Interval','সময়ের ব্যবধান'),type:'number',required:true},
      {name:'unit',label:t('Unit','একক'),required:true,options:[{value:'day',label:t('Days','দিন')},{value:'month',label:t('Months','মাস')}]},
    ]} run={async (v,form)=>{if(await action.run('post','/preventive/regimens',{...v,interval:Number(v.interval)}))form.reset();}}/>
    {allowTemplates&&<details className="mt-4"><summary className="cursor-pointer mb-3">{t('Record approved consent wording','অনুমোদিত সম্মতি ফর্ম সংরক্ষণ')}</summary>
      <FormFields busy={action.busy} submit={t('Save approved wording','অনুমোদিত লেখা সংরক্ষণ করুন')} fields={[
        {name:'code',label:t('Form code','ফর্মের কোড'),required:true},{name:'locale',label:t('Language','ভাষা'),required:true,
          options:[{value:'bn-BD',label:'বাংলা'},{value:'en-BD',label:'English'}]},
        {name:'body',label:t('Approved wording','অনুমোদিত লেখা'),type:'memo',required:true},
      ]} run={async (v,form)=>{if(await action.run('post','/consent-templates',{...v,approved:true}))form.reset();}}/>
    </details>}
  </Panel>;
}

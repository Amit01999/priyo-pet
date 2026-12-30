import { useDeferredValue, useState } from 'react';
import { toast } from 'sonner';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, FileText, LayoutDashboard, MessageSquare, Package, Settings, ShieldCheck, Users } from 'lucide-react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Registry from './Registry';
import Calendar from './Calendar';
import { Billing, Pharmacy } from './BusinessScreens';
import './workspace.css';
import { DataFreshness, Locale, RefreshSeconds, Panel, Rows, FormFields, moneyMinor, dhakaToday, download, useCommand, useLocale, useText, useWorkspace, type Row } from './ui';
import CommissionSettlements from './CommissionSettlements';
import Governance, { type WorkspacePreferences } from './Governance';
import { OperationalReports } from './Operational';
import { WorkspaceChrome } from './WorkspaceChrome';
import WorkspaceHome from './WorkspaceHome';
import { WorkspaceSections, useWorkspaceSection } from './WorkspaceSections';

function Staff() {
  const t=useText();
  const {admin}=useAdminAuth();
  const command=useCommand();
  const sections=[
    {key:'directory',label:t('Staff directory','কর্মীদের তালিকা')},
    {key:'create',label:t('Create staff account','কর্মী অ্যাকাউন্ট তৈরি করুন')},
    {key:'customer-links',label:t('Customer link review','অ্যাকাউন্ট সংযোগ পর্যালোচনা')},
  ];
  const section=useWorkspaceSection(sections);
  const [page,setPage]=useState(1);
  const [linkPage,setLinkPage]=useState(1);
  const [search,setSearch]=useState('');
  const [role,setRole]=useState('');
  const term=useDeferredValue(search);
  const accounts=useWorkspace<Row[]>(section.current==='directory'?'/staff?'+new URLSearchParams({page:String(page),search:term,...(role?{role}:{})}):null);
  const linkReviews=useWorkspace<Row[]>(section.current==='customer-links'?'/client-links?page='+linkPage:null);
  const [selected,setSelected]=useState<Row|null>(null);
  const roles=[{value:'doctor',label:t('Doctor','চিকিৎসক')},{value:'receptionist',label:t('Receptionist','রিসেপশনিস্ট')},
    {value:'manager',label:t('Manager','ম্যানেজার')},...(admin?.role==='superadmin'?[{value:'admin',label:t('Administrator','প্রশাসক')}]:[])];
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {section.current==='directory'&&<Panel title={t('Staff and access','কর্মী ও অনুমতি')}>
      <div className="mb-3 flex flex-wrap gap-3">
        <label>{t('Name or email','নাম বা ইমেইল')}<Input value={search} maxLength={160}
          onChange={e=>{setSearch(e.target.value);setPage(1);setSelected(null);}}/></label>
        <label className="grid gap-1">{t('Role','ভূমিকা')}
          <select className="rounded border px-3" value={role} onChange={e=>{setRole(e.target.value);setPage(1);setSelected(null);}}>
            <option value="">{t('All roles','সব ভূমিকা')}</option>
            <option value="superadmin">{t('Super administrator','প্রধান প্রশাসক')}</option>
            <option value="admin">{t('Administrator','প্রশাসক')}</option>
            {roles.filter(item=>item.value!=='admin').map(item=><option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <Rows rows={accounts.data??[]} loading={accounts.isLoading} error={accounts.isError} columns={[
        {field:'name',label:t('Name','নাম')},{field:'email',label:t('Email','ইমেইল')},
        {field:'role',label:t('Role','ভূমিকা')},{field:'active',type:'state',label:t('Status','অবস্থা')},
      ]} action={row=>row.id!==admin?.id&&row.role!=='superadmin'&&(admin?.role==='superadmin'||row.role!=='admin')&&
        <Button size="sm" variant="outline" onClick={()=>setSelected(row)}>{t('Manage','পরিচালনা')}</Button>} />
      <div className="my-3 flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={page===1} onClick={()=>{setPage(page-1);setSelected(null);}}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <span>{page}</span>
        <Button size="sm" variant="outline" disabled={(accounts.data?.length??0)<25} onClick={()=>{setPage(page+1);setSelected(null);}}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>
    </Panel>}
    {section.current==='directory'&&selected&&<Panel title={String(selected.name)}>
      <FormFields key={String(selected.id)} fields={[
        {name:'role',label:t('Role','ভূমিকা'),required:true,options:roles,initial:String(selected.role)},
        {name:'active',label:t('Account status','অ্যাকাউন্টের অবস্থা'),required:true,initial:String(selected.active),
           options:[{value:'true',label:t('Active','সক্রিয়')},{value:'false',label:t('Inactive','নিষ্ক্রিয়')}]},
      ]} busy={command.busy} submit={t('Save staff access','কর্মীর অনুমতি সংরক্ষণ করুন')}
       run={async v=>{if(await command.run('patch','/staff/'+selected.id,{role:v.role,active:v.active==='true'}))setSelected(null);}} />
      {selected.role==='doctor'&&<div className="mt-5"><FormFields busy={command.busy} submit={t('Save verified doctor registration','নিবন্ধন নম্বর সংরক্ষণ করুন')}
        fields={[{name:'registration',label:t('Registration number','নিবন্ধন নম্বর'),required:true},{name:'specialty',label:t('Specialty','বিশেষত্ব')}]}
        run={async v=>{await command.run('patch','/doctors/'+selected.id+'/profile',{...v,specialty:v.specialty||undefined});}} /></div>}
    </Panel>}
    {section.current==='create'&&<Panel title={t('Create staff account','কর্মী অ্যাকাউন্ট তৈরি করুন')}>
      <FormFields fields={[
        {name:'name',label:t('Name','নাম'),required:true},{name:'email',label:t('Email','ইমেইল'),required:true,type:'email'},
        {name:'role',label:t('Role','ভূমিকা'),required:true,options:roles},{name:'password',label:t('Initial password','প্রাথমিক পাসওয়ার্ড'),required:true,type:'password'},
      ]} busy={command.busy} submit={t('Create account','অ্যাকাউন্ট তৈরি করুন')}
       run={async (v,form)=>{if(await command.run('post','/staff',v)){
         form.reset();setSearch(v.email);setRole('');setPage(1);section.select('directory');
       }}} />
    </Panel>}
    {section.current==='customer-links'&&<Panel title={t('Customer link review','অ্যাকাউন্ট সংযোগ পর্যালোচনা')}>
      <Rows rows={linkReviews.data??[]} loading={linkReviews.isLoading} error={linkReviews.isError} columns={[
        {field:'client',label:t('Client','অভিভাবক')},{field:'customer_reference',label:t('Customer reference','গ্রাহকের রেফারেন্স')},
        {field:'status',label:t('Status','অবস্থা')},
      ]} action={row=>row.status==='pending'&&<div className="flex justify-end gap-2">{['accepted','declined'].map(decision=>
        <Button key={decision} size="sm" variant="outline" disabled={command.busy} onClick={()=>{
          if(window.confirm(t('Confirm that you reviewed the supporting evidence','সহায়ক প্রমাণ যাচাই করেছেন নিশ্চিত করুন')))
            void command.run('post','/client-links/'+row.id+'/decision',{decision,proofReviewed:true});
        }}>{decision==='accepted'?t('Accept','গ্রহণ'):t('Decline','প্রত্যাখ্যান')}</Button>)}</div>}/>
      <div className="my-3 flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={linkPage===1} onClick={()=>setLinkPage(linkPage-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <span>{linkPage}</span>
        <Button size="sm" variant="outline" disabled={(linkReviews.data?.length??0)<25} onClick={()=>setLinkPage(linkPage+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>
    </Panel>}
  </>;
}
function Audit() {
  const t=useText();
  const sections=[{key:'activity',label:t('Audit events','অডিট কার্যক্রম')},{key:'backups',label:t('Backup records','ব্যাকআপ রেকর্ড')}];
  const section=useWorkspaceSection(sections);
  const [page,setPage]=useState(1);
  const [action,setAction]=useState('');
  const [source,setSource]=useState('');
  const [date,setDate]=useState('');
  const [eventId,setEventId]=useState('');
  const term=useDeferredValue(action.trim());
  const allowed=useWorkspace<{auditDetails:boolean}>('/capabilities');
  const events=useWorkspace<Row[]>(section.current==='activity'?'/audit?'+new URLSearchParams({page:String(page),
    ...(term?{action:term}:{}),...(source?{source}:{}),...(date?{date}:{})}):null);
  const detail=useWorkspace<{action:string;before_state:unknown;after_state:unknown}>(
    section.current==='activity'&&allowed.data?.auditDetails&&eventId?'/audit/'+eventId:null);
  const backups=useWorkspace<Row[]>(section.current==='backups'?'/backups':null);
  return <><WorkspaceSections sections={sections} {...section}/>
  {section.current==='activity'&&<Panel title={t('Audit activity','অডিট কার্যক্রম')}>
    <div className="mb-4 flex flex-wrap gap-3">
      <label>{t('Find action','কার্যক্রম খুঁজুন')}<Input value={action} maxLength={100} onChange={e=>{
        setAction(e.target.value.replace(/[^\w.-]/g,''));setPage(1);setEventId('');
      }}/></label>
      <label className="grid gap-1">{t('Source','উৎস')}
        <select className="h-10 rounded border px-3" value={source} onChange={e=>{setSource(e.target.value);setPage(1);setEventId('');}}>
          <option value="">{t('All sources','সব উৎস')}</option>
          <option value="recorded">{t('Recorded activity','নথিভুক্ত কার্যক্রম')}</option>
          <option value="staff">{t('Staff','কর্মী')}</option><option value="customer">{t('Customer','গ্রাহক')}</option>
          <option value="public">{t('Public','সর্বসাধারণ')}</option><option value="automation">{t('Automation','স্বয়ংক্রিয়')}</option>
        </select>
      </label>
      <label>{t('Dhaka date','ঢাকার তারিখ')}<Input type="date" value={date} onChange={e=>{setDate(e.target.value);setPage(1);setEventId('');}}/></label>
    </div>
    <Rows rows={events.data??[]} loading={events.isLoading} error={events.isError} columns={[
      {field:'occurred_at',type:'dateTime',label:t('Time','সময়')},{field:'action',label:t('Action','কার্যক্রম')},
      {field:'resource_kind',label:t('Record type','রেকর্ডের ধরন')},{field:'source',label:t('Source','উৎস')},
      {field:'actor',label:t('Actor reference','কার্যক্রমকারীর রেফারেন্স')},
    ]} action={allowed.data?.auditDetails?row=><Button variant="outline" size="sm" onClick={()=>setEventId(String(row.id))}>{t('Review','পর্যালোচনা')}</Button>:undefined}/>
    <div className="mt-4 flex justify-between"><Button disabled={page<=1} variant="outline" onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
      <Button disabled={(events.data?.length??0)<25} variant="outline" onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button></div>
    {eventId&&<div className="mt-4 rounded-lg border p-4">
      {detail.isLoading&&<p role="status">{t('Loading audit detail…','অডিট বিবরণ লোড হচ্ছে…')}</p>}
      {detail.isError&&<p role="alert">{t('Audit detail is unavailable.','অডিট বিবরণ পাওয়া যায়নি।')}</p>}
      {detail.data&&<div className="mb-3 grid gap-3 sm:grid-cols-2">
        <div><h3>{t('Before','আগে')}</h3><pre className="overflow-auto text-sm">{JSON.stringify(detail.data.before_state,null,2)}</pre></div>
        <div><h3>{t('After','পরে')}</h3><pre className="overflow-auto text-sm">{JSON.stringify(detail.data.after_state,null,2)}</pre></div>
      </div>}
      <Button variant="outline" size="sm" onClick={()=>setEventId('')}>{t('Close','বন্ধ করুন')}</Button>
    </div>}
  </Panel>}
  {section.current==='backups'&&<Panel title={t('Local backup records','স্থানীয় ব্যাকআপ রেকর্ড')}>
    <Rows rows={backups.data??[]} loading={backups.isLoading} error={backups.isError} columns={[
      {field:'artifact_key',label:t('Archive','আর্কাইভ')},{field:'created_at',type:'date',label:t('Created','তৈরি')},
      {field:'retain_until',type:'date',label:t('Retain until','সংরক্ষণের সময়')},
      {field:'verified_at',type:'date',label:t('Archive check','আর্কাইভ পরীক্ষা')},
      {field:'restored_at',type:'date',label:t('Isolated restore','বিচ্ছিন্ন পুনরুদ্ধার')},
      {field:'separate_copy_at',type:'date',label:t('Separate copy verified','পৃথক অনুলিপি যাচাই')},
      {field:'local_pruned_at',type:'date',label:t('Local archive retired','স্থানীয় আর্কাইভ সরানো হয়েছে')},
    ]}/>
  </Panel>}</>;
}
function Comms() {
  const t=useText();
  const {admin}=useAdminAuth();
  const manages=admin?.role!=='receptionist';
  const sections=[
    {key:'queue',label:t('Delivery queue','বার্তা পাঠানোর তালিকা')},
    {key:'inbox',label:t('WhatsApp inbox','WhatsApp ইনবক্স')},
    ...(manages?[
      {key:'templates',label:t('Templates','টেমপ্লেট')},
      {key:'reminders',label:t('Reminders and notices','স্মরণিকা ও বিজ্ঞপ্তি')},
    ]:[]),
  ];
  const section=useWorkspaceSection(sections);
  const [page,setPage]=useState(1);
  const [job,setJob]=useState('');
  const [query]=useSearchParams();
  const [reviewOnly,setReviewOnly]=useState(query.get('review')==='1');
  const [inboxPage,setInboxPage]=useState(1);
  const [reply,setReply]=useState('');
  const jobs=useWorkspace<Row[]>(section.current==='queue'?'/comms?'+new URLSearchParams({page:String(page),filter:reviewOnly?'review':'all'}):null,true);
  const attempts=useWorkspace<Row[]>(section.current==='queue'&&job?'/comms/'+job+'/attempts':null,true);
  const templates=useWorkspace<Row[]>(['templates','reminders'].includes(section.current??'')?'/comms/templates':null);
  const inbox=useWorkspace<{enabled:boolean;messages:Row[];templates:Row[]}>(section.current==='inbox'?'/comms/inbox?page='+inboxPage:null,true);
  const doctors=useWorkspace<Row[]>(section.current==='reminders'?'/doctors':null);
  const approvedCodes=[...new Set((templates.data??[]).filter(row=>row.approved_at&&!row.retired_at).map(row=>String(row.code)))];
  const channels=['email','sms','whatsapp'].map(value=>({value,label:value}));
  const command=useCommand();
  return <><WorkspaceSections sections={sections} {...section}/>
  {section.current==='queue'&&<Panel title={t('Communication queue','যোগাযোগের তালিকা')}>
    <p className="mb-3 text-sm text-muted-foreground">{t('Queued messages require an approved delivery worker.','তালিকাভুক্ত বার্তার জন্য অনুমোদিত পাঠানোর ব্যবস্থা প্রয়োজন।')}</p>
    <label className="mb-3 block"><input type="checkbox" checked={reviewOnly} onChange={event=>{
      setReviewOnly(event.target.checked);setPage(1);setJob('');
    }}/> {t('Show failures and uncertain delivery','ব্যর্থ ও অনিশ্চিত বার্তা দেখুন')}</label>
    <Rows rows={jobs.data??[]} loading={jobs.isLoading} error={jobs.isError} columns={[
      {field:'channel',label:t('Channel','মাধ্যম')},{field:'purpose',label:t('Purpose','উদ্দেশ্য')},
      {field:'status',type:'state',label:t('Status','অবস্থা')},{field:'due_at',type:'dateTime',label:t('Scheduled','নির্ধারিত')},
      {field:'attempt_count',label:t('Attempts','প্রচেষ্টা')},
    ]} action={row=><Button size="sm" variant="outline" onClick={()=>setJob(String(row.id))}>{t('History','ইতিহাস')}</Button>}/>
    <div className="my-3 flex items-center gap-3">
      <Button size="sm" variant="outline" disabled={page===1} onClick={()=>{setPage(page-1);setJob('');}}>{t('Previous','পূর্ববর্তী')}</Button>
      <span>{page}</span>
      <Button size="sm" variant="outline" disabled={(jobs.data?.length??0)<25} onClick={()=>{setPage(page+1);setJob('');}}>{t('Next','পরবর্তী')}</Button>
    </div>
    {job&&<Rows rows={attempts.data??[]} loading={attempts.isLoading} error={attempts.isError} columns={[
      {field:'outcome',type:'state',label:t('Attempt result','প্রচেষ্টার ফল')},{field:'issued_at',type:'dateTime',label:t('Recorded','সংরক্ষিত')},
    ]}/>}
    {manages&&<Button disabled={command.busy} variant="outline" onClick={()=>command.run('post','/comms/reconcile')}>
      {t('Review interrupted jobs','অসম্পূর্ণ কাজ পর্যালোচনা করুন')}</Button>}
  </Panel>}
  {section.current==='inbox'&&<Panel title={t('WhatsApp inbox','WhatsApp ইনবক্স')}>
    {inbox.isLoading&&<p role="status">{t('Loading inbox…','ইনবক্স লোড হচ্ছে…')}</p>}
    {inbox.isError&&<p role="alert">{t('Could not load the WhatsApp inbox','WhatsApp ইনবক্স লোড করা যায়নি')}</p>}
    {inbox.data&&!inbox.data.enabled&&<p>{t('Inbound WhatsApp is awaiting approval and provider setup.',
      'ইনবাউন্ড WhatsApp অনুমোদন ও প্রদানকারীর কনফিগারেশনের অপেক্ষায়।')}</p>}
    {inbox.data?.enabled&&<>
      <Rows rows={inbox.data.messages} columns={[
        {field:'client',label:t('Client','অভিভাবক')},{field:'body',label:t('Message','বার্তা')},
        {field:'received_at',type:'dateTime',label:t('Received','গৃহীত')},{field:'reply_status',type:'state',label:t('Reply status','উত্তরের অবস্থা')},
      ]} action={row=>!row.reply_status&&<Button size="sm" variant="outline" onClick={()=>setReply(String(row.id))}>
        {t('Reply using approved template','অনুমোদিত টেমপ্লেটে উত্তর দিন')}</Button>}/>
      <div className="my-3 flex items-center gap-3">
        <Button size="sm" variant="outline" disabled={inboxPage===1} onClick={()=>{setInboxPage(inboxPage-1);setReply('');}}>{t('Previous','পূর্ববর্তী')}</Button>
        <span>{inboxPage}</span>
        <Button size="sm" variant="outline" disabled={inbox.data.messages.length<25} onClick={()=>{setInboxPage(inboxPage+1);setReply('');}}>{t('Next','পরবর্তী')}</Button>
      </div>
      {reply&&<FormFields key={reply} busy={command.busy} submit={t('Queue reply','উত্তর তালিকাভুক্ত করুন')} fields={[
        {name:'template',label:t('Approved template','অনুমোদিত টেমপ্লেট'),required:true,
          options:inbox.data.templates.map(row=>({value:String(row.code),label:String(row.code)}))},
      ]} run={async values=>{if(await command.run('post','/comms/inbox/'+reply+'/reply',values))setReply('');}}/>}
    </>}
  </Panel>}
  {section.current==='templates'&&<Panel title={t('Message templates','বার্তার টেমপ্লেট')}>
      <Rows rows={templates.data??[]} loading={templates.isLoading} error={templates.isError}
        columns={[{field:'code',label:t('Template','টেমপ্লেট')},{field:'channel',label:t('Channel','মাধ্যম')},
        {field:'locale',label:t('Language','ভাষা')},{field:'version',label:t('Version','সংস্করণ')},{field:'approved_at',type:'date',label:t('Approved','অনুমোদিত')}]}/>
      <details className="mt-4"><summary className="cursor-pointer mb-2">{t('Create message template','বার্তার টেমপ্লেট তৈরি করুন')}</summary>
        <FormFields busy={command.busy} submit={t('Save template version','টেমপ্লেট সংরক্ষণ করুন')} fields={[
          {name:'code',label:t('Code','কোড'),required:true},{name:'channel',label:t('Channel','মাধ্যম'),required:true,
            options:['email','sms','whatsapp'].map(value=>({value,label:value}))},
          {name:'locale',label:t('Language','ভাষা'),required:true,options:[{value:'bn-BD',label:'বাংলা'},{value:'en-BD',label:'English'}]},
          {name:'body',label:t('Message','বার্তা'),type:'memo',required:true},
          {name:'providerTemplate',label:t('Provider template ID','প্রদানকারীর টেমপ্লেট আইডি')},
          {name:'approve',label:t('Review','পর্যালোচনা'),initial:'false',options:[{value:'false',label:t('Draft','খসড়া')},{value:'true',label:t('Record approval','অনুমোদন সংরক্ষণ')} ]},
        ]} run={async v=>{await command.run('post','/comms/templates',{...v,providerTemplate:v.providerTemplate||undefined,approve:v.approve==='true'});}} />
      </details>
  </Panel>}
  {section.current==='reminders'&&<Panel title={t('Reminders and emergency notices','স্মরণিকা ও জরুরি বিজ্ঞপ্তি')}>
      {templates.isError&&<p role="alert">{t('Could not load approved templates.','অনুমোদিত টেমপ্লেট লোড করা যায়নি।')}</p>}
      {templates.isSuccess&&approvedCodes.length===0&&<p>{t('Approve a template before queuing reminders.',
        'স্মরণিকা তালিকাভুক্ত করার আগে টেমপ্লেট অনুমোদন করুন।')}</p>}
      <FormFields busy={command.busy||!approvedCodes.length} submit={t('Queue due reminders','স্মরণিকা তালিকাভুক্ত করুন')} fields={[
        {name:'channel',label:t('Channel','মাধ্যম'),required:true,options:channels},
        {name:'template',label:t('Approved template code','অনুমোদিত টেমপ্লেট কোড'),required:true,options:approvedCodes.map(value=>({value,label:value}))},
      ]} run={async v=>{await command.run('post','/comms/reminders',v);}} />
      <details className="mt-4"><summary className="cursor-pointer mb-2">{t('Queue a doctor absence notice','চিকিৎসকের অনুপস্থিতির বার্তা তালিকাভুক্ত করুন')}</summary>
        <FormFields busy={command.busy||!approvedCodes.length} submit={t('Queue emergency notice','জরুরি বার্তা তালিকাভুক্ত করুন')} fields={[
          {name:'doctorId',label:t('Doctor','চিকিৎসক'),required:true,options:(doctors.data??[]).map(row=>({value:String(row.id),label:String(row.name)}))},
          {name:'date',label:t('Appointment date in Dhaka','ঢাকার অ্যাপয়েন্টমেন্টের তারিখ'),type:'date',required:true,initial:dhakaToday()},
          {name:'channel',label:t('Channel','মাধ্যম'),required:true,options:channels},
          {name:'template',label:t('Approved template code','অনুমোদিত টেমপ্লেট কোড'),required:true,options:approvedCodes.map(value=>({value,label:value}))},
        ]} run={async (values,form)=>{
          if(!window.confirm(t('Queue this notice for eligible scheduled clients?','যোগ্য নির্ধারিত অভিভাবকদের জন্য বার্তা তালিকাভুক্ত করবেন?')))return;
          const result=await command.run<{queued:number}>('post','/comms/emergency',{...values,confirmed:true});
          if(result){toast.success(t('Notices queued','বার্তা তালিকাভুক্ত হয়েছে')+' · '+result.queued);form.reset();}
        }}/>
      </details>
  </Panel>}</>;
}
function Reports() {
  const t=useText();
  const locale=useLocale();
  const sections=[
    {key:'operations',label:t('Operations','কার্যক্রম')},
    {key:'products',label:t('Product sales','পণ্য বিক্রয়')},
    {key:'commissions',label:t('Doctor commissions','চিকিৎসকের কমিশন')},
    {key:'commission-settlements',label:t('Commission settlements','কমিশন নিষ্পত্তি')},
  ];
  const section=useWorkspaceSection(sections);
  const [from,setFrom]=useState(()=>dhakaToday().slice(0,8)+'01');
  const [to,setTo]=useState(dhakaToday);
  const [doctorId,setDoctorId]=useState('');
  const [serviceCode,setServiceCode]=useState('');
  const [breakdown,setBreakdown]=useState('doctor');
  const [productSearch,setProductSearch]=useState('');
  const [channel,setChannel]=useState('');
  const [productBreakdown,setProductBreakdown]=useState<'sku'|'product'>('sku');
  const productTerm=useDeferredValue(productSearch);
  const valid=Boolean(from&&to&&from<=to&&Date.parse(to)-Date.parse(from)<=366*86_400_000);
  const productsQuery='?'+new URLSearchParams({from,to,locale,breakdown:productBreakdown,
    ...(productTerm?{search:productTerm}:{}),...(channel?{channel}:{})});
  const commissionQuery='?'+new URLSearchParams({from,to,locale,breakdown,...(doctorId?{doctorId}:{}),...(serviceCode?{serviceCode}:{})});
  const data=useWorkspace<Row[]>(valid&&section.current==='products'?'/reports/products'+productsQuery:null,true);
  const commission=useWorkspace<Row[]>(valid&&section.current==='commissions'?'/reports/commissions'+commissionQuery:null,true);
  const doctors=useWorkspace<Row[]>(section.current==='commissions'?'/doctors':null);
  const services=useWorkspace<Row[]>(section.current==='commissions'?'/services':null);
  const rates=useWorkspace<Row[]>(section.current==='commissions'?'/commission-rates':null);
  const command=useCommand();
  const dateFilter=<>
    <label>{t('From','শুরু')}<Input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
    <label>{t('To','শেষ')}<Input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
  </>;
  return <><WorkspaceSections sections={sections} {...section}/>
  {section.current==='operations'&&<OperationalReports/>}
  {section.current==='products'&&<Panel title={t('Product sales and margins','পণ্য বিক্রয় ও লাভ')}>
    <p className="mb-3 text-sm text-muted-foreground">{t('POS rows use issued invoices. Online rows use verified payments. Pharmacy refunds are shown by allocation date. Margin requires complete lot costs.',
      'বিক্রয়কেন্দ্রের হিসাবে ইস্যু করা চালান এবং অনলাইন হিসাবে যাচাইকৃত পরিশোধ ধরা হয়। ফার্মেসির ফেরত বরাদ্দের তারিখ অনুযায়ী দেখানো হয়েছে। লাভের জন্য সব ব্যাচের ক্রয়মূল্য প্রয়োজন।')}</p>
    <div className="mb-4 flex flex-wrap gap-4">
      {dateFilter}
      <label>{productBreakdown==='product'?t('Product name or ID','পণ্যের নাম বা আইডি'):t('Product name or SKU','পণ্যের নাম বা SKU')}<Input value={productSearch} maxLength={160}
        onChange={e=>setProductSearch(e.target.value)}/></label>
      <label className="grid gap-1">{t('Group rows by','যেভাবে সারি সাজাবেন')}
        <select className="rounded border px-3" value={productBreakdown}
          onChange={e=>setProductBreakdown(e.target.value==='product'?'product':'sku')}>
          <option value="sku">{t('SKU and channel','SKU ও বিক্রয় মাধ্যম')}</option>
          <option value="product">{t('Product and channel','পণ্য ও বিক্রয় মাধ্যম')}</option>
        </select>
      </label>
      <label className="grid gap-1">{t('Sales channel','বিক্রয় মাধ্যম')}
        <select className="rounded border px-3" value={channel} onChange={e=>setChannel(e.target.value)}>
          <option value="">{t('All channels','সব মাধ্যম')}</option>
          <option value="pharmacy">{t('Pharmacy','ফার্মেসি')}</option>
          <option value="pos-shop">{t('Shop at point of sale','বিক্রয় কেন্দ্রে দোকান')}</option>
          <option value="web-verified">{t('Verified online sales','যাচাইকৃত অনলাইন বিক্রয়')}</option>
        </select>
      </label>
      <div className="flex items-end gap-2"><Button variant="outline" disabled={!valid||productTerm!==productSearch}
        onClick={()=>download('/reports/products'+productsQuery+'&format=csv','product-sales.csv')}>CSV</Button>
        <Button variant="outline" disabled={!valid||productTerm!==productSearch}
        onClick={()=>download('/reports/products'+productsQuery+'&format=pdf','product-sales.pdf')}>PDF</Button></div>
    </div>
    {data.data&&<dl className="workspace-profile-summary mb-3">
      <div><dt>{t('Product / channel rows','পণ্য ও মাধ্যমের সারি')}</dt><dd>{data.data.length.toLocaleString(locale)}</dd></div>
      <div><dt>{t('Units in these rows','এই সারিগুলোর মোট একক')}</dt><dd>{data.data.reduce((sum,row)=>sum+Number(row.units??0),0).toLocaleString(locale)}</dd></div>
      <div><dt>{t('Rows with unavailable margin','লাভের হিসাব অনুপলব্ধ এমন সারি')}</dt>
        <dd>{data.data.filter(row=>row.gross_margin_minor==null).length.toLocaleString(locale)}</dd></div>
    </dl>}
    <Rows rows={(data.data??[]).map(row=>({...row,channel:({
      pharmacy:t('Pharmacy','ফার্মেসি'),'pos-shop':t('Shop at POS','বিক্রয় কেন্দ্রে দোকান'),
      'web-verified':t('Verified online','যাচাইকৃত অনলাইন'),
    })[String(row.channel)]??row.channel}))} loading={data.isLoading} error={data.isError} sticky="label" columns={[
      {field:'label',label:t('Product','পণ্য')},
      {field:'sku',label:productBreakdown==='product'?t('Product ID or medicine code','পণ্যের আইডি বা ওষুধের কোড'):'SKU'},
      {field:'channel',label:t('Channel','মাধ্যম')},
      {field:'units',type:'number',label:t('Units','একক')},
      {field:'sales_minor',type:'money',label:t('After discounts','ছাড়ের পর')},
      {field:'gross_margin_minor',type:'money',label:t('Gross margin','স্থূল লাভ')},
    ]} secondary={[
      {field:'gross_minor',type:'money',label:t('Gross','মোট বিক্রয়')},{field:'discount_minor',type:'money',label:t('Discount','ছাড়')},
      {field:'cogs_minor',type:'money',label:t('Cost','ক্রয়মূল্য')},{field:'return_intake',type:'number',label:t('Received returns','গৃহীত ফেরত')},
      {field:'settled_refunds_minor',type:'money',label:t('Allocated pharmacy refunds','বরাদ্দ ফার্মেসি ফেরত')},
      {field:'credit_minor',type:'money',label:t('Posted credit adjustments','নথিভুক্ত ক্রেডিট সমন্বয়')},
      {field:'after_allocations_minor',type:'money',label:t('After recorded adjustments','নথিভুক্ত সমন্বয়ের পর')},
    ]} />
  </Panel>}
  {section.current==='commissions'&&<Panel title={t('Doctor commissions','চিকিৎসকের কমিশন')}>
    <div className="mb-4 flex flex-wrap gap-3">
      {dateFilter}
      <label className="grid gap-1">{t('Doctor','চিকিৎসক')}
        <select className="rounded border px-3" value={doctorId} onChange={e=>setDoctorId(e.target.value)}>
          <option value="">{t('All doctors','সব চিকিৎসক')}</option>
          {(doctors.data??[]).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{t('Service','সেবা')}
        <select className="rounded border px-3" value={serviceCode} onChange={e=>setServiceCode(e.target.value)}>
          <option value="">{t('All services','সব সেবা')}</option>
          {(services.data??[]).map(row=><option key={row.id} value={String(row.code)}>{row.label}</option>)}
        </select>
      </label>
      <label className="grid gap-1">{t('Breakdown','বিস্তারিত দেখুন')}<select className="rounded border px-3" value={breakdown} onChange={e=>setBreakdown(e.target.value)}>
        <option value="doctor">{t('By doctor','চিকিৎসক অনুসারে')}</option>
        <option value="rate">{t('By doctor, service and applied rate','চিকিৎসক, সেবা ও প্রয়োগ করা হার অনুসারে')}</option>
        <option value="invoice">{t('By invoice and applied rate','চালান ও প্রয়োগ করা হার অনুসারে')}</option>
      </select></label>
    </div>
    <DataFreshness updatedAt={commission.dataUpdatedAt} isError={commission.isRefetchError}/>
    <p className="my-2 text-sm">{t('Original accruals are grouped by the selected dates. Corrections and payouts include approved postings through the end date.',
      'মূল কমিশন নির্বাচিত তারিখ অনুযায়ী দেখানো হয়েছে। শেষ তারিখ পর্যন্ত অনুমোদিত সমন্বয় ও পরিশোধ অন্তর্ভুক্ত আছে।')}</p>
    <Rows rows={commission.data??[]} loading={commission.isLoading} error={commission.isError} columns={[
      {field:'doctor',label:t('Doctor','চিকিৎসক')},
      breakdown==='invoice'?{field:'invoice_number',label:t('Invoice number','চালান নম্বর')}:{field:'visits',label:t('Visits','পরামর্শ')},
      {field:'basis',type:'money',label:t('Basis','হিসাবের ভিত্তি')},{field:'commission',type:'money',label:t('Original commission','মূল কমিশন')},
      {field:'adjustment',type:'money',label:t('Corrections','সমন্বয়')},{field:'paid',type:'money',label:t('Paid','পরিশোধিত')},
      {field:'payable',type:'money',label:t('Payable','বকেয়া')},
    ]} secondary={breakdown!=='doctor'?[...(breakdown==='invoice'?[{field:'issued_on',type:'date' as const,label:t('Invoice date','চালানের তারিখ')}]:[]),
      {field:'service',label:t('Service','সেবা')},{field:'rate_bps',label:t('Recorded rate (basis points)','নথিভুক্ত হার (বেসিস পয়েন্ট)')},
      {field:'rate_date',type:'date',label:t('Rate effective date','হার কার্যকর হওয়ার তারিখ')}]:undefined}/>
    <div className="my-3 flex gap-2"><Button variant="outline" disabled={!valid}
      onClick={()=>download('/reports/commissions'+commissionQuery+'&format=csv','commissions.csv')}>CSV</Button>
      <Button variant="outline" disabled={!valid}
        onClick={()=>download('/reports/commissions'+commissionQuery+'&format=pdf','commissions.pdf')}>PDF</Button></div>
    <Rows rows={rates.data??[]} columns={[{field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'service_code',label:t('Service','সেবা')},
      {field:'basis_points',label:t('Basis points','বেসিস পয়েন্ট')},{field:'effective_on',label:t('Effective date','কার্যকর তারিখ')}]}/>
    <FormFields busy={command.busy} submit={t('Record rate','হার সংরক্ষণ করুন')} fields={[
      {name:'doctorId',label:t('Doctor','চিকিৎসক'),required:true,options:(doctors.data??[]).map(row=>({value:String(row.id),label:String(row.name)}))},
      {name:'serviceCode',label:t('Service','সেবা'),required:true,options:(services.data??[]).map(row=>({value:String(row.code),label:String(row.label)}))},
      {name:'basisPoints',label:t('Basis points','বেসিস পয়েন্ট'),required:true,type:'number'},
      {name:'effectiveOn',label:t('Effective date','কার্যকর তারিখ'),required:true,type:'date'},
    ]} run={async v=>{await command.run('post','/commission-rates',{...v,basisPoints:Number(v.basisPoints)});}}/>
  </Panel>}
  {section.current==='commission-settlements'&&<CommissionSettlements/>}</>;
}
function Workspace({preferences,changeLanguage,languageBusy}:{preferences:WorkspacePreferences;changeLanguage:(value:'en-BD'|'bn-BD')=>void;languageBusy:boolean}) {
  const {admin,logout}=useAdminAuth();
  const t=useText();
  const [url]=useSearchParams();
  const staffAdmin=admin?.role==='admin'||admin?.role==='superadmin';
  const manager=admin?.role==='manager'||staffAdmin;
  const frontDesk=admin?.role==='receptionist';
  const doctor=admin?.role==='doctor';
  const allowed=(area:string)=>!preferences.deniedAreas.includes(area);
  const homeTitle=doctor?t('Doctor dashboard','চিকিৎসকের ড্যাশবোর্ড'):frontDesk?t('Reception dashboard','অভ্যর্থনা ড্যাশবোর্ড'):
    admin?.role==='manager'?t('Business performance','ব্যবসার কার্যক্রম'):
    admin?.role==='superadmin'?t('Platform administration','প্ল্যাটফর্ম প্রশাসন'):t('Clinic administration','ক্লিনিক প্রশাসন');
  const screens=[
    {key:'overview',title:homeTitle,Icon:LayoutDashboard,enabled:allowed('reports'),body:WorkspaceHome},
    {key:'clients',title:t('Clients and pets','অভিভাবক ও পোষা প্রাণী'),Icon:Users,enabled:allowed('registry')&&(frontDesk||admin?.role==='manager'),body:Registry},
    {key:'calendar',title:t('Calendar and care','ক্যালেন্ডার ও চিকিৎসা'),Icon:CalendarDays,enabled:allowed('clinical'),body:Calendar},
    {key:'pharmacy',title:t('Pharmacy','ফার্মেসি'),Icon:Package,enabled:allowed('inventory')&&(manager||doctor),body:Pharmacy},
    {key:'billing',title:t('Billing and cash','বিলিং ও নগদ হিসাব'),Icon:FileText,enabled:allowed('billing')&&(manager||frontDesk),body:Billing},
    {key:'comms',title:t('Communications','যোগাযোগ'),Icon:MessageSquare,enabled:allowed('communications')&&(manager||frontDesk),body:Comms},
    {key:'reports',title:t('Reports','প্রতিবেদন'),Icon:ClipboardList,enabled:allowed('reports')&&manager,body:Reports},
    {key:'staff',title:t('Staff','কর্মী'),Icon:Settings,enabled:staffAdmin,body:Staff},
    {key:'audit',title:t('Audit','অডিট'),Icon:ShieldCheck,enabled:staffAdmin,body:Audit},
    {key:'settings',title:t('Settings','সেটিংস'),Icon:Settings,enabled:staffAdmin,body:Governance},
  ];
  const current=screens.find(screen=>screen.key===url.get('view')&&screen.enabled)??screens.find(screen=>screen.enabled);
  const Screen=current?.body;
  const selectionKey=['calendar','billing'].includes(current?.key??'')?url.get('client')??'':'';
  const roleLabels={admin:t('Administrator','প্রশাসক'),superadmin:t('Super administrator','প্রধান প্রশাসক'),doctor:t('Doctor','চিকিৎসক'),
    manager:t('Manager','ম্যানেজার'),receptionist:t('Receptionist','রিসেপশনিস্ট')};
  const link=(screen:typeof screens[number])=>({...screen,href:'/admin/workspace?view='+screen.key});
  const enabled=screens.filter(screen=>screen.enabled).map(link);
  const groups=[
    {name:t('Practice','ক্লিনিক'),items:enabled.filter(screen=>['overview','clients','calendar'].includes(screen.key))},
    {name:t('Operations','কার্যক্রম'),items:enabled.filter(screen=>['pharmacy','billing','comms','reports'].includes(screen.key))},
    {name:t('Administration','প্রশাসন'),items:[
      ...enabled.filter(screen=>['staff','audit','settings'].includes(screen.key)),
      ...(staffAdmin?[
        {key:'shop-admin',title:t('Shop administration','দোকান পরিচালনা'),Icon:Package,href:'/admin/shop-dashboard'},
        {key:'campaign-admin',title:t('Campaign administration','ক্যাম্পেইন পরিচালনা'),Icon:CalendarDays,href:'/admin/dashboard'},
      ]:[]),
    ]},
  ];
  return <WorkspaceChrome groups={groups} current={current?link(current):undefined} clinic={preferences.clinicLabel}
    name={admin?.name??''} role={admin?roleLabels[admin.role]:''} language={preferences.locale} onLanguage={changeLanguage}
    languageBusy={languageBusy} logout={()=>{void logout();}} registry={enabled.some(screen=>screen.key==='clients')}
    doctor={doctor&&allowed('clinical')}>
    {Screen?<Screen key={current?.key+':'+selectionKey}/>:<p>{t('Your role has no assigned workspace areas.','আপনার ভূমিকায় কোনো কার্যক্ষেত্র নির্ধারিত নেই।')}</p>}
  </WorkspaceChrome>;
}
export default function StaffWorkspace() {
  const {admin,generation}=useAdminAuth();
  const preferences=useWorkspace<WorkspacePreferences>('/preferences',true);
  const action=useCommand();
  const language=preferences.data?.locale??'bn-BD';
  return <Locale.Provider value={language}><RefreshSeconds.Provider value={preferences.data?.refreshSeconds??30}><div lang={language} className="priyopet-workspace">
    {preferences.data?<Workspace key={admin?.id+':'+generation} preferences={preferences.data} languageBusy={action.busy}
      changeLanguage={locale=>{void action.run('patch','/preferences',{locale});}}/>:
      <div className="mx-auto max-w-xl p-6">
        {preferences.isError?<Panel title="কর্মক্ষেত্র লোড করা যায়নি / Workspace unavailable">
          <Button variant="outline" onClick={()=>void preferences.refetch()}>আবার চেষ্টা করুন / Retry</Button>
        </Panel>:<p role="status">লোড হচ্ছে… / Loading…</p>}
      </div>}
  </div></RefreshSeconds.Provider></Locale.Provider>;
}

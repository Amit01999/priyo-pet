import { useState } from 'react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { Panel, Rows, FormFields, download, useText, useWorkspace, useCommand, type Row } from './ui';
import { WorkspaceSections,useWorkspaceSection } from './WorkspaceSections';
import { BusinessConfiguration,SetupWizard } from './BusinessSetup';
import AdminShopSettings from '@/pages/admin/AdminShopSettings';
import { AppointmentMessageSettings,EditorialSettings,OperatingPolicySettings,ServicesSettings,StorageSettings } from './SettingsPanels';
import { SharedPhoneDecisionQueue } from './SharedPhoneReviews';
import ClinicPublication from './ClinicPublication';
import { SmsEventSettings } from './SmsEventSettings';
import { CommissionSettlementSettings } from './CommissionSettlements';

export type WorkspacePreferences={locale:'bn-BD'|'en-BD';clinicLabel:string;refreshSeconds:number;deniedAreas:string[];invoicePrint?:'a4'|'thermal'};
type Settings={clinicLabel:string;defaultLocale:string;refreshSeconds:number;inventoryVelocityDays:number|null;inventoryFastUnits:number|null;
  inventorySlowUnits:number|null;clientPhonePolicy:'warning'|'block-new'};

export default function Governance(){
  const t=useText();
  const sections=[
    {key:'setup',label:t('Setup wizard','সেটআপ উইজার্ড')},
    {key:'business',label:t('Business settings','ব্যবসার সেটিংস')},
    {key:'clinic-profile',label:t('Clinic details and documents','ক্লিনিকের তথ্য ও নথি')},
    {key:'website',label:t('Website and branding','ওয়েবসাইট ও পরিচিতি')},
    {key:'payments',label:t('Payment methods','পেমেন্ট পদ্ধতি')},
    {key:'public-clinic',label:t('Public clinic','ওয়েবসাইটে ক্লিনিক')},
    {key:'services',label:t('Services and pricing','সেবা ও মূল্য')},
    {key:'operating-policy',label:t('Operating policies','কার্যক্রমের নীতি')},
    {key:'appointment-messages',label:t('Appointment messages','অ্যাপয়েন্টমেন্টের বার্তা')},
    {key:'sms-events',label:t('SMS events','এসএমএস বার্তা')},
    {key:'commission-settlement',label:t('Commission settlement','কমিশন নিষ্পত্তি')},
    {key:'storage',label:t('Private storage','ব্যক্তিগত ফাইল সংরক্ষণ')},
    {key:'medical-documents',label:t('Medical file policy','চিকিৎসা ফাইলের নীতি')},
    {key:'permissions',label:t('Permissions','অনুমতি')},
    {key:'operations',label:t('Worker and backup health','ব্যাকআপ ও স্বয়ংক্রিয় কার্যক্রম')},
    {key:'privacy',label:t('Client and privacy reviews','অভিভাবক ও গোপনীয়তা পর্যালোচনা')},
  ];
  const section=useWorkspaceSection(sections);
  const resource=useWorkspace<{settings:Settings;revision:number}>(section.current==='business'?'/settings/system':null);
  const health=useWorkspace<{worker:Row[];queues:Row[];scheduled:boolean;backup:Row;alerts?:string[]}>(section.current==='operations'?'/settings/ops-health':null,true);
  const alerts:Record<string,string>={worker_failed:t('A background task failed.','একটি স্বয়ংক্রিয় কাজ ব্যর্থ হয়েছে।'),
    expired_queue_claim:t('Some queue claims expired. Review delivery evidence before retrying.','কিছু সারির দাবির মেয়াদ শেষ। আবার চেষ্টা করার আগে পাঠানোর প্রমাণ দেখুন।'),
    queue_review_required:t('There are records awaiting operational review.','কিছু রেকর্ড কার্যক্রমের পর্যালোচনার অপেক্ষায় আছে।'),
    verified_backup_overdue:t('No verified backup was recorded within the last day.','গত এক দিনের মধ্যে যাচাইকৃত ব্যাকআপ রেকর্ড হয়নি।'),
    independent_backup_overdue:t('No independent backup was recorded within the last day.','গত এক দিনের মধ্যে আলাদা ব্যাকআপ রেকর্ড হয়নি।')};
  const action=useCommand();
  const settings=resource.data?.settings;
  const options=(items:Record<string,string>)=>Object.entries(items).map(([value,label])=>({value,label}));
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {section.current==='setup'&&<SetupWizard clinic={<ClinicProfile/>} delivery={<AdminShopSettings embedded/>}
      permissions={<PermissionsSettings/>} medical={<MedicalDocumentSettings/>}/>}
    {section.current==='website'&&<><BusinessConfiguration section="website"/><EditorialSettings/></>}
    {section.current==='payments'&&<><BusinessConfiguration section="payments"/><AdminShopSettings embedded/></>}
    {section.current==='public-clinic'&&<ClinicPublication/>}
    {section.current==='services'&&<ServicesSettings/>}
    {section.current==='operating-policy'&&<OperatingPolicySettings/>}
    {section.current==='appointment-messages'&&<AppointmentMessageSettings/>}
    {section.current==='sms-events'&&<SmsEventSettings/>}
    {section.current==='commission-settlement'&&<CommissionSettlementSettings/>}
    {section.current==='storage'&&<StorageSettings/>}
    {section.current==='clinic-profile'&&<ClinicProfile/>}
    {section.current==='medical-documents'&&<MedicalDocumentSettings/>}
    {section.current==='business'&&<Panel title={t('Workspace settings','কর্মক্ষেত্রের সেটিংস')}>
      {resource.isLoading&&<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>}
      {resource.isError&&<p role="alert">{t('Could not load settings','সেটিংস লোড করা যায়নি')}</p>}
      {settings&&<FormFields key={String(resource.data?.revision)} busy={action.busy} submit={t('Save settings','সেটিংস সংরক্ষণ করুন')} fields={[
        {name:'clinicLabel',label:t('Clinic display name','ক্লিনিকের প্রদর্শিত নাম'),initial:settings.clinicLabel,required:true},
        {name:'defaultLocale',label:t('Default language','ডিফল্ট ভাষা'),initial:settings.defaultLocale,required:true,options:options({'bn-BD':'বাংলা','en-BD':'English'})},
        {name:'refreshSeconds',label:t('Operational refresh interval in seconds','তথ্য হালনাগাদের ব্যবধান (সেকেন্ড)'),initial:String(settings.refreshSeconds),type:'number',required:true},
        {name:'clientPhonePolicy',label:t('Duplicate phone policy','সদৃশ ফোন নম্বরের নীতি'),required:true,initial:settings.clientPhonePolicy,
          options:options({warning:t('Warn on duplicate numbers','সদৃশ নম্বরে সতর্ক করুন'),'block-new':t('Block new duplicate assignments','নতুন সদৃশ নম্বর বরাদ্দ বন্ধ করুন')})},
        {name:'inventoryVelocityDays',label:t('Approved sales velocity window (days)','অনুমোদিত বিক্রয় সময়সীমা (দিন)'),initial:String(settings.inventoryVelocityDays??''),type:'number'},
        {name:'inventoryFastUnits',label:t('Fast threshold (units)','দ্রুত বিক্রয়ের সীমা (একক)'),initial:String(settings.inventoryFastUnits??''),type:'number'},
        {name:'inventorySlowUnits',label:t('Slow threshold (units)','ধীর বিক্রয়ের সীমা (একক)'),initial:String(settings.inventorySlowUnits??''),type:'number'},
      ]} run={async v=>{
        await action.run('patch','/settings/system',{revision:resource.data?.revision,
          settings:{clinicLabel:v.clinicLabel,defaultLocale:v.defaultLocale,refreshSeconds:Number(v.refreshSeconds),clientPhonePolicy:v.clientPhonePolicy,
            inventoryVelocityDays:v.inventoryVelocityDays?Number(v.inventoryVelocityDays):null,
            inventoryFastUnits:v.inventoryFastUnits?Number(v.inventoryFastUnits):null,
            inventorySlowUnits:v.inventorySlowUnits?Number(v.inventorySlowUnits):null}});
      }}/>}
    </Panel>}
    {section.current==='permissions'&&<PermissionsSettings/>}
    {section.current==='operations'&&<Panel title={t('Background operations','পটভূমির কার্যক্রম')}>
      {health.data?.alerts?.some(code=>alerts[code])&&<ul className="mb-3 list-disc space-y-1 pl-5" aria-label={t('Operational alerts','কার্যক্রমের সতর্কতা')}>
        {health.data.alerts.filter(code=>alerts[code]).map(code=><li key={code}>{alerts[code]}</li>)}
      </ul>}
      {health.data&&!health.data.scheduled&&<p className="mb-2 text-sm text-muted-foreground">
        {t('Local background scheduling is disabled.','স্থানীয় পটভূমির সময়সূচি বন্ধ।')}</p>}
      <Rows rows={health.data?.worker??[]} loading={health.isLoading} error={health.isError} columns={[
        {field:'id',label:t('Task','কাজ')},{field:'last_attempt_at',type:'dateTime',label:t('Last attempt','সর্বশেষ প্রচেষ্টা')},
        {field:'last_success_at',type:'dateTime',label:t('Last success','সর্বশেষ সফলতা')},
        {field:'consecutive_failures',label:t('Consecutive failures','পরপর ব্যর্থতা')},{field:'processed',label:t('Processed','প্রক্রিয়াকৃত')},
      ]}/>
      <Rows rows={health.data?.queues??[]} columns={[
        {field:'id',label:t('Queue','তালিকা')},{field:'due',label:t('Due','নির্ধারিত')},
        {field:'stale',label:t('Expired claim','মেয়াদ শেষ হওয়া দাবি')},{field:'review',label:t('Needs review','পর্যালোচনা প্রয়োজন')},
      ]}/>
      {health.data?.backup&&<>
        <h3 className="mt-4 font-semibold">{t('Backup health','ব্যাকআপের অবস্থা')}</h3>
        {health.data.backup.monthly_restore_due&&<p className="my-2 text-sm">
          {t('No restore has been recorded for the current Dhaka month.','চলতি ঢাকা মাসে ব্যাকআপ পুনরুদ্ধারের রেকর্ড নেই।')}</p>}
        <Rows rows={[{id:'backup',...health.data.backup}]} columns={[
          {field:'last_archive',type:'dateTime',label:t('Last archive','সর্বশেষ আর্কাইভ')},
          {field:'last_verified',type:'dateTime',label:t('Last verified archive','সর্বশেষ যাচাইকৃত আর্কাইভ')},
          {field:'last_separate_copy',type:'dateTime',label:t('Last separate copy','সর্বশেষ আলাদা অনুলিপি')},
          {field:'last_restore',type:'dateTime',label:t('Last recorded restore','সর্বশেষ পুনরুদ্ধার')},
        ]}/>
      </>}
    </Panel>}
    {section.current==='privacy'&&<ClientReviews/>}
  </>;
}

function PermissionsSettings(){
  const {admin}=useAdminAuth();
  const t=useText();
  const permission=useWorkspace<Row[]>('/settings/permissions');
  const action=useCommand();
  const options=(items:Record<string,string>)=>Object.entries(items).map(([value,label])=>({value,label}));
  return <Panel title={t('Workspace restrictions','কর্মক্ষেত্রের সীমাবদ্ধতা')}>
    <Rows rows={permission.data??[]} loading={permission.isLoading} error={permission.isError} columns={[
      {field:'role',label:t('Role','ভূমিকা')},{field:'area',label:t('Workspace area','কর্মক্ষেত্রের বিভাগ')},
      {field:'added_at',type:'dateTime',label:t('Added','যোগ করা হয়েছে')},
    ]} action={admin?.role==='superadmin'?row=><Button type="button" variant="outline" size="sm" disabled={action.busy}
      onClick={()=>action.run('patch','/settings/permissions',{role:row.role,area:row.area,restricted:false})}>{t('Remove restriction','সীমাবদ্ধতা সরান')}</Button>:undefined}/>
    {admin?.role==='superadmin'&&<FormFields busy={action.busy} submit={t('Restrict access','প্রবেশ সীমিত করুন')} fields={[
      {name:'role',label:t('Role','ভূমিকা'),options:options({admin:t('Administrator','প্রশাসক'),doctor:t('Doctor','চিকিৎসক'),
        receptionist:t('Receptionist','রিসেপশনিস্ট'),manager:t('Manager','ম্যানেজার')}),required:true},
      {name:'area',label:t('Workspace area','কর্মক্ষেত্রের বিভাগ'),options:options({registry:t('Registry','নিবন্ধন'),
        clinical:t('Clinical','চিকিৎসা'),inventory:t('Inventory','মজুত'),billing:t('Billing','বিলিং'),
        communications:t('Communications','যোগাযোগ'),reports:t('Reports','প্রতিবেদন')}),required:true},
    ]} run={async v=>{await action.run('patch','/settings/permissions',{...v,restricted:true});}}/>}
  </Panel>;
}

function ClinicProfile(){
  const t=useText();
  const command=useCommand();
  const details=useWorkspace<{revision:number;profile:Record<'displayName'|'phone'|'email'|'address'|'documentFooter',string>}>('/settings/clinic-profile');
  return <Panel title={t('Clinic details and document branding','ক্লিনিকের তথ্য ও নথির পরিচিতি')}>
    <p className="workspace-panel-note">{t('These details appear on new prescriptions and clinic invoices.','এই তথ্য নতুন প্রেসক্রিপশন ও ক্লিনিকের চালানে দেখা যাবে।')}</p>
    {details.isLoading&&<p role="status">{t('Loading…','লোড হচ্ছে…')}</p>}
    {details.isError&&<p role="alert">{t('Clinic details could not be loaded.','ক্লিনিকের তথ্য লোড করা যায়নি।')}</p>}
    {details.data&&<FormFields key={details.data.revision} busy={command.busy} submit={t('Save clinic details','ক্লিনিকের তথ্য সংরক্ষণ করুন')}
      fields={[
        {name:'displayName',label:t('Display name','প্রদর্শিত নাম'),initial:details.data.profile.displayName,required:true},
        {name:'phone',label:t('Contact phone','যোগাযোগের ফোন'),initial:details.data.profile.phone},
        {name:'email',label:t('Contact email','যোগাযোগের ইমেইল'),initial:details.data.profile.email,type:'email'},
        {name:'address',label:t('Clinic address','ক্লিনিকের ঠিকানা'),initial:details.data.profile.address},
        {name:'documentFooter',label:t('Document footer','নথির নিচের লেখা'),initial:details.data.profile.documentFooter},
      ]} run={async profile=>{await command.run('patch','/settings/clinic-profile',{revision:details.data.revision,profile});}}/>}
  </Panel>;
}

const medicalFileKinds=['laboratory','xray','medical_pdf','consent'] as const;
const medicalFileTypes=['application/pdf','image/jpeg','image/png'] as const;
type MedicalFilePolicies=Partial<Record<(typeof medicalFileKinds)[number],{maxBytes:number;types:string[]}>>;

function MedicalDocumentSettings(){
  const t=useText();
  const command=useCommand();
  const path='/settings/medical-documents';
  const config=useWorkspace<{revision:number;policies:MedicalFilePolicies;canManage:boolean}>(path);
  const labels={laboratory:t('Laboratory report','ল্যাব রিপোর্ট'),xray:t('X-ray','এক্স-রে'),
    medical_pdf:t('Medical PDF','চিকিৎসা PDF'),consent:t('Consent document','সম্মতি নথি')};
  return <Panel title={t('Medical attachment policy','চিকিৎসা সংযুক্তি নীতি')}>
    {config.isLoading&&<p role="status">{t('Loading policy…','নীতি লোড হচ্ছে…')}</p>}
    {config.isError&&<p role="alert">{t('Could not load the attachment policy.','সংযুক্তির নীতি লোড করা যায়নি।')}</p>}
    {config.data&&!config.data.canManage&&<p className="workspace-panel-note">{t('Editing this policy requires owner approval.','এই নীতি সম্পাদনার জন্য মালিকের অনুমোদন প্রয়োজন।')}</p>}
    {config.data&&<form key={config.data.revision} className="grid gap-4" onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      const policies:MedicalFilePolicies={};
      for(const kind of medicalFileKinds){
        const bytes=form.get(kind+'-bytes');
        const types=form.getAll(kind+'-types').map(String);
        if(bytes||types.length)policies[kind]={maxBytes:Number(bytes),types};
      }
      void command.run('patch',path,{revision:config.data.revision,policies});
    }}><fieldset disabled={!config.data.canManage||command.busy} className="grid gap-4">
      <p className="workspace-panel-note">{t('Leave a class blank to disable it. Pet photograph limits are managed separately.','কোনো ফাইলের ধরন বন্ধ রাখতে সেটি খালি রাখুন। পোষা প্রাণীর ছবির সীমা আলাদা।')}</p>
      {medicalFileKinds.map(kind=><fieldset key={kind} className="grid gap-2 rounded border p-3">
        <legend className="px-2">{labels[kind]}</legend>
        <label>{t('Maximum bytes','সর্বোচ্চ বাইট')} <input className="ml-2 rounded border px-2 py-1" name={kind+'-bytes'}
          type="number" min={1} max={16*1024*1024} defaultValue={config.data.policies[kind]?.maxBytes}/></label>
        <div className="flex flex-wrap gap-3">{medicalFileTypes.map(type=><label key={type}><input type="checkbox" name={kind+'-types'} value={type}
          defaultChecked={config.data.policies[kind]?.types.includes(type)}/> {type}</label>)}</div>
      </fieldset>)}
      <Button type="submit">{t('Save medical file policy','চিকিৎসা ফাইলের নীতি সংরক্ষণ করুন')}</Button>
    </fieldset></form>}
  </Panel>;
}

function ClientReviews(){
  const t=useText();
  const action=useCommand();
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<Row|null>(null);
  const [release,setRelease]=useState<Row|null>(null);
  const [erasure,setErasure]=useState<string|null>(null);
  const disposition=useWorkspace<{constraints:Record<string,boolean>|null;policyApproved:boolean;ready:boolean}>(
    erasure?'/data-requests/'+erasure+'/disposition':null);
  const erasureLabels:Record<string,string>={
    linked_account:t('Linked customer account','সংযুক্ত গ্রাহক অ্যাকাউন্ট'),pet_history:t('Pet or medical history','পোষা প্রাণী বা চিকিৎসার ইতিহাস'),
    billing_history:t('Billing history','বিলিংয়ের ইতিহাস'),identity_review:t('Related identity records','সম্পর্কিত পরিচয় রেকর্ড'),
    delivery_review:t('Unsettled message delivery','অমীমাংসিত বার্তা প্রেরণ'),
  };
  const merge=useWorkspace<Row[]>('/client-merges?page='+page);
  const privacy=useWorkspace<Row[]>('/data-requests?page='+page);
  return <>
    <SharedPhoneDecisionQueue/>
    <Panel title={t('Client merge reviews','অভিভাবকের রেকর্ড একত্র করার পর্যালোচনা')}>
      <Rows rows={merge.data??[]} loading={merge.isLoading} error={merge.isError} columns={[
        {field:'source',label:t('Archive source','যে রেকর্ড আর্কাইভ হবে')},{field:'target',label:t('Keep target','যে রেকর্ড রাখা হবে')},
        {field:'reason',label:t('Reason','কারণ')},{field:'decision',label:t('Decision','সিদ্ধান্ত')},
      ]} action={row=>!row.decision&&<div className="flex justify-end gap-2">{['approved','declined'].map(decision=>
        <Button key={decision} size="sm" variant="outline" disabled={action.busy} onClick={()=>{
          if(window.confirm(t('Confirm that you reviewed the identity evidence.','পরিচয়ের প্রমাণ পর্যালোচনা করেছেন নিশ্চিত করুন।')))
            void action.run('post','/client-merges/'+row.id+'/decision',{decision,evidenceChecked:true});
        }}>{decision==='approved'?t('Approve merge','অনুমোদন'):t('Decline','প্রত্যাখ্যান')}</Button>)}</div>}/>
    </Panel>
    <Panel title={t('Privacy requests','গোপনীয়তার আবেদন')}>
      <Rows rows={privacy.data??[]} loading={privacy.isLoading} error={privacy.isError} columns={[
        {field:'client',label:t('Client','অভিভাবক')},{field:'kind',label:t('Request type','আবেদনের ধরন')},
        {field:'status',label:t('Status','অবস্থা')},{field:'created_at',type:'dateTime',label:t('Opened','খোলা হয়েছে')},
        {field:'release_expires_at',type:'dateTime',label:t('Release expiry','প্রকাশের মেয়াদ')},
      ]} action={row=>row.status==='review'?<Button size="sm" variant="outline" onClick={()=>setSelected(row)}>{t('Review','পর্যালোচনা')}</Button>:
        row.kind==='export'&&['approved','processed'].includes(String(row.status))?<div className="flex flex-wrap justify-end gap-2">
          <Button size="sm" variant="outline" onClick={()=>download('/data-requests/'+row.id+'/contact-export','approved-contact-export.json',{})}>{t('Export contact data','যোগাযোগের তথ্য রপ্তানি')}</Button>
          {row.origin==='customer'&&row.release_enabled&&!row.release_expires_at&&<Button size="sm" variant="outline" onClick={()=>setRelease(row)}>
            {t('Release to customer','গ্রাহকের জন্য প্রকাশ করুন')}</Button>}
          {row.release_expires_at&&!row.release_withdrawn_at&&new Date(String(row.release_expires_at))>new Date()&&
            <Button size="sm" variant="outline" disabled={action.busy} onClick={()=>{
              if(window.confirm(t('Withdraw access for this customer?','এই গ্রাহকের প্রবেশাধিকার প্রত্যাহার করবেন?')))
                void action.run('post','/data-requests/'+row.id+'/withdraw-release',{confirmed:true});
            }}>{t('Withdraw access','প্রবেশাধিকার প্রত্যাহার')}</Button>}
        </div>:
          row.kind==='erasure'&&row.status==='approved'?<Button size="sm" variant="outline" onClick={()=>setErasure(String(row.id))}>
            {t('Check retention dependencies','সংরক্ষণের নির্ভরতা যাচাই করুন')}</Button>:null}/>
      {erasure&&<div className="my-3 space-y-2 rounded border p-3">
        <h3 className="font-semibold">{t('Erasure disposition','তথ্য মুছে ফেলার পর্যালোচনা')}</h3>
        {disposition.isLoading&&<p role="status">{t('Checking retention dependencies…','সংরক্ষণের নির্ভরতা যাচাই হচ্ছে…')}</p>}
        {disposition.isError&&<p role="alert">{t('This case could not be checked. Refresh the request and try again.','এই আবেদন যাচাই করা যায়নি। আবার চেষ্টা করুন।')}</p>}
        {disposition.data&&<>
          {disposition.data.constraints&&<ul className="list-disc pl-5">{Object.entries(disposition.data.constraints)
            .filter(([,blocked])=>blocked).map(([reason])=><li key={reason}>{erasureLabels[reason]}</li>)}</ul>}
          {!disposition.data.policyApproved&&<p>{t('Contact minimization requires an approved retention policy.','যোগাযোগের তথ্য ন্যূনতম করতে অনুমোদিত সংরক্ষণ নীতি প্রয়োজন।')}</p>}
          {disposition.data.policyApproved&&!disposition.data.ready&&<p>{t('This case requires further review before contact data can be minimized.','যোগাযোগের তথ্য ন্যূনতম করার আগে আরও পর্যালোচনা প্রয়োজন।')}</p>}
          {disposition.data.ready&&<Button disabled={action.busy} onClick={async()=>{
            if(window.confirm(t('Minimize contact data after reviewing retention requirements?','সংরক্ষণ বিধি যাচাই করে যোগাযোগের তথ্য ন্যূনতম করবেন?'))&&
              await action.run('post','/data-requests/'+erasure+'/minimize',{confirmed:true}))setErasure(null);
          }}>{t('Minimize contact data','যোগাযোগের তথ্য ন্যূনতম করুন')}</Button>}
        </>}
        <Button size="sm" variant="ghost" onClick={()=>setErasure(null)}>{t('Close review','পর্যালোচনা বন্ধ করুন')}</Button>
      </div>}
      {release&&<FormFields key={String(release.id)} busy={action.busy} submit={t('Release approved contact data','অনুমোদিত যোগাযোগের তথ্য প্রকাশ করুন')} fields={[
        {name:'lifetimeHours',label:t('Download window in hours','ডাউনলোডের সময়সীমা ঘণ্টায়'),type:'number',required:true},
      ]} run={async values=>{
        if(window.confirm(t('Confirm independent consent and identity review before opening access.','প্রবেশাধিকার দেওয়ার আগে স্বতন্ত্র সম্মতি ও পরিচয় পর্যালোচনা নিশ্চিত করুন।'))&&
          await action.run('post','/data-requests/'+release.id+'/customer-release',{confirmed:true,lifetimeHours:Number(values.lifetimeHours)}))
          setRelease(null);
      }}/>}
      {selected&&<FormFields key={selected.id} busy={action.busy} submit={t('Record review','পর্যালোচনা সংরক্ষণ করুন')} fields={[
        {name:'status',label:t('Decision','সিদ্ধান্ত'),required:true,options:[{value:'approved',label:t('Approve','অনুমোদন')},{value:'declined',label:t('Decline','প্রত্যাখ্যান')}]},
        {name:'note',label:t('Review note','পর্যালোচনা নোট'),required:true},
      ]} run={async v=>{
        if(window.confirm(t('Confirm independent review and identity check.','স্বতন্ত্র পর্যালোচনা ও পরিচয় যাচাই নিশ্চিত করুন।'))&&
          await action.run('post','/data-requests/'+selected.id+'/review',{...v,identityChecked:true}))setSelected(null);
      }}/>}
      <div className="mt-3 flex gap-2">
        <Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <Button variant="outline" disabled={(privacy.data?.length??0)<25&&(merge.data?.length??0)<25} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>
    </Panel>
  </>;
}

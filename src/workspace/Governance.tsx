import { useState } from 'react';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { Panel, Rows, FormFields, download, useText, useWorkspace, useCommand, type Row } from './ui';
import { WorkspaceSections,useWorkspaceSection } from './WorkspaceSections';

export type WorkspacePreferences={locale:'bn-BD'|'en-BD';clinicLabel:string;refreshSeconds:number;deniedAreas:string[]};
type Settings={clinicLabel:string;defaultLocale:string;refreshSeconds:number;inventoryVelocityDays:number|null;inventoryFastUnits:number|null;
  inventorySlowUnits:number|null;clientPhonePolicy:'warning'|'block-new'};

export default function Governance(){
  const {admin}=useAdminAuth();
  const t=useText();
  const sections=[
    {key:'business',label:t('Business settings','ব্যবসার সেটিংস')},
    {key:'permissions',label:t('Permissions','অনুমতি')},
    {key:'operations',label:t('Worker and backup health','ব্যাকআপ ও স্বয়ংক্রিয় কার্যক্রম')},
    {key:'privacy',label:t('Client and privacy reviews','অভিভাবক ও গোপনীয়তা পর্যালোচনা')},
  ];
  const section=useWorkspaceSection(sections);
  const resource=useWorkspace<{settings:Settings;revision:number}>(section.current==='business'?'/settings/system':null);
  const permission=useWorkspace<Row[]>(section.current==='permissions'?'/settings/permissions':null);
  const health=useWorkspace<{worker:Row[];queues:Row[];scheduled:boolean;backup:Row}>(section.current==='operations'?'/settings/ops-health':null,true);
  const action=useCommand();
  const settings=resource.data?.settings;
  const options=(items:Record<string,string>)=>Object.entries(items).map(([value,label])=>({value,label}));
  return <>
    <WorkspaceSections sections={sections} {...section}/>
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
    {section.current==='permissions'&&<Panel title={t('Workspace restrictions','কর্মক্ষেত্রের সীমাবদ্ধতা')}>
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
    </Panel>}
    {section.current==='operations'&&<Panel title={t('Background operations','পটভূমির কার্যক্রম')}>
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

function ClientReviews(){
  const t=useText();
  const action=useCommand();
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState<Row|null>(null);
  const [release,setRelease]=useState<Row|null>(null);
  const merge=useWorkspace<Row[]>('/client-merges?page='+page);
  const privacy=useWorkspace<Row[]>('/data-requests?page='+page);
  return <>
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
          row.kind==='erasure'&&row.status==='approved'?<Button size="sm" variant="outline" disabled={action.busy} onClick={()=>{
            if(window.confirm(t('Minimize contact data after reviewing retention requirements?','সংরক্ষণ বিধি যাচাই করে যোগাযোগের তথ্য ন্যূনতম করবেন?')))
              void action.run('post','/data-requests/'+row.id+'/minimize',{confirmed:true});
          }}>{t('Minimize contact data','যোগাযোগের তথ্য ন্যূনতম করুন')}</Button>:null}/>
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

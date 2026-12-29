import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Panel,useCommand,useText,useWorkspace } from './ui';
import { ManagedPublicImage } from './ManagedPublicImage';
import { EditorialSettings,OperatingPolicySettings,ServicesSettings,StorageSettings } from './SettingsPanels';

type Method={mode:'inherit'|'disabled'}|{mode:'manual';merchant:string;qrId:string|null;qrVerified:boolean};
type Settings={website:{published:boolean;hoursEn:string;hoursBn:string;logoId:string|null};shop:Method;campaign:Method};
type Snapshot={settings:Settings;revision:number;completedAt:string|null;clinicConfigured:boolean};
const path='/settings/business';

function useBusinessSave(snapshot:Snapshot) {
  const action=useCommand();
  const cache=useQueryClient();
  return {busy:action.busy,save:async (settings:Settings)=>{
    if(await action.run('patch',path,{settings,revision:snapshot.revision}))
      await Promise.all(['public-business-profile','shop-payment-info','public-campaign'].map(key=>cache.invalidateQueries({queryKey:[key]})));
  }};
}

function WebsiteEditor({snapshot}:{snapshot:Snapshot}) {
  const t=useText();
  const value=snapshot.settings.website;
  const {busy,save}=useBusinessSave(snapshot);
  const [uploading,setUploading]=useState(false);
  return <form key={snapshot.revision} className="space-y-4" onSubmit={event=>{
    event.preventDefault();
    if(uploading)return;
    const form=new FormData(event.currentTarget);
    void save({...snapshot.settings,website:{published:form.has('published'),hoursEn:String(form.get('hoursEn')??''),
      hoursBn:String(form.get('hoursBn')??''),logoId:String(form.get('imageId')??'').trim()||null}});
  }}><fieldset disabled={busy} className="space-y-3">
    <label className="flex gap-2"><input name="published" type="checkbox" defaultChecked={value.published} disabled={!snapshot.clinicConfigured}/>
      {t('Publish the saved clinic profile on the public website','সংরক্ষিত ক্লিনিকের তথ্য ওয়েবসাইটে প্রকাশ করুন')}</label>
    <label className="block">{t('Opening hours in English','ইংরেজিতে খোলার সময়')}
      <Textarea name="hoursEn" maxLength={800} defaultValue={value.hoursEn}/></label>
    <label className="block">{t('Opening hours in Bengali','বাংলায় খোলার সময়')}
      <Textarea name="hoursBn" maxLength={800} defaultValue={value.hoursBn}/></label>
    <ManagedPublicImage label={t('Public clinic logo','ক্লিনিকের পাবলিক লোগো')} initial={value.logoId} onBusy={setUploading}/>
    <Button type="submit" disabled={uploading}>{t('Save website settings','ওয়েবসাইটের সেটিংস সংরক্ষণ করুন')}</Button>
  </fieldset></form>;
}

function PaymentEditor({snapshot,channel}:{snapshot:Snapshot;channel:'shop'|'campaign'}) {
  const t=useText();
  const current=snapshot.settings[channel];
  const [mode,setMode]=useState<Method['mode']>(current.mode);
  const {busy,save}=useBusinessSave(snapshot);
  const [uploading,setUploading]=useState(false);
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(uploading)return;
    const form=new FormData(event.currentTarget);
    const method:Method=mode==='manual'?{mode,merchant:String(form.get('merchant')??''),qrId:String(form.get('imageId')??'').trim()||null,
      qrVerified:form.has('verified')}:{mode};
    void save({...snapshot.settings,[channel]:method});
  };
  return <form onSubmit={submit}><fieldset disabled={busy} className="space-y-3 rounded border p-4">
    <legend className="px-1 font-semibold">{channel==='shop'?t('Online shop','অনলাইন দোকান'):t('Vaccination campaigns','টিকা ক্যাম্পেইন')}</legend>
    <label className="grid gap-1">{t('Instructions','নির্দেশনা')}
      <select className="rounded border bg-background px-3 py-2" value={mode} disabled={uploading} onChange={event=>setMode(event.target.value as Method['mode'])}>
        <option value="inherit">{t('Use the existing release settings','বর্তমান রিলিজ সেটিংস ব্যবহার করুন')}</option>
        <option value="disabled">{t('Disable new payment submissions','নতুন পেমেন্ট জমা বন্ধ করুন')}</option>
        <option value="manual">{t('Manual bKash instructions','ম্যানুয়াল বিকাশ নির্দেশনা')}</option>
      </select></label>
    {mode==='manual'&&<>
      <label className="grid gap-1">{t('Verified bKash merchant number','যাচাইকৃত বিকাশ মার্চেন্ট নম্বর')}
        <Input type="tel" pattern="01[3-9][0-9]{8}" required name="merchant" defaultValue={current.mode==='manual'?current.merchant:''}/></label>
      <ManagedPublicImage label={t('Merchant QR image (optional)','মার্চেন্ট QR ছবি (ঐচ্ছিক)')} initial={current.mode==='manual'?current.qrId:null} onBusy={setUploading}/>
      <label className="flex gap-2"><input type="checkbox" name="verified" defaultChecked={current.mode==='manual'&&current.qrVerified}/>
        {t('I verified that the QR belongs to this merchant number.','আমি যাচাই করেছি যে QR এই মার্চেন্ট নম্বরের।')}</label>
    </>}
    <Button type="submit" variant="outline" disabled={uploading}>{t('Save payment instructions','পেমেন্টের নির্দেশনা সংরক্ষণ করুন')}</Button>
  </fieldset></form>;
}

export function BusinessConfiguration({section}:{section:'website'|'payments'}) {
  const t=useText();
  const {admin}=useAdminAuth();
  const snapshot=useWorkspace<Snapshot>(path);
  return <Panel title={section==='website'?t('Website and branding','ওয়েবসাইট ও পরিচিতি'):t('Payment methods','পেমেন্ট পদ্ধতি')}>
    {snapshot.isLoading&&<p role="status">{t('Loading settings…','সেটিংস লোড হচ্ছে…')}</p>}
    {snapshot.isError&&<p role="alert">{t('Settings could not be loaded.','সেটিংস লোড করা যায়নি।')}</p>}
    {snapshot.data&&(section==='website'?<WebsiteEditor key={snapshot.data.revision} snapshot={snapshot.data}/>:
      admin?.role==='superadmin'?<div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('Only a live, approved release uses these instructions for new transactions. Historical claims remain in their existing workflow.',
          'শুধু অনুমোদিত লাইভ রিলিজ নতুন লেনদেনে এই নির্দেশনা ব্যবহার করে। পুরোনো পেমেন্টের প্রক্রিয়া অপরিবর্তিত থাকে।')}</p>
        <PaymentEditor key={'shop'+snapshot.data.revision} snapshot={snapshot.data} channel="shop"/>
        <PaymentEditor key={'campaign'+snapshot.data.revision} snapshot={snapshot.data} channel="campaign"/>
      </div>:<p>{t('A superadmin manages public payment instructions.','পাবলিক পেমেন্ট নির্দেশনা সুপার অ্যাডমিন পরিচালনা করেন।')}</p>)}
  </Panel>;
}

const stages=['clinic','website','operations','payments','policies','privacy','review'] as const;
type Stage=typeof stages[number];
type Progress={value:{step:Stage;reviewed:Stage[];skipped:Stage[]};revision:number};
const progressPath='/settings/setup-progress';

export function SetupWizard({clinic,delivery,permissions,medical}:{clinic:ReactNode;delivery:ReactNode;permissions:ReactNode;medical:ReactNode}) {
  const t=useText();
  const [reviewed,setReviewed]=useState(false);
  const snapshot=useWorkspace<Snapshot>(path);
  const progress=useWorkspace<Progress>(progressPath);
  const action=useCommand();
  const labels:Record<Stage,string>={clinic:t('Clinic profile','ক্লিনিকের তথ্য'),website:t('Website and media','ওয়েবসাইট ও মিডিয়া'),
    operations:t('Services and staff','সেবা ও কর্মী'),payments:t('Payments and delivery','পেমেন্ট ও ডেলিভারি'),
    policies:t('Operating policies','কার্যক্রমের নীতি'),privacy:t('Files and backups','ফাইল ও ব্যাকআপ'),review:t('Review','পর্যালোচনা')};
  const state=progress.data?.value;
  const step=state?.step??'clinic';
  const index=stages.indexOf(step);
  const next=stages[index+1];
  const completed=stages.filter(stage=>state?.reviewed.includes(stage)||state?.skipped.includes(stage)).length;
  const save=async (destination:Stage,status?:'reviewed'|'skipped')=>{
    if(!progress.data||!state)return;
    const value={...state,step:destination};
    if(status){
      value.reviewed=state.reviewed.filter(stage=>stage!==step);
      value.skipped=state.skipped.filter(stage=>stage!==step);
      value[status].push(step);
    }
    await action.run('patch',progressPath,{revision:progress.data.revision,value});
  };
  return <Panel title={t('Business setup wizard','ব্যবসার সেটআপ উইজার্ড')}>
    {(snapshot.isLoading||progress.isLoading)&&<p role="status">{t('Loading setup…','সেটআপ লোড হচ্ছে…')}</p>}
    {(snapshot.isError||progress.isError)&&<p role="alert">{t('Setup could not be loaded.','সেটআপ লোড করা যায়নি।')}</p>}
    {snapshot.data&&progress.data&&<>
      {snapshot.data.completedAt&&<p className="mb-3 text-sm">{t('Initial business setup is recorded. Settings can still be edited.','প্রাথমিক সেটআপ সংরক্ষিত। সেটিংস সম্পাদনা করা যাবে।')}</p>}
      <div className="mb-3 flex items-center gap-3 text-sm"><progress className="w-40" value={completed} max={stages.length} aria-label={t('Saved setup progress','সংরক্ষিত সেটআপ অগ্রগতি')}/>
        <span>{completed}/{stages.length} {t('reviewed or skipped','পর্যালোচিত বা বাদ দেওয়া হয়েছে')}</span></div>
      <ol className="mb-4 flex flex-wrap gap-2" aria-label={t('Setup steps','সেটআপের ধাপ')}>
        {stages.map(stage=><li key={stage}><Button size="sm" variant={step===stage?'default':'outline'}
          aria-current={step===stage?'step':undefined} disabled={action.busy||(stage!=='clinic'&&!snapshot.data?.clinicConfigured)}
          onClick={()=>void save(stage)}>{labels[stage]}</Button></li>)}
      </ol>
      <div className="grid gap-4">
        {step==='clinic'&&<>{clinic}{!snapshot.data.clinicConfigured&&<p>{t('Save the clinic profile to move to another step.','অন্য ধাপে যাওয়ার আগে ক্লিনিকের তথ্য সংরক্ষণ করুন।')}</p>}</>}
        {step==='website'&&<><WebsiteEditor key={snapshot.data.revision} snapshot={snapshot.data}/><EditorialSettings/></>}
        {step==='operations'&&<><ServicesSettings/>{permissions}<Link className="underline" to="/admin/workspace?view=staff">{t('Open staff and doctor profiles','কর্মী ও চিকিৎসকের প্রোফাইল খুলুন')}</Link>
          <Link className="underline" to="/admin/workspace?view=calendar">{t('Open doctor schedules','চিকিৎসকের সময়সূচি খুলুন')}</Link></>}
        {step==='payments'&&<><BusinessConfiguration section="payments"/>{delivery}</>}
        {step==='policies'&&<OperatingPolicySettings/>}
        {step==='privacy'&&<>{medical}<StorageSettings/><Link className="underline" to="/admin/workspace?view=settings&section=operations">{t('Open backup and worker health','ব্যাকআপ ও কর্মীর অবস্থা খুলুন')}</Link></>}
      </div>
      {next&&<div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={action.busy||!snapshot.data.clinicConfigured} onClick={()=>void save(next,'reviewed')}>{t('Save progress and continue','অগ্রগতি সংরক্ষণ করে এগিয়ে যান')}</Button>
        {step!=='clinic'&&<Button variant="outline" disabled={action.busy} onClick={()=>void save(next,'skipped')}>{t('Skip this optional step','ঐচ্ছিক ধাপটি বাদ দিন')}</Button>}
      </div>}
      {step==='review'&&!snapshot.data.completedAt&&<div className="space-y-3">
        <ul className="grid gap-1 text-sm">{stages.filter(stage=>stage!=='review').map(stage=><li key={stage}>
          {labels[stage]} · {state?.reviewed.includes(stage)?t('Reviewed','পর্যালোচিত'):state?.skipped.includes(stage)?t('Skipped','বাদ দেওয়া হয়েছে'):t('Needs review','পর্যালোচনা প্রয়োজন')}</li>)}</ul>
        <label className="flex gap-2"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>
          {t('I reviewed the clinic profile and the optional operational settings.','আমি ক্লিনিকের তথ্য ও ঐচ্ছিক কার্যক্রমের সেটিংস পর্যালোচনা করেছি।')}</label>
        <Button disabled={!reviewed||action.busy||completed<stages.length-1} onClick={async()=>{
          if(await action.run('post',path+'/complete',{revision:snapshot.data?.revision,reviewed:true}))await save('review','reviewed');
        }}>
          {t('Record setup completion','সেটআপ সম্পন্ন হিসাবে সংরক্ষণ করুন')}</Button>
      </div>}
    </>}
  </Panel>;
}

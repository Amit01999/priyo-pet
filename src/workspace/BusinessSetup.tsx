import { useState, type FormEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { uploadProductImage } from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { Panel,useCommand,useText,useWorkspace } from './ui';

type Method={mode:'inherit'|'disabled'}|{mode:'manual';merchant:string;qrId:string|null;qrVerified:boolean};
type Settings={website:{published:boolean;hoursEn:string;hoursBn:string;logoId:string|null};shop:Method;campaign:Method};
type Snapshot={settings:Settings;revision:number;completedAt:string|null;clinicConfigured:boolean};
const path='/settings/business';

function ImageSetting({label,initial}:{label:string;initial:string|null}) {
  const t=useText();
  const [id,setId]=useState(initial??'');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [preview,setPreview]=useState('');
  return <div className="space-y-2 rounded border p-3">
    <label className="block font-medium">{label}<Input className="mt-2" name="imageId" value={id}
      onChange={event=>{setId(event.target.value);setPreview('');}} placeholder={t('Public asset ID','পাবলিক ছবির আইডি')}/></label>
    <label className="block text-sm">{t('Upload a public image','পাবলিক ছবি আপলোড করুন')}
      <Input className="mt-1" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
        onChange={async event=>{
          const file=event.target.files?.[0];
          if(!file||busy)return;
          setBusy(true);setError('');
          try{const image=await uploadProductImage(file);setId(image.publicId);setPreview(image.url);}
          catch(err){setError(getApiErrorMessage(err,t('Image upload failed','ছবি আপলোড ব্যর্থ হয়েছে')));}
          finally{setBusy(false);}
        }}/>
    </label>
    {busy&&<p role="status">{t('Uploading image…','ছবি আপলোড হচ্ছে…')}</p>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
    {preview&&<img className="max-h-32 max-w-full rounded object-contain" src={preview} alt={label}/>}
    {id&&<Button type="button" variant="outline" size="sm" onClick={()=>{setId('');setPreview('');}}>{t('Clear image','ছবি সরান')}</Button>}
  </div>;
}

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
  return <form key={snapshot.revision} className="space-y-4" onSubmit={event=>{
    event.preventDefault();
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
    <ImageSetting label={t('Public clinic logo','ক্লিনিকের পাবলিক লোগো')} initial={value.logoId}/>
    <Button type="submit">{t('Save website settings','ওয়েবসাইটের সেটিংস সংরক্ষণ করুন')}</Button>
  </fieldset></form>;
}

function PaymentEditor({snapshot,channel}:{snapshot:Snapshot;channel:'shop'|'campaign'}) {
  const t=useText();
  const current=snapshot.settings[channel];
  const [mode,setMode]=useState<Method['mode']>(current.mode);
  const {busy,save}=useBusinessSave(snapshot);
  const submit=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    const method:Method=mode==='manual'?{mode,merchant:String(form.get('merchant')??''),qrId:String(form.get('imageId')??'').trim()||null,
      qrVerified:form.has('verified')}:{mode};
    void save({...snapshot.settings,[channel]:method});
  };
  return <form onSubmit={submit}><fieldset disabled={busy} className="space-y-3 rounded border p-4">
    <legend className="px-1 font-semibold">{channel==='shop'?t('Online shop','অনলাইন দোকান'):t('Vaccination campaigns','টিকা ক্যাম্পেইন')}</legend>
    <label className="grid gap-1">{t('Instructions','নির্দেশনা')}
      <select className="rounded border bg-background px-3 py-2" value={mode} onChange={event=>setMode(event.target.value as Method['mode'])}>
        <option value="inherit">{t('Use the existing release settings','বর্তমান রিলিজ সেটিংস ব্যবহার করুন')}</option>
        <option value="disabled">{t('Disable new payment submissions','নতুন পেমেন্ট জমা বন্ধ করুন')}</option>
        <option value="manual">{t('Manual bKash instructions','ম্যানুয়াল বিকাশ নির্দেশনা')}</option>
      </select></label>
    {mode==='manual'&&<>
      <label className="grid gap-1">{t('Verified bKash merchant number','যাচাইকৃত বিকাশ মার্চেন্ট নম্বর')}
        <Input type="tel" pattern="01[3-9][0-9]{8}" required name="merchant" defaultValue={current.mode==='manual'?current.merchant:''}/></label>
      <ImageSetting label={t('Merchant QR image (optional)','মার্চেন্ট QR ছবি (ঐচ্ছিক)')} initial={current.mode==='manual'?current.qrId:null}/>
      <label className="flex gap-2"><input type="checkbox" name="verified" defaultChecked={current.mode==='manual'&&current.qrVerified}/>
        {t('I verified that the QR belongs to this merchant number.','আমি যাচাই করেছি যে QR এই মার্চেন্ট নম্বরের।')}</label>
    </>}
    <Button type="submit" variant="outline">{t('Save payment instructions','পেমেন্টের নির্দেশনা সংরক্ষণ করুন')}</Button>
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

export function SetupWizard({clinic}:{clinic:ReactNode}) {
  const t=useText();
  const [step,setStep]=useState(0);
  const [reviewed,setReviewed]=useState(false);
  const snapshot=useWorkspace<Snapshot>(path);
  const action=useCommand();
  const steps=[t('Clinic profile','ক্লিনিকের তথ্য'),t('Website','ওয়েবসাইট'),t('Operational settings','কার্যক্রমের সেটিংস'),t('Review','পর্যালোচনা')];
  const settingsLink=(section:string)=>'/admin/workspace?view=settings&section='+section;
  const destinations=[
    [t('Staff and doctors','কর্মী ও চিকিৎসক'),'/admin/workspace?view=staff'],
    [t('Permissions','অনুমতি'),settingsLink('permissions')],
    [t('Shop delivery charges','দোকানের ডেলিভারি চার্জ'),'/admin/shop-settings'],
    [t('Payment instructions','পেমেন্ট নির্দেশনা'),settingsLink('payments')],
    [t('Workspace and stock thresholds','কর্মক্ষেত্র ও মজুতের সীমা'),settingsLink('business')],
    [t('Medical file policy','চিকিৎসা ফাইলের নীতি'),settingsLink('medical-documents')],
    [t('Campaign schedules','ক্যাম্পেইনের সময়সূচি'),'/admin/slots'],
    [t('Worker and backup health','ব্যাকআপ ও স্বয়ংক্রিয় কার্যক্রম'),settingsLink('operations')],
  ];
  return <Panel title={t('Business setup wizard','ব্যবসার সেটআপ উইজার্ড')}>
    {snapshot.isLoading&&<p role="status">{t('Loading setup…','সেটআপ লোড হচ্ছে…')}</p>}
    {snapshot.isError&&<p role="alert">{t('Setup could not be loaded.','সেটআপ লোড করা যায়নি।')}</p>}
    {snapshot.data&&<>
      {snapshot.data.completedAt&&<p className="mb-3 text-sm">{t('Initial business setup is recorded. Settings can still be edited.','প্রাথমিক সেটআপ সংরক্ষিত। সেটিংস সম্পাদনা করা যাবে।')}</p>}
      <ol className="mb-4 flex flex-wrap gap-2" aria-label={t('Setup steps','সেটআপের ধাপ')}>
        {steps.map((label,index)=><li key={label}><Button size="sm" variant={step===index?'default':'outline'}
          aria-current={step===index?'step':undefined} disabled={index>0&&!snapshot.data?.clinicConfigured}
          onClick={()=>setStep(index)}>{label}</Button></li>)}
      </ol>
      {step===0&&clinic}
      {step===1&&<WebsiteEditor key={snapshot.data.revision} snapshot={snapshot.data}/>}
      {step===2&&<ul className="grid gap-2 sm:grid-cols-2">{destinations.map(([label,url])=><li key={url}><Button asChild variant="outline" className="h-auto w-full justify-start whitespace-normal py-2"><Link to={url}>{label}</Link></Button></li>)}</ul>}
      {step===3&&!snapshot.data.completedAt&&<div className="space-y-3">
        <label className="flex gap-2"><input type="checkbox" checked={reviewed} onChange={event=>setReviewed(event.target.checked)}/>
          {t('I reviewed the clinic profile and the optional operational settings.','আমি ক্লিনিকের তথ্য ও ঐচ্ছিক কার্যক্রমের সেটিংস পর্যালোচনা করেছি।')}</label>
        <Button disabled={!reviewed||action.busy} onClick={()=>void action.run('post',path+'/complete',{revision:snapshot.data?.revision,reviewed:true})}>
          {t('Record setup completion','সেটআপ সম্পন্ন হিসাবে সংরক্ষণ করুন')}</Button>
      </div>}
    </>}
  </Panel>;
}

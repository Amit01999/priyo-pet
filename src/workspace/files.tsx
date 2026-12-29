import {useEffect,useRef,useState} from 'react';
import {toast} from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api, type ApiSuccess } from '@/lib/api/client';
import { FormFields, Rows, useCommand, useLocale, useText, useWorkspace, type Row } from './ui';

async function readPrivateAttachment(id:string,token:string,signal?:AbortSignal) {
  const path='/workspace/files/'+encodeURIComponent(id)+'/download';
  const response=await api.post<Blob>(path,{token,transport:'signed'},{responseType:'blob',signal});
  if(response.data.type!=='application/json')return {blob:response.data,fileName:'private-file'};
  const grant=(JSON.parse(await response.data.text()) as ApiSuccess<{url:string;fileName:string}>).data;
  const target=new URL(grant.url);
  const attachmentPath=/^\/priyopet-medical-(?:staging|production)\/attachments\/[0-9a-f-]{36}$/;
  const verificationPath=/^\/priyopet-medical-production\/verification\/round941\/attachments\/[0-9a-f-]{36}$/;
  const staging=location.hostname==='priyopet-frontend-git-crm-bepros-projects.vercel.app';
  if(!/^s3\.[a-z0-9-]+\.backblazeb2\.com$/.test(target.hostname)||target.protocol!=='https:'||target.port||target.username||target.password||
    !(staging&&target.hostname==='s3.us-east-005.backblazeb2.com'&&verificationPath.test(target.pathname))&&
    !attachmentPath.test(target.pathname))throw new Error('Invalid attachment origin');
  const file=await fetch(target,{signal,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store'});
  if(!file.ok)throw new Error('Private attachment is unavailable');
  return {blob:await file.blob(),fileName:grant.fileName};
}

export function PrivateFiles({base,photo=false}:{base:string;photo?:boolean}) {
  const t=useText();
  const locale=useLocale();
  const docs=useWorkspace<Row[]>(base+'/files');
  const release=import.meta.env.PROD&&import.meta.env.MODE==='postgres-release';
  const uploadOptions=useWorkspace<{direct:boolean;proxyMaxBytes:number}>(release?base+'/files/upload-options':null);
  const command=useCommand();
  const [uploading,setUploading]=useState(false);
  const activeUpload=useRef<AbortController>();
  const [kind,setKind]=useState(photo?'pet_photo':'laboratory');
  const [previewId,setPreviewId]=useState('');
  const [image,setImage]=useState<{url:string;error:boolean}>({url:'',error:false});
  useEffect(()=>()=>activeUpload.current?.abort(),[base]);
  useEffect(()=>{
    if(!previewId)return;
    const controller=new AbortController();
    let url='';
    async function load() {
      try {
        const path='/workspace/files/'+encodeURIComponent(previewId);
        const grant=await api.post<ApiSuccess<{token:string}>>(path+'/grant',undefined,{signal:controller.signal});
        const {blob}=await readPrivateAttachment(previewId,grant.data.data.token,controller.signal);
        if(controller.signal.aborted)return;
        if(!['image/png','image/jpeg'].includes(blob.type))throw new Error('Invalid preview type');
        url=URL.createObjectURL(blob);
        setImage({url,error:false});
      } catch {
        if(!controller.signal.aborted)setImage({url:'',error:true});
      }
    }
    void load();
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[previewId]);
  const selection=docs.data?.find(row=>row.id===previewId);
  return <div className="mt-5 space-y-4">
    <h3 className="font-semibold">{photo?t('Private photos','ব্যক্তিগত ছবি'):t('Medical attachments','চিকিৎসা সংযুক্তি')}</h3>
    <Rows rows={docs.data??[]} loading={docs.isLoading} error={docs.isError}
      columns={[{field:'kind',type:'state',label:t('Class','ধরন')},{field:'caption',label:t('Caption','বিবরণ')},{field:'captured_on',type:'date',label:t('Date','তারিখ')}]}
      action={row=><div className="flex flex-wrap justify-end gap-2">
        {['image/png','image/jpeg'].includes(String(row.media_type))&&<Button variant="outline" size="sm" disabled={command.busy}
          onClick={()=>{setImage({url:'',error:false});setPreviewId(String(row.id));}}>{t('Preview','ছবি দেখুন')}</Button>}
        <Button variant="outline" size="sm" disabled={command.busy} onClick={async ()=>{
          try {
            const path='/workspace/files/'+encodeURIComponent(String(row.id));
            const access=await api.post<ApiSuccess<{token:string}>>(path+'/grant');
            const {blob,fileName}=await readPrivateAttachment(String(row.id),access.data.data.token);
            const url=URL.createObjectURL(blob);
            const link=document.createElement('a');
            link.href=url;link.download=fileName;link.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
          } catch { toast.error(t('The attachment could not be downloaded.','সংযুক্তি ডাউনলোড করা যায়নি।')); }
        }}>{t('Download','ডাউনলোড')}</Button>
        <Button size="sm" variant="ghost" disabled={command.busy} onClick={async ()=>{
          if(window.confirm(t('Withdraw this attachment?','সংযুক্তিটি সরাবেন?'))) await command.run('delete','/files/'+row.id);
        }}>{t('Withdraw','সরান')}</Button></div>} />
    <Dialog open={Boolean(previewId)} onOpenChange={open=>{if(!open){setPreviewId('');setImage({url:'',error:false});}}}>
      <DialogContent lang={locale} className="workspace-record-dialog max-h-[90dvh] w-[94vw] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{t('Private image preview','ব্যক্তিগত ছবি দেখুন')}</DialogTitle>
          <DialogDescription>{selection?.caption||t('Authorized attachment','অনুমোদিত সংযুক্তি')}</DialogDescription></DialogHeader>
        {image.error?<p role="alert">{t('The image is unavailable.','ছবিটি পাওয়া যায়নি।')}</p>:
          image.url?<img className="max-h-[65dvh] w-full object-contain" src={image.url}
            alt={String(selection?.caption||t('Private attachment','ব্যক্তিগত সংযুক্তি'))}
            onError={()=>setImage({url:'',error:true})}/>:<p role="status">{t('Loading image…','ছবি লোড হচ্ছে…')}</p>}
      </DialogContent>
    </Dialog>
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async event=>{
      event.preventDefault();
      const form=event.currentTarget;
      const data=new FormData(form);
      data.set('kind',kind);
      if(!data.get('capturedOn')) data.delete('capturedOn');
      if(activeUpload.current)return;
      const file=data.get('file');
      if(!(file instanceof File)||!file.size)return;
      const options=uploadOptions.data;
      if(release&&!options)return;
      if(!options?.direct){
        if(options&&file.size>options.proxyMaxBytes) {
          toast.error(t('This file needs private storage, which is unavailable for this upload.',
            'এই ফাইলটি আপলোড করতে ব্যক্তিগত স্টোরেজ প্রয়োজন। এটি বর্তমানে উপলব্ধ নয়।'));
          return;
        }
        if(await command.run('post',base+'/files',data))form.reset();
        return;
      }
      const controller=new AbortController();
      activeUpload.current=controller;
      setUploading(true);
      try {
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const checksum=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
        if(controller.signal.aborted)return;
        const grant=await command.run<{id:string;url:string;headers:Record<string,string>}>('post',base+'/files/upload-intent',{
          kind,caption:String(data.get('caption')??''),capturedOn:data.get('capturedOn')??undefined,
          bytes:file.size,mediaType:file.type,checksum,
        });
        if(!grant||controller.signal.aborted)return;
        const stored=await fetch(grant.url,{method:'PUT',body:file,headers:grant.headers,credentials:'omit',
          redirect:'error',signal:controller.signal,referrerPolicy:'no-referrer'});
        if(!stored.ok)throw new Error('Upload failed');
        if(controller.signal.aborted)return;
        if(await command.run('post',base+'/files/upload-intent/'+grant.id+'/complete'))form.reset();
      } catch {
        if(!controller.signal.aborted)toast.error(t('The private upload did not complete. Try again.',
          'ব্যক্তিগত ফাইল আপলোড সম্পন্ন হয়নি। আবার চেষ্টা করুন।'));
      } finally {
        activeUpload.current=undefined;
        setUploading(false);
      }
    }}>
      {!photo && <label>{t('Document class','নথির ধরন')}<select value={kind} onChange={e=>setKind(e.target.value)} className="ml-2 border rounded p-2">
        <option value="laboratory">{t('Laboratory report','ল্যাব রিপোর্ট')}</option>
        <option value="xray">{t('X-ray','এক্স-রে')}</option>
        <option value="medical_pdf">{t('Medical PDF','চিকিৎসা PDF')}</option>
        <option value="consent">{t('Consent document','সম্মতি নথি')}</option></select></label>}
      <label>{t('Caption','বিবরণ')}<Input name="caption" maxLength={500}/></label>
      <label>{t('Date','তারিখ')}<Input name="capturedOn" type="date"/></label>
      <label>{t('Select a file','ফাইল নির্বাচন')}<Input name="file" type="file" required accept={photo?'image/png,image/jpeg':'application/pdf,image/png,image/jpeg'}/></label>
      {uploadOptions.isError&&<p role="alert">{t('Upload settings are unavailable.','আপলোড সেটিংস উপলব্ধ নয়।')}</p>}
      <Button disabled={command.busy||uploading||(release&&!uploadOptions.data)} type="submit">{t('Upload','আপলোড')}</Button>
    </form>
  </div>;
}
export function Forms({clientId}:{clientId:string}) {
  const t=useText();
  const command=useCommand();
  return <div className="mt-4 grid gap-5 md:grid-cols-2">
    <details><summary className="mb-3 cursor-pointer">{t('Contact consent','যোগাযোগের সম্মতি')}</summary>
      <FormFields busy={command.busy} submit={t('Record consent','সম্মতি সংরক্ষণ করুন')} fields={[
        {name:'channel',label:t('Channel','মাধ্যম'),required:true,options:['whatsapp','sms','email'].map(x=>({value:x,label:x}))},
        {name:'purpose',label:t('Purpose','উদ্দেশ্য'),required:true,options:[{value:'care_reminder',label:t('Care reminders','চিকিৎসা স্মরণিকা')},{value:'operational',label:t('Operational','কার্যক্রম')},{value:'marketing',label:t('Marketing','বিপণন')}]},
        {name:'allowed',label:t('Decision','সিদ্ধান্ত'),required:true,options:[{value:'true',label:t('Opted in','সম্মতি দিয়েছেন')},{value:'false',label:t('Opted out','সম্মতি প্রত্যাহার')}]},
      ]} run={async values=>{await command.run('post','/clients/'+clientId+'/consent',{...values,allowed:values.allowed==='true'});}} /></details>
    <details><summary className="mb-3 cursor-pointer">{t('Privacy request','গোপনীয়তার আবেদন')}</summary>
      <FormFields busy={command.busy} submit={t('Record request','আবেদন সংরক্ষণ করুন')} fields={[
        {name:'kind',label:t('Request type','আবেদনের ধরন'),required:true,options:[{value:'export',label:t('Data copy','তথ্যের অনুলিপি')},
          {value:'erasure',label:t('Erasure review','মুছে ফেলার পর্যালোচনা')}]},
      ]} run={async values=>{await command.run('post','/clients/'+clientId+'/data-requests',values);}} /></details>
    <details><summary className="mb-3 cursor-pointer">{t('Propose a verified customer link','যাচাইকৃত গ্রাহক সংযোগ প্রস্তাব করুন')}</summary>
      <FormFields busy={command.busy} submit={t('Send for review','পর্যালোচনার জন্য পাঠান')} fields={[
        {name:'customerId',label:t('Existing customer reference','বিদ্যমান গ্রাহকের রেফারেন্স'),required:true},
        {name:'proof',label:t('Evidence','প্রমাণ'),required:true,options:[{value:'true',label:t('Identity evidence reviewed','পরিচয়ের প্রমাণ যাচাই করা হয়েছে')}]},
      ]} run={async values=>{await command.run('post','/clients/'+clientId+'/link-request',{customerId:values.customerId,proofReviewed:values.proof==='true'});}} />
    </details>
  </div>;
}

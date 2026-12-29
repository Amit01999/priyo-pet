import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { deleteProductImage,uploadProductImage } from '@/lib/api/adminShop.api';
import { getApiErrorMessage } from '@/lib/api/client';
import { useText } from './ui';

export function ManagedPublicImage({label,initial,field='imageId',onBusy}:{label:string;initial:string|null;field?:string;onBusy?:(busy:boolean)=>void}) {
  const t=useText();
  const [id,setId]=useState(initial);
  const [draft,setDraft]=useState<string|null>(null);
  const [preview,setPreview]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const working=(value:boolean)=>{setBusy(value);onBusy?.(value);};
  const discard=async(upload:string)=>{
    try{await deleteProductImage(upload);}
    catch{setError(t('The previous upload could not be cleared automatically.','আগের আপলোড স্বয়ংক্রিয়ভাবে সরানো যায়নি।'));}
  };
  return <div className="space-y-2 rounded border p-3">
    <input name={field} type="hidden" value={id??''}/>
    <label className="block font-medium">{label}
      <Input className="mt-2" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
        onChange={async event=>{
          const file=event.target.files?.[0];
          event.target.value='';
          if(!file||busy)return;
          working(true);setError('');
          try{
            const image=await uploadProductImage(file);
            setId(image.publicId);setDraft(image.publicId);setPreview(image.url);
            if(draft)await discard(draft);
          }catch(err){setError(getApiErrorMessage(err,t('Image upload failed','ছবি আপলোড ব্যর্থ হয়েছে')));}
          finally{working(false);}
        }}/>
    </label>
    {busy&&<p role="status">{t('Updating upload…','আপলোড হালনাগাদ হচ্ছে…')}</p>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
    {preview&&<img className="max-h-32 max-w-full rounded object-contain" src={preview} alt={label}/>}
    {!preview&&id&&<p className="text-sm text-muted-foreground">{t('Saved public image selected','সংরক্ষিত পাবলিক ছবি নির্বাচন করা হয়েছে')}</p>}
    {id&&<Button type="button" variant="outline" size="sm" disabled={busy} onClick={async()=>{
      setId(null);setDraft(null);setPreview(null);
      if(draft){working(true);try{await discard(draft);}finally{working(false);}}
    }}>{t('Clear image','ছবি সরান')}</Button>}
  </div>;
}

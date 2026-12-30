import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { ManagedPublicImage } from './ManagedPublicImage';
import { FormFields,moneyMinor,Panel,useCommand,useText,useWorkspace } from './ui';

type NoticeChoice={channel:'email'|'sms'|'whatsapp';template:string;time?:string};
const noticeEvents=['booked','moved','day-before','completed'] as const;
type AppointmentMessages=Record<typeof noticeEvents[number],NoticeChoice|null>;
type TemplateLocale={code:string;channel:NoticeChoice['channel'];locale:string;approved_at:string|null;retired_at:string|null};

export function AppointmentMessageSettings(){
  const t=useText();
  const {admin}=useAdminAuth();
  const path='/settings/appointment-messages';
  const resource=useWorkspace<Snapshot<AppointmentMessages>&{approved:boolean}>(path);
  const templates=useWorkspace<TemplateLocale[]>('/comms/templates');
  const command=useCommand();
  const snapshot=resource.data;
  const title=t('Appointment messages','অ্যাপয়েন্টমেন্টের বার্তা');
  const labels={booked:t('Booking confirmation','বুকিং নিশ্চিতকরণ'),moved:t('Rescheduling confirmation','সময় পরিবর্তনের নিশ্চিতকরণ'),
    'day-before':t('Day-before reminder','আগের দিনের স্মরণবার্তা'),completed:t('Two-day visit follow-up','ভিজিটের দুই দিন পর ফলো-আপ')};
  const approved=(templates.data??[]).filter(template=>template.approved_at&&!template.retired_at);
  const options=new Set(approved.filter(template=>template.locale==='en-BD'&&approved.some(candidate=>
    candidate.locale==='bn-BD'&&candidate.code===template.code&&candidate.channel===template.channel))
    .map(template=>template.channel+':'+template.code));
  const timing=new Set(['day-before','completed']);
  return <Panel title={title}>
    {resource.isLoading&&<p role="status">{t('Loading appointment messages…','অ্যাপয়েন্টমেন্টের বার্তা লোড হচ্ছে…')}</p>}
    {(resource.isError||templates.isError)&&<p role="alert">{t('Could not load appointment messaging settings.','অ্যাপয়েন্টমেন্টের বার্তার সেটিংস লোড হয়নি।')}</p>}
    {snapshot&&<>
      <p className="mb-3 text-sm">{snapshot.approved?
        t('Dispatch requires an active provider and the client’s current consent.','বার্তা পাঠাতে সক্রিয় মাধ্যম ও অভিভাবকের বর্তমান সম্মতি প্রয়োজন।'):
        t('You can save these settings. Dispatch is awaiting owner approval.','সেটিংস সংরক্ষণ করতে পারবেন। বার্তা পাঠানো মালিকের অনুমোদনের অপেক্ষায় আছে।')}</p>
      {admin?.role==='superadmin'&&templates.isSuccess?
        <FormFields key={snapshot.revision} submit={t('Save appointment messages','অ্যাপয়েন্টমেন্টের বার্তা সংরক্ষণ করুন')} busy={command.busy}
          fields={noticeEvents.flatMap(event=>{
            const choice=snapshot.value[event];
            const selected=choice?choice.channel+':'+choice.template:'';
            const available=new Set([...options,...(selected?[selected]:[])]);
            return [{name:event,label:labels[event],initial:selected||'off',options:[
              {value:'off',label:t('Disabled','বন্ধ')},...Array.from(available,code=>({value:code,label:code}))]},
            ...(timing.has(event)?[{name:event+'-time',label:labels[event]+' '+t('(Dhaka time)','(ঢাকা সময়)'),
              type:'time' as const,initial:choice?.time??''}]:[])];
          })} run={async values=>{
            const rules=noticeEvents.map(event=>{
              const selected=values[event];
              if(!selected||selected==='off')return [event,null];
              const breakAt=selected.indexOf(':');
              return [event,{channel:selected.slice(0,breakAt),template:selected.slice(breakAt+1),
                ...(timing.has(event)?{time:values[event+'-time']}:{})}];
            });
            await command.run('patch',path,{revision:snapshot.revision,value:Object.fromEntries(rules)});
          }}/>:
        <dl>{noticeEvents.map(event=><div key={event} className="mb-2"><dt className="font-medium">{labels[event]}</dt>
          <dd>{snapshot.value[event] ? [snapshot.value[event]?.channel,snapshot.value[event]?.template,snapshot.value[event]?.time].filter(Boolean).join(' · '):
            t('Disabled','বন্ধ')}</dd></div>)}</dl>}
    </>}
  </Panel>;
}

type Kind='category'|'campaign'|'doctor';
type Copy={en:string;bn:string};
type Editorial={homepage:{heading:Copy;description:Copy;heroImage:string|null};placements:{kind:Kind;target:string;asset:string}[]};
type Snapshot<T>={value:T;revision:number};
type Target={id:string;name:string;slug:string|null;specialty:string|null};
const editorial='/settings/editorial';

export function EditorialSettings(){
  const t=useText();
  const state=useWorkspace<Snapshot<Editorial>>(editorial);
  const [kind,setKind]=useState<Kind>('category');
  const [query,setQuery]=useState('');
  const [page,setPage]=useState(1);
  const [target,setTarget]=useState('');
  const [uploading,setUploading]=useState(false);
  const command=useCommand();
  const cache=useQueryClient();
  const targets=useWorkspace<{items:Target[];hasMore:boolean}>(editorial+'/targets?'+new URLSearchParams({kind,search:query,page:String(page)}));
  const placement=state.data?.value.placements.find(row=>row.kind===kind&&row.target===target);
  const flush=async(path:string,payload:unknown)=>{
    if(await command.run('patch',editorial+path,payload))await cache.invalidateQueries({queryKey:['public-editorial']});
  };
  const snapshot=state.data;
  return <Panel title={t('Homepage and listing images','হোমপেজ ও তালিকার ছবি')}>
    {(state.isError||targets.isError)&&<p role="alert">{t('Could not load all editorial settings.','সব ওয়েবসাইট সেটিংস লোড করা যায়নি।')}</p>}
    {state.isLoading&&<p role="status">{t('Loading website settings…','ওয়েবসাইট সেটিংস লোড হচ্ছে…')}</p>}
    {snapshot&&<div className="grid gap-6">
      <form key={snapshot.revision} onSubmit={event=>{
        event.preventDefault();
        if(uploading||command.busy)return;
        const data=new FormData(event.currentTarget);
        const copy=(name:string):Copy=>({en:String(data.get(name+'En')??''),bn:String(data.get(name+'Bn')??'')});
        void flush('/homepage',{revision:snapshot.revision,homepage:{heading:copy('heading'),description:copy('description'),heroImage:data.get('imageId')||null}});
      }}><fieldset className="grid gap-3" disabled={command.busy}>
        {(['En','Bn'] as const).map(suffix=>{
          const language=suffix==='En'?'en':'bn';
          return <div key={suffix} className="grid gap-2 sm:grid-cols-2">
            <label>{suffix==='En'?t('Homepage heading in English','ইংরেজি হোমপেজ শিরোনাম'):t('Homepage heading in Bengali','বাংলা হোমপেজ শিরোনাম')}
              <Input name={'heading'+suffix} maxLength={400} defaultValue={snapshot.value.homepage.heading[language]}/></label>
            <label>{suffix==='En'?t('Homepage description in English','ইংরেজি হোমপেজ বিবরণ'):t('Homepage description in Bengali','বাংলা হোমপেজ বিবরণ')}
              <Textarea name={'description'+suffix} maxLength={400} defaultValue={snapshot.value.homepage.description[language]}/></label>
          </div>;
        })}
        <ManagedPublicImage label={t('Homepage banner','হোমপেজ ব্যানার')} initial={snapshot.value.homepage.heroImage} onBusy={setUploading}/>
        <Button type="submit" className="justify-self-start" disabled={uploading}>{t('Publish homepage settings','হোমপেজ সেটিংস প্রকাশ করুন')}</Button>
      </fieldset></form>
      <form key={kind+':'+target+':'+snapshot.revision} onSubmit={event=>{
        event.preventDefault();
        if(!target||uploading||command.busy)return;
        void flush('/placement',{kind,target,revision:snapshot.revision,asset:new FormData(event.currentTarget).get('imageId')||null});
      }}><fieldset disabled={command.busy||uploading} className="grid gap-3 border-t pt-4">
        <label>{t('Public listing type','পাবলিক তালিকার ধরন')}
          <select value={kind} className="ml-2 rounded border bg-background px-2 py-1" onChange={event=>{
            setKind(event.target.value as Kind);setTarget('');setPage(1);setQuery('');
          }}>
            <option value="category">{t('Shop category','দোকানের ক্যাটাগরি')}</option>
            <option value="campaign">{t('Campaign','ক্যাম্পেইন')}</option>
            <option value="doctor">{t('Public doctor photograph','চিকিৎসকের পাবলিক ছবি')}</option>
          </select></label>
        <Input aria-label={t('Find a listing','তালিকার নাম খুঁজুন')} placeholder={t('Search by name','নাম দিয়ে খুঁজুন')}
          value={query} onChange={event=>{setQuery(event.target.value);setTarget('');setPage(1);}}/>
        <label>{t('Listing','তালিকা')}
          <select className="ml-2 max-w-full rounded border bg-background px-2 py-1" value={target} onChange={event=>setTarget(event.target.value)}>
            <option value="">{t('Select an active listing','সক্রিয় তালিকা নির্বাচন করুন')}</option>
            {targets.data?.items.map(row=><option value={row.id} key={row.id}>{row.name}</option>)}
          </select></label>
        <div className="flex gap-2"><Button type="button" variant="outline" disabled={page===1} onClick={()=>{setPage(page-1);setTarget('');}}>{t('Previous','আগের')}</Button>
          <Button type="button" variant="outline" disabled={!targets.data?.hasMore} onClick={()=>{setPage(page+1);setTarget('');}}>{t('Next','পরের')}</Button></div>
        {target&&<ManagedPublicImage label={t('Listing photograph or banner','তালিকার ছবি বা ব্যানার')} initial={placement?.asset??null} onBusy={setUploading}/>}
        <Button type="submit" className="justify-self-start" disabled={!target}>{t('Save listing image','তালিকার ছবি সংরক্ষণ করুন')}</Button>
      </fieldset></form>
    </div>}
  </Panel>;
}

type OperatingPolicy={invoicePrefix:string;invoicePrint:'a4'|'thermal';maximumDiscountBps:number|null;maximumRefundMinor:string|null;
  expiryAlertDays:number;allowOnlineRegistration:boolean;notificationChannels:Record<'email'|'sms'|'whatsapp',boolean>};
const channels=['email','sms','whatsapp'] as const;

export function OperatingPolicySettings(){
  const t=useText();
  const {admin}=useAdminAuth();
  const path='/settings/operating-policy';
  const settings=useWorkspace<Snapshot<OperatingPolicy>&{deliveryConfigured:OperatingPolicy['notificationChannels']}>(path);
  const action=useCommand();
  const value=settings.data?.value;
  const supervisor=admin?.role==='superadmin';
  return <Panel title={t('Billing, inventory and registration policy','বিলিং, মজুত ও নিবন্ধন নীতি')}>
    {settings.isError&&<p role="alert">{t('Could not load operational policy.','কার্যক্রমের নীতি লোড করা যায়নি।')}</p>}
    {settings.isLoading&&<p role="status">{t('Loading policy…','নীতি লোড হচ্ছে…')}</p>}
    {settings.data&&value&&<form key={settings.data.revision} onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      const discount=String(form.get('maximumDiscountBps')??'');
      void action.run('patch',path,{revision:settings.data?.revision,value:{
        invoicePrefix:supervisor?form.get('invoicePrefix'):value.invoicePrefix,invoicePrint:form.get('invoicePrint'),
        maximumDiscountBps:supervisor?(discount===''?null:Number(discount)):value.maximumDiscountBps,
        maximumRefundMinor:supervisor?(form.get('maximumRefundMinor')||null):value.maximumRefundMinor,
        expiryAlertDays:Number(form.get('expiryAlertDays')),allowOnlineRegistration:form.has('allowOnlineRegistration'),
        notificationChannels:supervisor?Object.fromEntries(channels.map(channel=>[channel,form.has(channel)])):value.notificationChannels,
      }});
    }}><fieldset disabled={action.busy} className="grid gap-4">
      <fieldset disabled={!supervisor} className="grid gap-3 rounded border p-3 sm:grid-cols-3">
        <legend>{t('Superadmin financial settings','সুপার অ্যাডমিনের আর্থিক সেটিংস')}</legend>
        <label>{t('Invoice number prefix','চালান নম্বরের পূর্বাংশ')}<Input name="invoicePrefix" defaultValue={value.invoicePrefix} pattern="[A-Z][A-Z0-9]{0,9}" required/></label>
        <label>{t('Maximum discount (basis points)','সর্বোচ্চ ছাড় (বেসিস পয়েন্ট)')}<Input type="number" min={0} max={10000} name="maximumDiscountBps" defaultValue={value.maximumDiscountBps??''}/></label>
        <label>{t('Maximum refund per request (poisha)','প্রতি অনুরোধে সর্বোচ্চ ফেরত (পয়সা)')}<Input name="maximumRefundMinor" inputMode="numeric" pattern="0|[1-9][0-9]{0,13}" defaultValue={value.maximumRefundMinor??''}/></label>
      </fieldset>
      <p className="text-sm text-muted-foreground">{t('Blank limits keep the existing approval and balance checks. Historical invoices keep their numbers and amounts.','সীমা খালি রাখলে বিদ্যমান অনুমোদন ও বকেয়া যাচাই প্রযোজ্য। পুরোনো চালানের নম্বর ও পরিমাণ অপরিবর্তিত থাকে।')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">{t('Preferred clinic invoice printout','ক্লিনিক চালানের পছন্দের প্রিন্ট')}
          <select name="invoicePrint" className="rounded border bg-background px-3 py-2" defaultValue={value.invoicePrint}><option value="a4">A4</option><option value="thermal">80 mm</option></select></label>
        <label>{t('Expiry alert window (days)','মেয়াদ শেষের সতর্কতার সময় (দিন)')}<Input name="expiryAlertDays" type="number" min={60} max={365} required defaultValue={value.expiryAlertDays}/></label>
      </div>
      <label className="flex gap-2"><input type="checkbox" name="allowOnlineRegistration" defaultChecked={value.allowOnlineRegistration}/>{t('Allow new online shop accounts','নতুন অনলাইন দোকান অ্যাকাউন্ট খুলতে দিন')}</label>
      <fieldset disabled={!supervisor} className="grid gap-2 rounded border p-3">
        <legend>{t('Allow approved providers to use these channels','অনুমোদিত প্রদানকারীর জন্য মাধ্যমগুলো চালু রাখুন')}</legend>
        {channels.map(channel=><label className="flex flex-wrap gap-2" key={channel}>
          <input type="checkbox" name={channel} defaultChecked={value.notificationChannels[channel]}/>
          {({email:t('Email','ইমেইল'),sms:t('SMS','এসএমএস'),whatsapp:t('WhatsApp','হোয়াটসঅ্যাপ')})[channel]}
          <span className="text-sm text-muted-foreground">{settings.data?.deliveryConfigured?.[channel]
            ? t('Delivery provider configured','বার্তা পাঠানোর সেবা কনফিগার করা আছে')
            : t('Delivery unavailable until provider setup is approved','সেবা সেটআপ অনুমোদনের আগ পর্যন্ত বার্তা পাঠানো বন্ধ')}</span>
        </label>)}
      </fieldset>
      <Button type="submit" className="justify-self-start">{t('Save operating policy','কার্যক্রমের নীতি সংরক্ষণ করুন')}</Button>
    </fieldset></form>}
  </Panel>;
}

export function StorageSettings(){
  const t=useText();
  const storage=useWorkspace<{status:'available'|'partial'|'unavailable';retainedBytes:number|null;allowanceBytes:number;warning:number|null;versions:number;checkedAt:string|null}>('/settings/storage');
  const data=storage.data;
  return <Panel title={t('Private object storage','ব্যক্তিগত ফাইল সংরক্ষণ')}>
    {storage.isLoading&&<p role="status">{t('Checking retained versions…','সংরক্ষিত সংস্করণ যাচাই হচ্ছে…')}</p>}
    {(storage.isError||data?.status==='unavailable')&&<p role="status">{t('Bucket totals are unavailable for this environment.','এই পরিবেশে বাকেটের মোট ব্যবহার পাওয়া যাচ্ছে না।')}</p>}
    {data?.retainedBytes!=null&&<dl className="space-y-2">
      <div><dt>{t('Retained storage including old versions','পুরোনো সংস্করণসহ সংরক্ষিত তথ্য')}</dt><dd>{data.retainedBytes.toLocaleString()} / {data.allowanceBytes.toLocaleString()} {t('bytes','বাইট')}</dd></div>
      <div><dt>{t('Versions counted','গণনা করা সংস্করণ')}</dt><dd>{data.versions.toLocaleString()}</dd></div>
      {data.warning&&<div className="text-amber-700" role="alert">{t(`Storage use reached ${data.warning}% of the allowance.`,`সংরক্ষণ ব্যবহার বরাদ্দের ${data.warning}% ছুঁয়েছে।`)}</div>}
      {data.status==='partial'&&<p role="status">{t('This total is a lower bound. Review the provider console for all versions.','এটি ন্যূনতম হিসাব। সব সংস্করণের জন্য প্রদানকারীর কনসোল দেখুন।')}</p>}
    </dl>}
  </Panel>;
}

type Service={id:string;code:string;label:string;price_minor:string;active:boolean};
export function ServicesSettings(){
  const t=useText();
  const command=useCommand();
  const [search,setSearch]=useState('');
  const [page,setPage]=useState(1);
  const [selected,select]=useState('');
  const list=useWorkspace<{items:Service[];hasMore:boolean}>('/settings/services?'+new URLSearchParams({search,page:String(page),limit:'15'}));
  const service=list.data?.items.find(row=>row.id===selected);
  return <Panel title={t('Clinical services and prices','ক্লিনিক্যাল সেবা ও মূল্য')}>
    <details><summary className="cursor-pointer">{t('Add a service','সেবা যোগ করুন')}</summary>
      <FormFields busy={command.busy} submit={t('Add service','সেবা যোগ করুন')} fields={[
        {name:'code',label:t('Service code','সেবা কোড'),required:true},{name:'label',label:t('Service name','সেবার নাম'),required:true},
        {name:'price',label:t('Price in BDT','মূল্য (টাকা)'),required:true},
      ]} run={async(values,form)=>{if(await command.run('post','/services',values))form.reset();}}/>
    </details>
    <Input className="my-3" aria-label={t('Search services','সেবা খুঁজুন')} value={search} onChange={event=>{setSearch(event.target.value);setPage(1);select('');}}/>
    {list.isLoading&&<p role="status">{t('Loading services…','সেবা লোড হচ্ছে…')}</p>}
    {list.isError&&<p role="alert">{t('Could not load services.','সেবা লোড করা যায়নি।')}</p>}
    {list.isSuccess&&!list.data.items.length&&<p>{t('No matching services','কোনো সেবা মেলেনি')}</p>}
    <ul className="grid gap-2">{list.data?.items.map(row=><li key={row.id}><Button variant="outline" type="button" onClick={()=>select(row.id)} aria-pressed={selected===row.id}>
      {row.code} · {row.label} · {moneyMinor(row.price_minor)}{row.active?'':` · ${t('Inactive','নিষ্ক্রিয়')}`}</Button></li>)}</ul>
    <div className="my-3 flex gap-2"><Button type="button" variant="outline" disabled={page===1} onClick={()=>{setPage(page-1);select('');}}>{t('Previous','আগের')}</Button>
      <Button type="button" variant="outline" disabled={!list.data?.hasMore} onClick={()=>{setPage(page+1);select('');}}>{t('Next','পরের')}</Button></div>
    {service&&<FormFields key={`${service.id}:${service.label}:${service.price_minor}:${service.active}`} busy={command.busy}
      submit={t('Save service settings','সেবা সেটিংস সংরক্ষণ করুন')} fields={[
        {name:'label',label:t('Service name','সেবার নাম'),initial:service.label,required:true},
        {name:'price',label:t('Price in BDT','মূল্য (টাকা)'),initial:(BigInt(service.price_minor)/100n).toString()+'.'+(BigInt(service.price_minor)%100n).toString().padStart(2,'0'),required:true},
        {name:'active',label:t('Availability','প্রাপ্যতা'),initial:String(service.active),options:[{value:'true',label:t('Active','সক্রিয়')},{value:'false',label:t('Inactive','নিষ্ক্রিয়')}]},
      ]} run={async values=>{await command.run('patch','/settings/services/'+service.id,{label:values.label,price:values.price,active:values.active==='true',
        expected:{label:service.label,price_minor:service.price_minor,active:service.active}});}}/>}
  </Panel>;
}

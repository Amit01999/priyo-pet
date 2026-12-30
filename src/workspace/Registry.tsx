import PatientContext from './PatientContext';
import {useDeferredValue,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {toast} from 'sonner';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Forms, PrivateFiles } from './files';
import { Panel, Rows, FormFields, useText, useWorkspace, useCommand, type Field, type Row } from './ui';
import { Alerts } from './ClinicalExtras';
import { WorkspaceSections,useWorkspaceSection } from './WorkspaceSections';
import { SharedPhoneRequest, type SharedPhoneReviewData } from './SharedPhoneReviews';

export default function Registry() {
  const {admin}=useAdminAuth();
  const editable=admin?.role==='receptionist';
  const t=useText();
  const sections=[
    {key:'directory',label:t('Client directory','অভিভাবকের তালিকা')},
    {key:'record',label:t('Client and pet profile','অভিভাবক ও পোষা প্রাণীর প্রোফাইল')},
    ...(editable?[{key:'registration',label:t('Registration','নিবন্ধন')}]:[]),
  ];
  const section=useWorkspaceSection(sections);
  const profiles=[
    {key:'overview',label:t('Overview','সারসংক্ষেপ')},{key:'pets',label:t('Pets','পোষা প্রাণী')},
    {key:'appointments',label:t('Appointments','অ্যাপয়েন্টমেন্ট')},
    ...(editable?[{key:'documents',label:t('Documents and consent','নথি ও সম্মতি')},
      {key:'manage',label:t('Edit and review','সম্পাদনা ও পর্যালোচনা')}]:[]),
  ];
  const profile=useWorkspaceSection(profiles,'profile');
  const [params,setParams]=useSearchParams();
  const selected=params.get('client')??'';
  const petId=params.get('pet')??'';
  const samePhoneAs=params.get('samePhoneAs')??'';
  const [search,setSearch]=useState('');
  const term=useDeferredValue(search);
  const [page,setPage]=useState(1);
  const [appointmentPage,setAppointmentPage]=useState(1);
  const [editingPet,setEditingPet]=useState(false);
  const [mergeSearch,setMergeSearch]=useState('');
  const command=useCommand();
  const preferences=useWorkspace<{deniedAreas:string[]}>('/preferences');
  const listing=useWorkspace<{data:Row[];total:number;limit:number}>(section.current==='directory'?
    '/clients?'+new URLSearchParams({search:term,page:String(page),...(samePhoneAs?{samePhoneAs}:{})}):null);
  const detail=useWorkspace<{client:Row;pets:Row[];summary:Row;consent:Row[]}>(selected&&section.current==='record'?'/clients/'+encodeURIComponent(selected):null);
  const mergeTargets=useWorkspace<{data:Row[]}>(editable&&selected&&mergeSearch.trim().length>=2?
    '/clients?'+new URLSearchParams({search:mergeSearch,limit:'25'}):null);
  const client=detail.data?.client;
  const inRegistration=section.current==='registration';
  const phoneReviews=useWorkspace<SharedPhoneReviewData>(!editable?null:inRegistration?'/shared-phone-reviews?registration=1&limit=100':
    selected&&section.current==='record'&&profile.current==='manage'?'/shared-phone-reviews?targetId='+encodeURIComponent(selected)+'&limit=100':null,true);
  const phoneApprovalField:Field[]=(phoneReviews.data?.canApprove?phoneReviews.data.items:[])
    .filter(row=>row.status==='approved').length?[{
      name:'phoneApprovalId',label:t('Approved shared mobile assignment','একই মোবাইল নম্বর ব্যবহারের অনুমোদন'),
      options:(phoneReviews.data?.items??[]).filter(row=>row.status==='approved')
        .map(row=>({value:String(row.id),label:row.applicant_name+' · '+row.phone})),
    }]:[];
  const pet=detail.data?.pets.find(p=>p.id===petId);
  const appointments=useWorkspace<Row[]>(selected&&section.current==='record'&&profile.current==='appointments'&&
    preferences.data&&!preferences.data.deniedAreas.includes('clinical')?
    '/clients/'+encodeURIComponent(selected)+'/appointments?page='+appointmentPage:null,true);
  function openClient(id:string,pet?:string) {
    setAppointmentPage(1);setEditingPet(false);setMergeSearch('');
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      next.set('section','record');
      next.set('client',id);
      if(pet){next.set('pet',pet);next.set('profile','pets');}else{next.delete('pet');next.delete('profile');}
      return next;
    });
  }
  function linkFor(view:string,tab:string,pet?:string) {
    return '?'+new URLSearchParams({view,section:tab,client:selected,...(pet?{pet}:{})});
  }
  function filterBySharedPhone(id?:string) {
    setSearch('');setPage(1);
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      next.set('section','directory');
      if(id)next.set('samePhoneAs',id);
      else next.delete('samePhoneAs');
      return next;
    });
  }
  const personFields=(person?:Row):Field[]=>[
    {name:'name',label:t('Client name','অভিভাবকের নাম'),required:true,initial:String(person?.name??'')},
    {name:'phone',label:t('Mobile','মোবাইল'),required:true,type:'tel',initial:String(person?.phone??'')},
    {name:'whatsappPhone',label:t('Separate WhatsApp number (optional)','আলাদা হোয়াটসঅ্যাপ নম্বর (ঐচ্ছিক)'),type:'tel',
      initial:String(person?.whatsapp_phone??'')},
    {name:'email',label:t('Email','ইমেইল'),type:'email',initial:String(person?.email??'')},
    {name:'address',label:t('Address','ঠিকানা'),initial:String(person?.address??'')},
    {name:'notes',label:t('Client notes','অভিভাবকের নোট'),type:'memo',initial:String(person?.notes??'')},
    {name:'locale',label:t('Preferred language','পছন্দের ভাষা'),initial:String(person?.locale??'bn-BD'),required:true,
      options:[{value:'bn-BD',label:'বাংলা'},{value:'en-BD',label:'English'}]},
  ];
  const petFields=(row?:Row):Field[]=>[
    {name:'name',label:t('Pet name','পোষা প্রাণীর নাম'),required:true,initial:String(row?.name??'')},
    {name:'species',label:t('Species','প্রজাতি'),required:true,initial:String(row?.species??'')},
    {name:'breed',label:t('Breed','জাত'),initial:String(row?.breed??'')},
    {name:'color',label:t('Color','রং'),initial:String(row?.color??'')},
    {name:'microchip',label:t('Microchip number','মাইক্রোচিপ নম্বর'),initial:String(row?.microchip??'')},
    {name:'birthDate',label:t('Date of birth','জন্ম তারিখ'),type:'date',initial:String(row?.birth_date??'')},
    {name:'sex',label:t('Sex','লিঙ্গ'),initial:String(row?.sex??'unknown'),required:true,
      options:[{value:'female',label:t('Female','স্ত্রী')},{value:'male',label:t('Male','পুরুষ')},{value:'unknown',label:t('Unknown','অজানা')}]},
    {name:'notes',label:t('Intake notes','নিবন্ধনের নোট'),initial:String(row?.notes??'')},
  ];
  function petDetails(values:Record<string,string>) {
    return { ...values,breed:values.breed||undefined,birthDate:values.birthDate||undefined };
  }
  const petIntakeFields:Field[]=[...petFields(),{name:'intakeWarning',type:'memo',
    label:t('Guardian-reported concern for clinical review','অভিভাবকের জানানো সমস্যা চিকিৎসকের পর্যালোচনার জন্য')}];
  const firstPet=petIntakeFields.map(field=>({...field,name:'pet.'+field.name,required:false}));
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {section.current==='directory'&&<Panel title={t('Clients and pets','অভিভাবক ও পোষা প্রাণী')}>
      {samePhoneAs&&<div className="mb-3 flex flex-wrap items-center gap-3">
        <p role="status">{t('Showing active records with the same phone number.','একই ফোন নম্বরের সক্রিয় রেকর্ড দেখানো হচ্ছে।')}</p>
        <Button size="sm" variant="outline" onClick={()=>filterBySharedPhone()}>{t('Clear shared-phone filter','একই ফোন নম্বরের ফিল্টার সরান')}</Button>
      </div>}
      <Input className="mb-4" placeholder={t('Search by client, phone or pet name','নাম, ফোন বা পোষা প্রাণী দিয়ে খুঁজুন')}
        aria-label={t('Search by client, phone or pet name','নাম, ফোন বা পোষা প্রাণী দিয়ে খুঁজুন')}
        value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} />
      <Rows rows={listing.data?.data??[]} loading={listing.isLoading} error={listing.isError} columns={[
        {field:'name',label:t('Client','অভিভাবক')},{field:'phone',label:t('Mobile','মোবাইল')},{field:'email',label:t('Email','ইমেইল')}]}
        action={row=><Button variant="outline" size="sm" onClick={()=>openClient(String(row.id))}>{t('Open','খুলুন')}</Button>} />
      <div className="my-3 flex justify-between"><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <span>{page}</span><Button size="sm" variant="outline" disabled={page*(listing.data?.limit??25)>=(listing.data?.total??0)} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button></div>
    </Panel>}
    {section.current==='registration'&&<Panel title={t('Register a client','অভিভাবক নিবন্ধন')}>
      <p className="workspace-panel-note mb-3">{t('To register a pet in the same step, enter the pet name and species.',
        'একই ধাপে পোষা প্রাণী নিবন্ধন করতে তার নাম ও প্রজাতি লিখুন।')}</p>
      <FormFields fields={[...personFields(),...phoneApprovalField,...firstPet]} busy={command.busy} submit={t('Register client','নিবন্ধন করুন')}
        run={async (values,form)=>{
          const person=Object.fromEntries(Object.entries(values).filter(([field])=>!field.startsWith('pet.')));
          const pet=Object.fromEntries(firstPet.map(field=>[field.name.slice(4),values[field.name].trim()]));
          const hasPet=Object.entries(pet).some(([field,value])=>field!=='sex'&&Boolean(value));
          if(hasPet&&!(pet.name&&pet.species)){toast.error(t('Enter both pet name and species','নাম ও প্রজাতি দুটোই লিখুন'));return;}
          const saved=await command.run<{id:string;duplicatePhone:boolean;pet?:{id:string}}>('post','/clients',
            {...person,phoneApprovalId:person.phoneApprovalId||undefined,pet:hasPet?petDetails({...pet,sex:pet.sex||'unknown'}):undefined});
          if(saved){openClient(saved.id,saved.pet?.id);form.reset();
            if(saved.duplicatePhone) toast.warning(t('This phone is already in use. Review the separate records.','এই ফোন নম্বর আগে ব্যবহৃত হয়েছে। রেকর্ডগুলো পর্যালোচনা করুন।'));}
        }} />
      <SharedPhoneRequest queue={phoneReviews}/>
    </Panel>}
    {section.current==='record'&&!selected&&<Panel title={t('Client record','অভিভাবকের রেকর্ড')}>
      <Button variant="outline" onClick={()=>section.select('directory')}>{t('Choose a client from the directory','তালিকা থেকে অভিভাবক নির্বাচন করুন')}</Button>
    </Panel>}
    {section.current==='record'&&selected&&<Panel title={String(client?.name??t('Client record','অভিভাবকের রেকর্ড'))}>
      {detail.isLoading&&<p role="status">{t('Loading client record…','অভিভাবকের রেকর্ড লোড হচ্ছে…')}</p>}
      {detail.isError && <p role="alert">{t('Could not load the client record','রেকর্ড লোড করা যায়নি')}</p>}
      {client && <>
        <div className="mb-4 flex flex-wrap gap-2">
          {editable&&preferences.data&&!preferences.data.deniedAreas.includes('clinical')&&
            <Button asChild size="sm" variant="outline"><Link to={linkFor('calendar','booking',petId)}>{t('Book appointment','অ্যাপয়েন্টমেন্ট নিন')}</Link></Button>}
          {preferences.data&&!preferences.data.deniedAreas.includes('billing')&&<>
            <Button asChild size="sm" variant="outline"><Link to={linkFor('billing','invoices')}>{t('View invoices','চালান দেখুন')}</Link></Button>
            {editable&&<Button asChild size="sm" variant="outline"><Link to={linkFor('billing','pos')}>{t('Create draft invoice','খসড়া চালান তৈরি করুন')}</Link></Button>}
          </>}
        </div>
        <WorkspaceSections sections={profiles} {...profile}/>
        {profile.current==='overview'&&<>
          {client.shared_phone&&<div className="mb-4 flex flex-wrap items-center gap-3 rounded border px-3 py-2">
            <p>{t('This phone is shared by multiple active client records.','এই ফোন নম্বর একাধিক সক্রিয় অভিভাবকের রেকর্ডে রয়েছে।')}</p>
            <Button size="sm" variant="outline" onClick={()=>filterBySharedPhone(selected)}>{t('Review matching records','মিলে যাওয়া রেকর্ড দেখুন')}</Button>
          </div>}
          <dl className="workspace-profile-summary mb-4">
            {[[t('Phone','ফোন'),client.phone],[t('WhatsApp','হোয়াটসঅ্যাপ'),client.whatsapp_phone??client.phone],
              [t('Email','ইমেইল'),client.email],[t('Address','ঠিকানা'),client.address],
              [t('Preferred language','পছন্দের ভাষা'),client.locale==='bn-BD'?'বাংলা':'English'],
              [t('Registered pets','নিবন্ধিত পোষা প্রাণী'),detail.data?.pets.length]].map(([label,value])=>
              <div key={String(label)}><dt>{label}</dt><dd>{value??'?'}</dd></div>)}
          </dl>
          {client.notes&&<div className="mb-4">
            <h3 className="font-semibold">{t('Client notes','অভিভাবকের নোট')}</h3>
            <p className="whitespace-pre-wrap break-words">{client.notes}</p>
          </div>}
          {editable&&<Button size="sm" variant="outline" className="mb-3" onClick={()=>profile.select('manage')}>
            {t('Edit contact details','যোগাযোগের তথ্য সম্পাদনা')}</Button>}
          <Rows rows={detail.data?.summary?[detail.data.summary]:[]} columns={[
          {field:'outstanding_minor',label:t('Outstanding on issued invoices','ইস্যু করা চালানের বকেয়া'),type:'money'},
          {field:'last_visit',label:t('Last completed visit','সর্বশেষ সম্পন্ন পরামর্শ'),type:'date'},
        ]}/></>}
        {profile.current==='appointments'&&(preferences.data?.deniedAreas.includes('clinical')?
          <p>{t('Appointment access is restricted for this account.','এই অ্যাকাউন্টের অ্যাপয়েন্টমেন্ট দেখার অনুমতি নেই।')}</p>:
          <><Rows rows={appointments.data??[]} loading={appointments.isLoading||preferences.isLoading} error={appointments.isError||preferences.isError}
            columns={[{field:'starts_at',type:'dateTime',label:t('Time','সময়')},{field:'pet',label:t('Pet','পোষা প্রাণী')},
              {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'status',type:'state',label:t('Status','অবস্থা')}]}/>
            {(appointmentPage>1||(appointments.data?.length??0)>=25)&&<div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={appointmentPage===1} onClick={()=>setAppointmentPage(appointmentPage-1)}>{t('Previous','আগের পাতা')}</Button>
              <Button size="sm" variant="outline" disabled={(appointments.data?.length??0)<25} onClick={()=>setAppointmentPage(appointmentPage+1)}>{t('Next','পরের পাতা')}</Button>
            </div>}</>)}
        {editable&&profile.current==='manage' && <><FormFields key={'client:'+client.id+':'+client.revision} fields={[...personFields(client),...phoneApprovalField]} busy={command.busy}
          submit={t('Save contact details','যোগাযোগের তথ্য সংরক্ষণ করুন')}
          run={async values=>{
            const saved=await command.run<{duplicatePhone:boolean}>('patch','/clients/'+selected,{...values,
              phoneApprovalId:values.phoneApprovalId||undefined,revision:client.revision});
            if(saved?.duplicatePhone)toast.warning(t('This phone is shared. Review the separate records.',
              'এই ফোন নম্বর একাধিক রেকর্ডে ব্যবহৃত হচ্ছে। রেকর্ডগুলো পর্যালোচনা করুন।'));
          }} /><SharedPhoneRequest client={client} queue={phoneReviews}/></>}
        {profile.current==='pets'&&<><Rows rows={detail.data?.pets??[]} columns={[{field:'name',label:t('Pet','পোষা প্রাণী')},{field:'species',label:t('Species','প্রজাতি')},
          {field:'breed',label:t('Breed','জাত')},{field:'birth_date',type:'date',label:t('Birth date','জন্ম তারিখ')}]} action={row=>
          <Button variant="outline" size="sm" onClick={()=>openClient(selected,String(row.id))}>{t('Profile','প্রোফাইল')}</Button>} />
        {editable && <details className="mt-4"><summary className="mb-3 cursor-pointer">{t('Add a pet','পোষা প্রাণী যোগ করুন')}</summary>
          <FormFields fields={petIntakeFields} busy={command.busy} submit={t('Add pet','পোষা প্রাণী যোগ করুন')} run={async (values,form)=>{
            const saved=await command.run<{id:string}>('post','/clients/'+selected+'/pets',petDetails(values));if(saved){openClient(selected,saved.id);form.reset();}
          }} />
        </details>}</>}
        {editable&&profile.current==='documents' && <><Rows rows={(detail.data?.consent??[]).map(row=>({...row,id:row.channel+'-'+row.purpose}))} columns={[
          {field:'channel',label:t('Consent channel','সম্মতির মাধ্যম')},
          {field:'purpose',label:t('Purpose','উদ্দেশ্য')},
          {field:'allowed',type:'state',label:t('Consent','সম্মতি')},
          {field:'recorded_at',type:'date',label:t('Recorded on','সংরক্ষণের তারিখ')},
        ]}/><Forms clientId={selected} /></>}
        {editable&&profile.current==='manage'&&<details className="mt-4"><summary className="mb-3 cursor-pointer">{t('Request a duplicate-record review','সদৃশ রেকর্ড পর্যালোচনার আবেদন')}</summary>
          <Input value={mergeSearch} onChange={e=>setMergeSearch(e.target.value)}
            placeholder={t('Find the record to retain','যে রেকর্ডটি রাখবেন সেটি খুঁজুন')}/>
          <FormFields key={selected} busy={command.busy} submit={t('Request independent review','স্বতন্ত্র পর্যালোচনার আবেদন করুন')} fields={[
            {name:'targetId',label:t('Client record to retain','যে অভিভাবকের রেকর্ডটি থাকবে'),required:true,
              options:(mergeTargets.data?.data??[]).filter(row=>row.id!==selected).map(row=>({value:String(row.id),label:row.name+' · '+row.phone}))},
            {name:'reason',label:t('Evidence for review','পর্যালোচনার প্রমাণ'),required:true,type:'memo'},
            {name:'evidenceChecked',label:t('Identity evidence reviewed','পরিচয়ের প্রমাণ পর্যালোচনা করা হয়েছে'),required:true,
              options:[{value:'yes',label:t('I reviewed the identity evidence','আমি পরিচয়ের প্রমাণ পর্যালোচনা করেছি')}]},
          ]} run={async ({targetId,reason,evidenceChecked},form)=>{if(await command.run('post','/clients/'+selected+'/merge-review',
            {targetId,reason,evidenceChecked:evidenceChecked==='yes'})){
            setMergeSearch('');form.reset();
          }}}/>
        </details>}
      </>}
    </Panel>}
    {pet&&profile.current==='pets'&&<Panel title={t('Pet profile','পোষা প্রাণীর প্রোফাইল')}>
      <PatientContext pet={{...pet,guardian:client?.name}}/>
      <dl className="workspace-profile-summary mb-4">
        <div><dt>{t('Color','রং')}</dt><dd>{pet.color??'—'}</dd></div>
        <div><dt>{t('Microchip number','মাইক্রোচিপ নম্বর')}</dt><dd>{pet.microchip??'—'}</dd></div>
        <div><dt>{t('Intake notes','নিবন্ধনের নোট')}</dt><dd className="whitespace-pre-wrap">{pet.notes||'—'}</dd></div>
      </dl>
      {editable && <Alerts petId={petId} />}
      {editable&&<Button size="sm" variant="outline" className="mb-3" onClick={()=>setEditingPet(!editingPet)}>
        {editingPet?t('Close edit form','সম্পাদনা বন্ধ করুন'):t('Edit pet details','পোষা প্রাণীর তথ্য সম্পাদনা')}</Button>}
      {editable&&editingPet&&<FormFields key={'pet:'+pet.id+':'+pet.revision} fields={petFields(pet)} busy={command.busy} submit={t('Save pet','পোষা প্রাণীর তথ্য সংরক্ষণ করুন')}
        run={async values=>{if(await command.run('patch','/pets/'+petId,{...petDetails(values),revision:pet.revision}))setEditingPet(false);}} />}
      {editable && <PrivateFiles base={'/pets/'+petId} photo />}
    </Panel>}
  </>;
}

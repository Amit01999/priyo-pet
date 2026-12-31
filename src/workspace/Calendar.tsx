import ScheduleBoard, { CalendarControls, offsetDay, type CalendarMode } from './ScheduleBoard';
import {useEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api/client';
import PatientContext from './PatientContext';
import { PrivateFiles } from './files';
import { Alerts, ConsentForms, PreventiveSettings } from './ClinicalExtras';
import PrescribingTools, { DoctorSignatureSettings, type DoctorSignature, type DoseSelection } from './Prescribing';
import { DocumentDelivery } from './DocumentDelivery';
import { WorkspaceSections, useWorkspaceSection } from './WorkspaceSections';
import { useLocale } from './ui';
import { Panel, Rows, FormFields, dateInDhaka, dhakaToday, download, useText, useWorkspace, useCommand, type Row } from './ui';

function Visit({id,onBack}:{id:string;onBack:()=>void}) {
  const t=useText();
  const locale=useLocale();
  const sections=[
    {key:'consultation',label:t('Consultation','পরামর্শ')},
    {key:'history',label:t('Medical history','চিকিৎসার ইতিহাস')},
    {key:'documents',label:t('Files and consent','নথি ও সম্মতি')},
    {key:'prescriptions',label:t('Prescriptions','প্রেসক্রিপশন')},
  ];
  const section=useWorkspaceSection(sections,'visitSection');
  const data=useWorkspace<{visit:Row;preventiveHistory:Row[];weights:Row[];addenda:Row[];history:Row[]}>('/visits/'+id);
  const rx=useWorkspace<Row[]>('/visits/'+id+'/prescriptions');
  const regimens=useWorkspace<Row[]>('/preventive/regimens');
  const command=useCommand();
  const record=data.data?.visit;
  const [historyPage,setHistoryPage]=useState(1);
  const history=useWorkspace<Row[]>(section.current==='history'?'/visits/'+id+'/history?page='+historyPage:null);
  const [itemCount,setItemCount]=useState(1);
  const [targetLine,setTargetLine]=useState(0);
  const [catalogueLines,setCatalogueLines]=useState<Record<number,Row>>({});
  const [medicineSearch,setMedicineSearch]=useState('');
  const [pdfId,setPdfId]=useState('');
  const [pdf,setPdf]=useState({url:'',error:false});
  const medicines=useWorkspace<Row[]>(section.current==='prescriptions'&&medicineSearch.trim().length>=2?
    '/medicines?limit=25&search='+encodeURIComponent(medicineSearch.trim()):null);
  useEffect(()=>{
    if(!pdfId)return;
    const controller=new AbortController();
    let url='';
    api.get<Blob>('/workspace/prescriptions/'+pdfId+'/pdf',{responseType:'blob',signal:controller.signal})
      .then(response=>{if(!controller.signal.aborted){url=URL.createObjectURL(response.data);setPdf({url,error:false});}})
      .catch(()=>{if(!controller.signal.aborted)setPdf({url:'',error:true});});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[pdfId]);
  const [dose,setDose]=useState<DoseSelection|null>(null);
  const [useDose,setUseDose]=useState(false);
  const [template,setTemplate]=useState(false);
  const [versionId,setVersionId]=useState('');
  const signature=useWorkspace<DoctorSignature>(section.current==='prescriptions'?'/doctor-signature':null);
  const [applySignature,setApplySignature]=useState<{prescription:string;signature:string}>();
  const [dirty,setDirty]=useState(false);
  useEffect(()=>{
    if(!dirty)return;
    const beforeUnload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',beforeUnload);
    return()=>window.removeEventListener('beforeunload',beforeUnload);
  },[dirty]);
  const version=useWorkspace<Row&{items:Row[]}>(versionId?'/prescriptions/'+versionId:null);
  const fields=[
    {name:'medicine',label:t('Medicine','ওষুধ')},{name:'strength',label:t('Strength','মাত্রাশক্তি')},
    {name:'dose',label:t('Prescriber-entered dose','চিকিৎসকের নির্ধারিত মাত্রা')},
    {name:'frequency',label:t('Frequency','ব্যবহারের হার')},{name:'duration',label:t('Duration','সময়কাল')},
    {name:'instructions',label:t('Instructions','নির্দেশনা')},
  ];
  const back=<Button variant="outline" size="sm" onClick={()=>{
    if(!dirty||window.confirm(t('Leave this visit without saving your edits?','সম্পাদনা সংরক্ষণ না করে পরামর্শ থেকে বের হবেন?')))onBack();
  }}>{t('Back to calendar','ক্যালেন্ডারে ফিরুন')}</Button>;
  if(data.isLoading) return <Panel title={t('Consultation','পরামর্শ')}>{back} <span role="status">{t('Loading…','লোড হচ্ছে…')}</span></Panel>;
  if(!record) return <Panel title={t('Consultation','পরামর্শ')}>{back}<p role="alert">{t('The visit is unavailable.','পরামর্শ রেকর্ড পাওয়া যায়নি।')}</p></Panel>;
  return <>
  <div className="workspace-patient-context">
    <PatientContext pet={record} weight={data.data?.weights[0]} previous={data.data?.history.find(row=>row.id!==record.id)}/>
    <span className="workspace-status" data-tone={record.finalized_at?'positive':'info'}>{record.finalized_at?
      t('Finalized visit','চূড়ান্ত পরামর্শ'):t('Consultation in progress','পরামর্শ চলছে')}</span>
    {back}
  </div>
  <Alerts petId={String(record.pet_id)} clinical />
  <WorkspaceSections sections={sections} {...section}/>
  <Panel title={sections.find(item=>item.key===section.current)?.label??t('Consultation','পরামর্শ')}>
    <div className="space-y-5">
      <div className="space-y-5" hidden={section.current!=='consultation'}>
      {record.reason&&<p className="workspace-panel-note"><strong>{t('Reason for visit','আসার কারণ')} · </strong>{record.reason}</p>}
      {record.finalized_at ? <>
        <dl className="workspace-detail-list">
          {[[t('Symptoms','উপসর্গ'),record.symptoms],[t('Diagnosis','রোগনির্ণয়'),record.diagnosis],
            [t('Clinical notes','ক্লিনিক্যাল নোট'),record.notes]].map(([label,value])=><div key={String(label)}>
              <dt>{label}</dt><dd className="whitespace-pre-wrap">{value||'—'}</dd>
            </div>)}
        </dl>
        <FormFields busy={command.busy} fields={[{name:'body',label:t('Clinical addendum','পরবর্তী ক্লিনিক্যাল নোট'),type:'memo',required:true}]}
          submit={t('Add note','নোট যোগ করুন')} run={async (values,form)=>{if(await command.run('post','/visits/'+id+'/addenda',values)) form.reset();}} />
        <Rows rows={data.data?.addenda??[]} columns={[{field:'body',label:t('Addendum','পরবর্তী নোট')},{field:'occurred_at',type:'date',label:t('Date','তারিখ')}]} /></>
        : <>
          <FormFields key={String(record.revision)} busy={command.busy} onEdit={()=>setDirty(true)} submit={t('Save consultation','পরামর্শ সংরক্ষণ করুন')} fields={[
            {name:'symptoms',label:t('Symptoms','উপসর্গ'),type:'memo',initial:String(record.symptoms??'')},
            {name:'diagnosis',label:t('Diagnosis','রোগনির্ণয়'),type:'memo',initial:String(record.diagnosis??'')},
            {name:'notes',label:t('Clinical notes','ক্লিনিক্যাল নোট'),type:'memo',initial:String(record.notes??'')},
            {name:'finalize',label:t('Save as','সংরক্ষণের ধরন'),initial:'false',options:[{value:'false',label:t('Draft','খসড়া')},{value:'true',label:t('Finalized','চূড়ান্ত')}]},
          ]} run={async values=>{
            if(values.finalize==='true'&&!window.confirm(t('Finalize this consultation? Later changes must be added as notes.',
              'পরামর্শটি চূড়ান্ত করবেন? পরবর্তী তথ্য নোট হিসেবে যোগ করতে হবে।')))return;
            if(await command.run('patch','/visits/'+id,{...values,revision:record.revision,finalize:values.finalize==='true'}))setDirty(false);
          }} />
          <details><summary className="mb-3 cursor-pointer">{t('Record measurement','পরিমাপ যোগ করুন')}</summary>
            <FormFields fields={[{name:'weight',label:t('Weight in kg','ওজন কেজিতে'),required:true},
              {name:'temperature',label:t('Temperature in °C','তাপমাত্রা °C')}]} busy={command.busy} submit={t('Save measurement','পরিমাপ সংরক্ষণ করুন')}
              run={async (values,form)=>{if(await command.run('post','/visits/'+id+'/measurements',
                {...values,temperature:values.temperature||undefined})) form.reset();}} /></details>
          <details><summary className="mb-3 cursor-pointer">{t('Preventive care','প্রতিরোধমূলক চিকিৎসা')}</summary>
            <FormFields busy={command.busy} submit={t('Record preventive care','রেকর্ড করুন')} fields={[
              {name:'category',label:t('Category','বিভাগ'),required:true,options:[
                {value:'vaccination',label:t('Vaccination','টিকাদান')},{value:'deworming',label:t('Deworming','কৃমিনাশক')},
                {value:'checkup',label:t('Checkup','স্বাস্থ্য পরীক্ষা')},{value:'follow_up',label:t('Follow-up','ফলো-আপ')}]},
              {name:'label',label:t('Name','নাম'),required:true},{name:'lot',label:t('Lot reference','ব্যাচ নম্বর')},
              {name:'regimenId',label:t('Approved regimen','অনুমোদিত চিকিৎসাসূচি'),
                options:(regimens.data??[]).map(row=>({value:String(row.id),label:String(row.name)}))},
              {name:'administeredOn',label:t('Administered','প্রদানের তারিখ'),type:'date'},{name:'dueOn',label:t('Next due','পরবর্তী তারিখ'),type:'date'},
              {name:'note',label:t('Notes','নোট')},
            ]} run={async (values,form)=>{
              if(await command.run('post','/visits/'+id+'/preventive',
                {...values,lot:values.lot||undefined,regimenId:values.regimenId||undefined,dueOn:values.dueOn||undefined,administeredOn:values.administeredOn||undefined})) form.reset();
            }} /></details>
        </>}
      </div>
      {section.current==='history'&&<div className="space-y-5">
      {!!data.data?.weights.length && <div className="h-48 w-full" aria-label={t('Pet weight trend in kilograms','পোষা প্রাণীর ওজনের পরিবর্তন')}>
        <ResponsiveContainer><LineChart data={[...data.data.weights].reverse().map(item=>({
          weight:Number(item.weight_kg),date:new Intl.DateTimeFormat(locale,{timeZone:'Asia/Dhaka',month:'short',day:'numeric'})
            .format(new Date(String(item.measured_at))),
        }))}><XAxis dataKey="date"/><YAxis unit=" kg" domain={['auto','auto']}/><Tooltip/>
          <Line type="linear" dataKey="weight" name={t('Weight','ওজন')} stroke="#28563b" strokeWidth={2} isAnimationActive={false}/>
        </LineChart></ResponsiveContainer>
      </div>}
      <Rows rows={data.data?.weights??[]} columns={[{field:'weight_kg',label:t('Weight (kg)','ওজন (কেজি)')},
        {field:'temperature_c',label:t('Temperature (°C)','তাপমাত্রা (°C)')},{field:'measured_at',type:'date',label:t('Date','তারিখ')}]} />
      <h3 className="font-semibold">{t('Completed consultations under your care','আপনার তত্ত্বাবধানে সম্পন্ন পরামর্শ')}</h3>
      <Rows rows={history.data??[]} loading={history.isLoading} error={history.isError} columns={[
        {field:'finalized_at',type:'date',label:t('Consultation date','পরামর্শের তারিখ')},
        {field:'diagnosis',label:t('Diagnosis','রোগনির্ণয়')},
        {field:'prescriptions',type:'number',label:t('Issued prescriptions','ইস্যু করা প্রেসক্রিপশন')},
        {field:'files',type:'number',label:t('Attachments','সংযুক্তি')},
      ]} action={row=><Button asChild variant="outline" size="sm"><Link to={'?view=calendar&section=queue&visit='+row.id}>
        {t('Open visit','পরামর্শ খুলুন')}</Link></Button>}/>
      {(historyPage>1||(history.data?.length??0)>=25)&&<div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={historyPage<=1} onClick={()=>setHistoryPage(historyPage-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
        <Button size="sm" variant="outline" disabled={(history.data?.length??0)<25} onClick={()=>setHistoryPage(historyPage+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
      </div>}
      <h3 className="font-semibold">{t('Preventive care history','প্রতিরোধমূলক চিকিৎসার ইতিহাস')}</h3>
      <Rows rows={data.data?.preventiveHistory??[]} columns={[{field:'category',type:'state',label:t('Care','চিকিৎসা')},{field:'label',label:t('Name','নাম')},
        {field:'administered_on',type:'date',label:t('Recorded care date','চিকিৎসার তারিখ')},{field:'due_on',type:'date',label:t('Due','পরবর্তী তারিখ')},
        {field:'lot_reference',label:t('Batch','ব্যাচ')},{field:'recorded_by',label:t('Clinician','চিকিৎসক')},
        {field:'note',label:t('Notes','নোট')}]} />
      </div>}
      {section.current==='documents'&&<>
      <PrivateFiles base={'/visits/'+id} />
      <ConsentForms visit={id}/>
      </>}
      <div className="space-y-5" hidden={section.current!=='prescriptions'}>
      <PrescribingTools visit={id} measurements={data.data?.weights??[]} chooseDose={result=>{setDose(result);setUseDose(false);}}/>
      <h3 className="font-semibold">{t('Prescription versions','প্রেসক্রিপশনের সংস্করণ')}</h3>
      <Rows rows={rx.data??[]} loading={rx.isLoading} error={rx.isError}
        columns={[{field:'version',label:t('Version','সংস্করণ')},{field:'issued_at',label:t('Issued','ইস্যু করা হয়েছে'),type:'date'}]}
        action={row=><div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="outline" onClick={()=>setVersionId(String(row.id))}>{t('Review items','ওষুধের তালিকা দেখুন')}</Button>
          {row.issued_at&&<><Button onClick={()=>{setPdf({url:'',error:false});setPdfId(String(row.id));}} size="sm" variant="outline">
            {t('Preview PDF','পিডিএফ দেখুন')}</Button>
            <Button onClick={()=>download('/prescriptions/'+row.id+'/pdf','prescription.pdf')} size="sm" variant="outline">{t('Download PDF','পিডিএফ ডাউনলোড')}</Button></>}
        </div>} />
      <Dialog open={Boolean(pdfId)} onOpenChange={open=>{if(!open){setPdfId('');setPdf({url:'',error:false});}}}>
        <DialogContent className="max-w-4xl"><DialogHeader><DialogTitle>{t('Issued prescription','ইস্যু করা প্রেসক্রিপশন')}</DialogTitle></DialogHeader>
          {pdf.error?<p role="alert">{t('Could not load the PDF.','পিডিএফ লোড করা যায়নি।')}</p>:
            pdf.url?<iframe className="h-[65dvh] w-full" title={t('Prescription PDF','প্রেসক্রিপশন পিডিএফ')} src={pdf.url}/>:
            <p role="status">{t('Loading PDF…','পিডিএফ লোড হচ্ছে…')}</p>}
        </DialogContent>
      </Dialog>
      {versionId&&<div className="rounded-lg border p-4">
        <h4 className="mb-2 font-semibold">{t('Selected prescription','নির্বাচিত প্রেসক্রিপশন')}</h4>
        <Rows rows={version.data?.items??[]} loading={version.isLoading} error={version.isError} columns={[
          {field:'medicine',label:t('Medicine','ওষুধ')},{field:'strength',label:t('Strength','মাত্রাশক্তি')},
          {field:'dose',label:t('Dose','মাত্রা')},{field:'frequency',label:t('Frequency','ব্যবহারের হার')},
          {field:'duration',label:t('Duration','সময়কাল')},{field:'instructions',label:t('Instructions','নির্দেশনা')},
        ]}/>
        {version.data&&<p className="my-2 whitespace-pre-wrap">{version.data.directions}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={()=>setVersionId('')}>{t('Close','বন্ধ করুন')}</Button>
          {version.data?.issued_at&&<DocumentDelivery path={'/prescriptions/'+versionId}/>}
          {version.data&&!version.data.issued_at&&rx.data?.[0]?.id===versionId&&<>
            {signature.data?.signature&&<label className="flex items-center gap-2 text-sm"><input type="checkbox"
              checked={applySignature?.prescription===versionId&&applySignature?.signature===signature.data.signature.id}
              onChange={event=>setApplySignature(event.target.checked&&signature.data?.signature?
                {prescription:versionId,signature:signature.data.signature.id}:undefined)}/>
              {t('Attach my saved signature','আমার সংরক্ষিত স্বাক্ষর যুক্ত করুন')}</label>}
            <Button size="sm" disabled={command.busy} onClick={()=>{if(window.confirm(t('Issue this reviewed prescription?','পর্যালোচিত প্রেসক্রিপশনটি ইস্যু করবেন?')))
              void command.run('post','/prescriptions/'+versionId+'/issue',{confirmed:true,
                signatureId:applySignature?.prescription===versionId?applySignature.signature:undefined});}}>{t('Issue','ইস্যু করুন')}</Button>
          </>}
        </div>
      </div>}
      <DoctorSignatureSettings/>
      <details><summary className="mb-3 cursor-pointer">{t('Create prescription version','প্রেসক্রিপশন তৈরি করুন')}</summary>
        <label className="mb-3 block"><input type="checkbox" checked={template} onChange={e=>{setTemplate(e.target.checked);setUseDose(false);}}/> {t('Save as a reusable template','পুনর্ব্যবহারযোগ্য টেমপ্লেট হিসেবে সংরক্ষণ করুন')}</label>
        {!template&&dose&&<label className="mb-3 block"><input type="checkbox" checked={useDose} onChange={e=>setUseDose(e.target.checked)}/> {t('Use the explicitly reviewed dose on the first line','প্রথম লাইনে পর্যালোচিত মাত্রা ব্যবহার করুন')} · {dose.name} · {dose.amount} mg</label>}
        <label className="mb-3 block max-w-sm">{t('Find medicine by name or SKU','নাম বা SKU দিয়ে ওষুধ খুঁজুন')}
          <Input type="search" value={medicineSearch} maxLength={160} onChange={event=>setMedicineSearch(event.target.value)}/></label>
        {medicines.isError&&<p role="alert">{t('Medicine search unavailable.','ওষুধ অনুসন্ধান করা যাচ্ছে না।')}</p>}
        {medicines.data&&<>
          {!template&&<label className="mb-3 flex flex-wrap items-center gap-2">{t('Add to medicine line','ওষুধের সারিতে যোগ করুন')}
            <select className="rounded border px-2 py-1" value={targetLine} onChange={event=>setTargetLine(Number(event.target.value))}>
              {Array.from({length:itemCount},(_,index)=><option key={index} value={index}>{index+1}</option>)}
            </select>
          </label>}
          <Rows rows={medicines.data} columns={[{field:'name',label:t('Medicine','ওষুধ')},
            {field:'generic_name',label:t('Generic name','জেনেরিক নাম')},{field:'strength',label:t('Strength','মাত্রাশক্তি')},{field:'sku',label:'SKU'}]}
            action={!template?row=><Button size="sm" variant="outline" disabled={command.busy||targetLine===0&&useDose}
              onClick={()=>setCatalogueLines(previous=>({...previous,[targetLine]:row}))}>{t('Use medicine','ওষুধটি ব্যবহার করুন')}</Button>:undefined}/>
        </>}
        {!template&&Object.entries(catalogueLines).map(([key,entry])=>Number(key)<itemCount&&(!useDose||key!=='0')&&
          <div key={key} className="mb-2 flex flex-wrap items-center gap-2">
            <span>{Number(key)+1}. {entry.name} {entry.strength}</span>
            <Button size="sm" variant="ghost" onClick={()=>setCatalogueLines(previous=>{
              const next={...previous};delete next[Number(key)];return next;
            })}>{t('Remove catalogue selection','তালিকার নির্বাচন সরান')}</Button>
          </div>)}
        <div className="mb-3 flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={itemCount>=30}
          onClick={()=>setItemCount(itemCount+1)}>{t('Add medicine line','ওষুধের সারি যোগ করুন')}</Button>
          <Button variant="ghost" size="sm" disabled={itemCount<=1} onClick={()=>{
            setItemCount(itemCount-1);setTargetLine(Math.min(targetLine,itemCount-2));
            setCatalogueLines(previous=>{const next={...previous};delete next[itemCount-1];return next;});
          }}>
            {t('Remove last line','শেষ সারি সরান')}</Button></div>
        <FormFields busy={command.busy} submit={template?t('Save template','টেমপ্লেট সংরক্ষণ করুন'):t('Save draft version','খসড়া সংরক্ষণ করুন')} fields={[
          ...(template?[{name:'templateName',label:t('Template name','টেমপ্লেটের নাম'),required:true}]:[]),
          ...Array.from({length:itemCount},(_,i)=>fields.filter(field=>!(i===0&&useDose&&['medicine','dose'].includes(field.name))&&
            !(!template&&catalogueLines[i]&&(field.name==='medicine'||field.name==='strength'&&catalogueLines[i].strength)))
            .map(field=>({ ...field,name:field.name+i,label:(i+1)+'. '+field.label,required:field.name!=='instructions' }))).flat(),
          {name:'directions',label:t('General directions','সাধারণ নির্দেশনা'),type:'memo'},
        ]} run={async (values,form)=>{
          const items=Array.from({length:itemCount},(_,i)=>({...Object.fromEntries(fields.map(field=>[field.name,values[field.name+i]])),
            ...(!template&&catalogueLines[i]?{medicineId:catalogueLines[i].id,medicine:catalogueLines[i].name,
              strength:catalogueLines[i].strength||values['strength'+i]}:{}),
            ...(i===0&&useDose&&dose?{medicine:dose.name,dose:dose.amount+' mg',medicineId:dose.medicineId,doseReviewId:dose.id}:{})}));
          const payload={items,directions:values.directions};
          const saved=template?await command.run('post','/prescription-templates',{...payload,name:values.templateName}):
            await command.run('post','/visits/'+id+'/prescriptions',payload);
          if(saved){form.reset();setUseDose(false);setCatalogueLines({});setTargetLine(0);setItemCount(1);}
        }} />
      </details>
      </div>
    </div>
  </Panel></>;
}

function DueCare({doctor,desk,openVisit}:{doctor:boolean;desk:boolean;openVisit:(id:string)=>void}) {
  const t=useText();
  const [from,setFrom]=useState(dhakaToday);
  const [to,setTo]=useState(()=>new Date(Date.parse(dhakaToday())+7*86400000).toISOString().slice(0,10));
  const [category,setCategory]=useState('');
  const [page,setPage]=useState(1);
  const valid=Boolean(from&&to&&to>=from&&Date.parse(to)-Date.parse(from)<=90*86400000);
  const items=useWorkspace<Row[]>(valid?'/preventive/due?'+new URLSearchParams({from,to,page:String(page),...(category?{category}:{})}):null,true);
  const categories={vaccination:t('Vaccination','টিকাদান'),deworming:t('Deworming','কৃমিনাশক'),
    checkup:t('Checkup','স্বাস্থ্য পরীক্ষা'),follow_up:t('Follow-up','ফলো-আপ')};
  const columns=[
    {field:'due_on',type:'date' as const,label:t('Recorded due date','সংরক্ষিত নির্ধারিত তারিখ')},
    {field:'pet',label:t('Pet','পোষা প্রাণী')},{field:'client',label:t('Client','অভিভাবক')},
    {field:'category',label:t('Care category','চিকিৎসার বিভাগ')},
    ...(doctor?[{field:'label',label:t('Care','চিকিৎসা')}]:[]),
  ];
  return <Panel title={t('Preventive and follow-up dates','প্রতিরোধমূলক চিকিৎসা ও ফলো-আপের তারিখ')}>
    <div className="mb-3 flex flex-wrap gap-2">
      <Button size="sm" variant="outline" onClick={()=>{setFrom(dhakaToday());setTo(offsetDay(dhakaToday(),7));setPage(1);}}>
        {t('Upcoming seven days','আগামী সাত দিন')}</Button>
      <Button size="sm" variant="outline" onClick={()=>{setFrom(offsetDay(dhakaToday(),-90));setTo(offsetDay(dhakaToday(),-1));setPage(1);}}>
        {t('Overdue in the last 90 days','গত ৯০ দিনের বাকি চিকিৎসা')}</Button>
    </div>
    <div className="mb-4 flex flex-wrap gap-3">
      <label>{t('From','শুরু')}<Input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1);}}/></label>
      <label>{t('To','শেষ')}<Input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1);}}/></label>
      <label className="grid gap-1">{t('Care category','চিকিৎসার বিভাগ')}
        <select className="rounded border px-3" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}>
          <option value="">{t('All categories','সব বিভাগ')}</option>
          {Object.entries(categories).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
      </label>
    </div>
    {!valid?<p role="alert">{t('Choose a date range of at most 90 days.','সর্বোচ্চ ৯০ দিনের সময়সীমা নির্বাচন করুন।')}</p>:
      <Rows rows={(items.data??[]).map(row=>({...row,category:categories[row.category as keyof typeof categories]}))}
        columns={columns} loading={items.isLoading} error={items.isError} action={row=>
          doctor&&row.visit_id?<Button variant="outline" size="sm" onClick={()=>openVisit(String(row.visit_id))}>{t('View consultation','পরামর্শ দেখুন')}</Button>:
          desk?<Button asChild variant="outline" size="sm"><Link to={'?'+new URLSearchParams({
            view:'calendar',section:'booking',client:String(row.client_id),pet:String(row.pet_id),
          })}>{t('Book follow-up','ফলো-আপ অ্যাপয়েন্টমেন্ট')}</Link></Button>:null}/>
    }
    <div className="my-3 flex items-center gap-3">
      <Button size="sm" variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
      <span>{page}</span>
      <Button size="sm" variant="outline" disabled={(items.data?.length??0)<25} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
    </div>
  </Panel>;
}

export default function Calendar() {
  const t=useText();
  const {admin}=useAdminAuth();
  const role=admin?.role;
  const desk=role==='receptionist';
  const doctor=role==='doctor';
  const manager=role==='manager'||role==='admin'||role==='superadmin';
  const queue=desk||doctor||role==='manager';
  const sections=[
    ...(queue?[{key:'queue',label:t('Appointment queue','অ্যাপয়েন্টমেন্ট তালিকা')}]:[]),
    {key:'availability',label:t('Doctor availability','চিকিৎসকের সময়সূচি')},
    ...(desk?[{key:'booking',label:t('New appointment','নতুন অ্যাপয়েন্টমেন্ট')}]:[]),
    ...(queue?[{key:'follow-up',label:t('Follow-up dates','ফলো-আপের তারিখ')}]:[]),
    ...(manager?[{key:'preventive',label:t('Preventive care setup','প্রতিরোধমূলক চিকিৎসা')}]:[]),
  ];
  const section=useWorkspaceSection(sections);
  const [params,setParams]=useSearchParams();
  const visit=doctor?params.get('visit')??'':'';
  const linkedPet=params.get('pet')??'';
  function setVisit(id:string) {
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      if(id)next.set('visit',id);
      else next.delete('visit');
      next.delete('visitSection');
      return next;
    });
  }
  const [day,setDay]=useState(()=>{
    const initial=params.get('date')??'';
    return /^\d{4}-\d{2}-\d{2}$/.test(initial)&&Number.isFinite(Date.parse(initial))?initial:dhakaToday();
  });
  const viewMode=params.get('mode');
  const mode:CalendarMode=viewMode==='week'||viewMode==='day'?viewMode:'agenda';
  const calendarMode=section.current==='booking'?'agenda':mode;
  const [selectedDoctor,setSelectedDoctor]=useState('');
  const [appointmentState,setAppointmentState]=useState('');
  const [booked,setBooked]=useState(false);
  const [reschedule,setReschedule]=useState<Row|null>(null);
  const locale=useLocale();
  const command=useCommand();
  const date='?'+new URLSearchParams({date:day,...(selectedDoctor?{doctor:selectedDoctor}:{})});
  const range=day&&calendarMode==='week'?'&to='+offsetDay(day,6):'';
  const schedules=useWorkspace<Row[]>(day?'/schedules'+date+range:null,true);
  const appointments=useWorkspace<Row[]>(section.current==='queue'&&day?'/appointments'+date+range+
    (appointmentState&&calendarMode==='agenda'?'&status='+encodeURIComponent(appointmentState):''):null,true);
  const doctors=useWorkspace<Row[]>(manager||desk?'/doctors':null);
  const [clientSearch,setClientSearch]=useState('');
  const [client,setClient]=useState(params.get('client')??'');
  const clients=useWorkspace<{data:Row[]}>(desk?'/clients?limit=25&search='+encodeURIComponent(clientSearch):null);
  const owner=useWorkspace<{client:Row;pets:Row[]}>(desk&&client?'/clients/'+encodeURIComponent(client):null);
  const clientChoices=Array.from(new Map([...(clients.data?.data??[]),...(owner.data?.client?[owner.data.client]:[])].map(row=>[row.id,row])).values());
  const schedulingFields=[
    {name:'startsAt',label:t('Starts (Dhaka)','শুরু (ঢাকা)'),required:true,type:'datetime-local',initial:day+'T09:00'},
    {name:'endsAt',label:t('Ends (Dhaka)','শেষ (ঢাকা)'),required:true,type:'datetime-local',initial:day+'T09:30'},
  ];
  const scheduleOptions=(schedules.data??[]).map(row=>({value:String(row.id),
    label:String(row.doctor)+' · '+new Intl.DateTimeFormat(locale,{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}).format(new Date(String(row.starts_at)))}));
  function interval(values:Record<string,string>) {
    return {startsAt:dateInDhaka(values.startsAt),endsAt:dateInDhaka(values.endsAt)};
  }
  const dateLabel=(s:string)=>new Date(s).toLocaleString(locale,{timeZone:'Asia/Dhaka',dateStyle:'short',timeStyle:'short'});
  const appointmentAction=(row:Row)=>
        <div className="flex justify-end gap-1">
          {desk&&row.status==='requested'&&<Button size="sm" disabled={command.busy}
            onClick={()=>command.run('patch','/appointments/'+row.id+'/status',{status:'scheduled',revision:row.revision})}>{t('Confirm request','অনুরোধ নিশ্চিত করুন')}</Button>}
          {desk&&row.status==='scheduled'&&<><Button size="sm" variant="outline" disabled={command.busy}
            onClick={()=>command.run('patch','/appointments/'+row.id+'/status',{status:'checked_in',revision:row.revision})}>{t('Check in','উপস্থিত')}</Button>
            <Button size="sm" variant="outline" onClick={()=>setReschedule(row)}>{t('Reschedule','সময় পরিবর্তন')}</Button>
            <Button size="sm" variant="ghost" disabled={command.busy}
              onClick={()=>command.run('patch','/appointments/'+row.id+'/status',{status:'no_show',revision:row.revision})}>{t('No show','অনুপস্থিত')}</Button></>}
          {desk&&['requested','checked_in','scheduled'].includes(String(row.status))&&<Button size="sm" variant="ghost" disabled={command.busy}
            onClick={()=>{if(window.confirm(t('Cancel this appointment?','অ্যাপয়েন্টমেন্ট বাতিল করবেন?')))
              void command.run('patch','/appointments/'+row.id+'/status',{status:'cancelled',revision:row.revision});}}>{t('Cancel','বাতিল')}</Button>}
          {doctor&&row.visit_id&&<Button size="sm" onClick={()=>setVisit(String(row.visit_id))}>{t('Consultation','পরামর্শ')}</Button>}
          {doctor&&!row.visit_id&&row.status==='checked_in'&&<Button size="sm" disabled={command.busy} onClick={async ()=>{
            const result=await command.run<{id:string}>('post','/appointments/'+row.id+'/visit');if(result)setVisit(result.id);
          }}>{t('Start visit','পরামর্শ শুরু')}</Button>}
        </div>;
  const linkedAppointment=appointments.data?.find(row=>row.id===params.get('reschedule')&&row.status==='scheduled');
  const appointmentToMove=reschedule??(desk?linkedAppointment:undefined);
  function closeReschedule() {
    setReschedule(null);
    setParams(previous=>{const next=new URLSearchParams(previous);next.delete('reschedule');return next;},{replace:true});
  }
  function changeDay(value:string) {
    setDay(value);setBooked(false);setReschedule(null);
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      if(value)next.set('date',value);else next.delete('date');
      next.delete('reschedule');return next;
    },{replace:true});
  }
  if(visit)return <Visit key={visit} id={encodeURIComponent(visit)} onBack={()=>setVisit('')}/>;
  return <>
    <WorkspaceSections sections={sections} {...section}/>
    {booked&&section.current==='queue'&&<p role="status" className="rounded-lg border bg-emerald-50 px-4 py-3 text-sm">
      {t('Appointment saved to the selected date.','নির্বাচিত তারিখে অ্যাপয়েন্টমেন্ট সংরক্ষণ করা হয়েছে।')}
    </p>}
    {section.current==='follow-up'&&<DueCare doctor={doctor} desk={desk} openVisit={setVisit}/>}
    {section.current!=='preventive'&&section.current!=='follow-up'&&<Panel title={t('Appointment calendar','অ্যাপয়েন্টমেন্ট ক্যালেন্ডার')}>
      {section.current!=='booking'&&<CalendarControls day={day} mode={mode} onDay={changeDay} onMode={nextMode=>
        setParams(previous=>{const next=new URLSearchParams(previous);next.set('mode',nextMode);return next;},{replace:true})}/>}
      <label className="mb-3 block">{t('Business date in Dhaka','ঢাকার কার্যদিবস')}<Input type="date" className="max-w-52" value={day}
        onChange={e=>changeDay(e.target.value)}/></label>
      {!doctor&&<label className="mb-3 block">{t('Doctor','চিকিৎসক')}{' '}
        <select className="rounded border p-2" value={selectedDoctor} onChange={e=>{setSelectedDoctor(e.target.value);setReschedule(null);}}>
          <option value="">{t('All doctors','সব চিকিৎসক')}</option>
          {(doctors.data??[]).map(row=><option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>}
      {section.current==='queue'&&calendarMode==='agenda'&&<label className="mb-3 block">{t('Appointment status','অ্যাপয়েন্টমেন্টের অবস্থা')}{' '}
        <select className="rounded border p-2" value={appointmentState} onChange={e=>{setAppointmentState(e.target.value);setReschedule(null);}}>
          <option value="">{t('All statuses','সব অবস্থা')}</option>
          <option value="requested">{t('Requested','অনুরোধ করা হয়েছে')}</option>
          <option value="scheduled">{t('Scheduled','নির্ধারিত')}</option><option value="checked_in">{t('Arrived','উপস্থিত')}</option>
          <option value="in_consultation">{t('In consultation','পরামর্শ চলছে')}</option>
          <option value="completed">{t('Completed','সম্পন্ন')}</option><option value="cancelled">{t('Cancelled','বাতিল')}</option>
          <option value="no_show">{t('No show','অনুপস্থিত')}</option>
        </select>
      </label>}
      {section.current==='queue'&&calendarMode==='agenda'&&<Rows rows={appointments.data??[]} loading={appointments.isLoading} error={appointments.isError} columns={[
        {field:'starts_at',label:t('Appointment','অ্যাপয়েন্টমেন্ট'),type:'dateTime'},{field:'pet',label:t('Pet','পোষা প্রাণী')},
        {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'appointment_type',label:t('Visit type','পরামর্শের ধরন')},
        {field:'reason',label:t('Reason','কারণ')},{field:'status',type:'state',label:t('Status','অবস্থা')}]} action={appointmentAction} />}
      {day&&calendarMode!=='agenda'&&<ScheduleBoard day={day} mode={calendarMode} schedules={schedules.data??[]}
        appointments={appointments.data??[]} loading={schedules.isLoading||appointments.isLoading}
        error={schedules.isError||appointments.isError} occupancy={section.current==='queue'}
        action={section.current==='queue'?appointmentAction:undefined}/>}

    </Panel>}
    {section.current==='availability'&&<Panel title={t('Doctor schedules','চিকিৎসকের সময়সূচি')}>
      <Rows rows={schedules.data??[]} loading={schedules.isLoading} error={schedules.isError} columns={[
        {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'starts_at',type:'dateTime',label:t('Starts','শুরু')},{field:'ends_at',type:'dateTime',label:t('Ends','শেষ')}]}
        action={manager?row=><Button variant="outline" size="sm" disabled={command.busy} onClick={()=>{
          if(window.confirm(t('Close this availability?','এই সময়টি বন্ধ করবেন?'))) void command.run('delete','/schedules/'+row.id);
        }}>{t('Close','বন্ধ')}</Button>:undefined} />
      {manager&&<details className="my-4"><summary className="cursor-pointer">{t('Manage breaks','বিরতি ব্যবস্থাপনা')}</summary>
        {(schedules.data??[]).map(row=><div key={row.id}>
          {Array.isArray(row.blocks)&&row.blocks.map((block:{starts_at:string;ends_at:string})=><p key={block.starts_at}>
            {row.doctor} · {dateLabel(block.starts_at)} – {dateLabel(block.ends_at)}{' '}
            <Button size="sm" variant="outline" disabled={command.busy} onClick={()=>command.run('patch','/schedules/'+row.id+'/blocks',
              {start:block.starts_at,end:block.ends_at,block:false})}>{t('Unblock','বিরতি সরান')}</Button></p>)}
        </div>)}
        <FormFields busy={command.busy} submit={t('Block time','সময় বন্ধ করুন')} fields={[
          {name:'scheduleId',label:t('Schedule','সময়সূচি'),options:scheduleOptions,required:true},...schedulingFields]}
          run={async values=>{const range=interval(values);await command.run('patch','/schedules/'+values.scheduleId+'/blocks',
            {start:range.startsAt,end:range.endsAt,block:true});}}/>
      </details>}
      {manager&&<FormFields key={day} fields={[
        {name:'doctorId',label:t('Doctor','চিকিৎসক'),options:(doctors.data??[]).map(row=>({value:String(row.id),label:String(row.name)})),required:true},
        ...schedulingFields]} busy={command.busy} submit={t('Add availability','সময় যোগ করুন')}
        run={async values=>{await command.run('post','/schedules',{doctorId:values.doctorId,...interval(values)});}} />}
    </Panel>}
    {section.current==='booking'&&<Panel title={t('Book clinic appointment','ক্লিনিক অ্যাপয়েন্টমেন্ট নিন')}>
      <Input className="mb-2 max-w-64" value={clientSearch} onChange={e=>setClientSearch(e.target.value)} placeholder={t('Find a client','অভিভাবক খুঁজুন')}/>
      <label className="block mb-3">{t('Client','অভিভাবক')} <select className="rounded border p-2" value={client} onChange={e=>setClient(e.target.value)}>
        <option value="">—</option>{clientChoices.map(row=><option key={row.id} value={row.id}>{row.name} · {row.phone}</option>)}</select></label>
      {(clients.isError||owner.isError)&&<p role="alert">{t('Unable to load the client or pets.','অভিভাবক বা পোষা প্রাণী লোড করা যায়নি।')}</p>}
      <FormFields key={day+'-'+client+'-'+(owner.data?.client.id??'')} busy={command.busy||!owner.data} submit={t('Book appointment','অ্যাপয়েন্টমেন্ট নিন')} fields={[
        {name:'petId',label:t('Pet','পোষা প্রাণী'),options:(owner.data?.pets??[]).map(row=>({value:String(row.id),label:String(row.name)})),
          initial:owner.data?.pets.some(row=>row.id===linkedPet)?linkedPet:undefined,required:true},
        {name:'scheduleId',label:t('Available schedule','উপলব্ধ সময়'),options:scheduleOptions,required:true},...schedulingFields,
        {name:'type',label:t('Visit type','পরামর্শের ধরন'),initial:params.get('intake')==='walk-in'?t('Walk-in','সরাসরি আগমন'):undefined},
        {name:'reason',label:t('Reason for visit','আসার কারণ')},
      ]} run={async (values,form)=>{
        const saved=await command.run('post','/appointments',{petId:values.petId,scheduleId:values.scheduleId,
          reason:values.reason,type:values.type||undefined,...interval(values)});
        if(saved){
          form.reset();
          changeDay(values.startsAt.slice(0,10));setSelectedDoctor('');setAppointmentState('');setBooked(true);section.select('queue');
        }
      }} />
    </Panel>}
    {appointmentToMove&&section.current==='queue'&&<Panel title={t('Reschedule appointment','অ্যাপয়েন্টমেন্টের সময় পরিবর্তন')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p>{appointmentToMove.pet} · {appointmentToMove.doctor}</p>
        <Button variant="ghost" size="sm" onClick={closeReschedule}>{t('Close rescheduling','সময় পরিবর্তন বন্ধ করুন')}</Button>
      </div>
      <FormFields busy={command.busy} submit={t('Reschedule','সময় পরিবর্তন করুন')} fields={[
        {name:'scheduleId',label:t('Available schedule','উপলব্ধ সময়'),options:scheduleOptions,required:true},...schedulingFields,
      ]} run={async values=>{if(await command.run('patch','/appointments/'+appointmentToMove.id+'/reschedule',
        {scheduleId:values.scheduleId,revision:appointmentToMove.revision,...interval(values)}))closeReschedule();}} />
    </Panel>}
    {section.current==='preventive'&&<PreventiveSettings/>}
  </>;
}

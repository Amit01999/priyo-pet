import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormFields, Rows, useCommand, useText, useWorkspace, type Row } from './ui';

export type DoctorSignature={enabled:boolean;signature:{id:string;createdAt:string}|null};

export function DoctorSignatureSettings(){
  const t=useText();
  const state=useWorkspace<DoctorSignature>('/doctor-signature');
  const action=useCommand();
  const [reading,setReading]=useState(false);
  const [problem,setProblem]=useState('');
  const data=state.data;
  return <details className="mt-4">
    <summary className="cursor-pointer">{t('My prescription signature','আমার প্রেসক্রিপশনের স্বাক্ষর')}</summary>
    {state.isLoading&&<p role="status">{t('Loading signature settings…','স্বাক্ষরের সেটিংস লোড হচ্ছে…')}</p>}
    {state.isError&&<p role="alert">{t('Could not load signature settings.','স্বাক্ষরের সেটিংস লোড হয়নি।')}</p>}
    {data&&!data.enabled&&<p>{t('Signature use is awaiting clinic approval.','স্বাক্ষর ব্যবহারে ক্লিনিকের অনুমোদন প্রয়োজন।')}</p>}
    {data?.enabled&&<>
      <p className="my-2">{data.signature?t('A signature is available for future prescriptions.','পরবর্তী প্রেসক্রিপশনের জন্য একটি স্বাক্ষর আছে।'):
        t('No signature is available.','কোনো স্বাক্ষর সংরক্ষিত নেই।')}</p>
      <form className="space-y-2" onSubmit={event=>{
        event.preventDefault();
        if(reading||action.busy)return;
        const form=event.currentTarget;
        const file=new FormData(form).get('signature');
        setProblem('');
        if(!(file instanceof File)||file.type!=='image/png'||file.size<1||file.size>512*1024){
          setProblem(t('Choose a PNG of 512 KiB or less.','৫১২ কিবিবাইট বা তার চেয়ে ছোট PNG বেছে নিন।'));
          return;
        }
        setReading(true);
        const reader=new FileReader();
        reader.onerror=()=>{setProblem(t('Could not read the selected file.','নির্বাচিত ফাইলটি পড়া যায়নি।'));setReading(false);};
        reader.onload=()=>{void action.run('patch','/doctor-signature',{
          previousId:data.signature?.id??null,confirmed:true,png:String(reader.result).split(',')[1],
        }).then(saved=>{if(saved)form.reset();}).finally(()=>setReading(false));};
        reader.readAsDataURL(file);
      }}>
        <label className="block">{t('Signature image','স্বাক্ষরের ছবি')}
          <Input className="max-w-sm" type="file" name="signature" accept="image/png" required/>
        </label>
        <label className="block"><input type="checkbox" required/> {t('This is my signature and I authorize its use on prescriptions I issue.','এটি আমার স্বাক্ষর এবং আমার ইস্যু করা প্রেসক্রিপশনে এটি ব্যবহারের অনুমতি দিচ্ছি।')}</label>
        {problem&&<p role="alert">{problem}</p>}
        <Button size="sm" type="submit" disabled={reading||action.busy}>{t('Save signature','স্বাক্ষর সংরক্ষণ করুন')}</Button>
        {data.signature&&<Button size="sm" type="button" variant="ghost" disabled={reading||action.busy} onClick={()=>{
          if(window.confirm(t('Withdraw the signature from future use?','ভবিষ্যতে ব্যবহারের জন্য স্বাক্ষরটি প্রত্যাহার করবেন?')))
            void action.run('delete','/doctor-signature',{previousId:data.signature?.id});
        }}>{t('Withdraw signature','স্বাক্ষর প্রত্যাহার করুন')}</Button>}
      </form>
    </>}
  </details>;
}

export type DoseSelection={id:string;amount:string;name:string;medicineId:string};
type Candidate=Omit<DoseSelection,'id'>&{id?:string;weight:string;version:number;confirmed:boolean};
type TemplateLine={medicine:string;strength:string;dose:string;frequency:string;duration:string;instructions:string;medicineId?:string};
type Template={id:string;name:string;directions:string;revision:number;items:TemplateLine[]};

function TemplateEditor({template,close}:{template:Template;close:()=>void}) {
  const t=useText(),command=useCommand();
  const fields=[
    {name:'medicine',label:t('Medicine','ওষুধ')},{name:'strength',label:t('Strength','মাত্রাশক্তি')},
    {name:'dose',label:t('Dose','মাত্রা')},{name:'frequency',label:t('Frequency','ব্যবহারের হার')},
    {name:'duration',label:t('Duration','সময়কাল')},{name:'instructions',label:t('Instructions','নির্দেশনা')},
  ] as const;
  return <section className="mt-3 rounded-lg border p-4">
    <h3 className="mb-2 font-semibold">{t('Edit prescription template','প্রেসক্রিপশন টেমপ্লেট সম্পাদনা')}</h3>
    <p className="workspace-panel-note mb-3">{t('Existing prescription versions retain their saved items. Review each medicine before using the template.',
      'আগের প্রেসক্রিপশনে সংরক্ষিত ওষুধ অপরিবর্তিত থাকে। টেমপ্লেট ব্যবহারের আগে প্রতিটি ওষুধ পর্যালোচনা করুন।')}</p>
    <FormFields busy={command.busy} submit={t('Update template','টেমপ্লেট হালনাগাদ করুন')} fields={[
      {name:'name',label:t('Template name','টেমপ্লেটের নাম'),initial:template.name,required:true},
      ...template.items.flatMap((item,i)=>fields.filter(field=>!item.medicineId||!['medicine','strength'].includes(field.name))
        .map(field=>({name:field.name+i,label:(i+1)+'. '+field.label,initial:item[field.name],required:field.name!=='instructions'}))),
      {name:'directions',label:t('General directions','সাধারণ নির্দেশনা'),type:'memo',initial:template.directions},
    ]} run={async values=>{
      const items=template.items.map((item,i)=>({...item,...Object.fromEntries(fields.filter(field=>values[field.name+i]!==undefined)
        .map(field=>[field.name,values[field.name+i]]))}));
      if(await command.run('patch','/prescription-templates/'+template.id,{name:values.name,directions:values.directions,items,revision:template.revision}))close();
    }}/>
    <Button size="sm" variant="ghost" disabled={command.busy} onClick={close}>{t('Cancel','বাতিল')}</Button>
  </section>;
}

export default function PrescribingTools({visit,measurements,chooseDose}:{visit:string;measurements:Row[];chooseDose:(result:DoseSelection)=>void}){
  const t=useText();
  const action=useCommand();
  const [generic,setGeneric]=useState('');
  const [query,setQuery]=useState('');
  const [proposal,setProposal]=useState<{ruleId:string;measurementId:string}|null>(null);
  const [candidate,setCandidate]=useState<Candidate|null>(null);
  const [review,setReview]=useState('');
  const alternatives=useWorkspace<Row[]>(query?'/prescribing/alternatives?generic='+encodeURIComponent(query):null);
  const rules=useWorkspace<Row[]>('/prescribing/rules');
  const medicines=useWorkspace<Row[]>('/medicines?limit=100');
  const templates=useWorkspace<Template[]>('/prescription-templates');
  const [editing,setEditing]=useState<Template|null>(null);
  const current=measurements.filter(row=>row.current_visit===true);
  return <>
    <details className="mt-4"><summary className="cursor-pointer">{t('Saved prescription templates','সংরক্ষিত প্রেসক্রিপশন টেমপ্লেট')}</summary>
      <Rows rows={(templates.data??[]).map(({id,name,directions})=>({id,name,directions}))} loading={templates.isLoading} error={templates.isError} columns={[
        {field:'name',label:t('Template','টেমপ্লেট')},{field:'directions',label:t('Directions','নির্দেশনা')},
      ]} action={row=><div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="outline" onClick={()=>setEditing(templates.data?.find(item=>item.id===row.id)??null)}>
          {t('Edit template','টেমপ্লেট সম্পাদনা')}</Button>
        <Button type="button" variant="outline" size="sm" disabled={action.busy}
          onClick={()=>action.run('post','/visits/'+visit+'/prescriptions',{templateId:row.id})}>{t('Create draft','খসড়া তৈরি')}</Button>
        <Button type="button" variant="ghost" size="sm" disabled={action.busy} onClick={()=>{
          if(window.confirm(t('Archive this template?','টেমপ্লেটটি আর্কাইভ করবেন?')))void action.run('delete','/prescription-templates/'+row.id);
        }}>{t('Archive','আর্কাইভ')}</Button>
      </div>}/>
      {editing&&<><Rows rows={editing.items} columns={[{field:'medicine',label:t('Medicine','ওষুধ')},
        {field:'strength',label:t('Strength','মাত্রাশক্তি')},{field:'dose',label:t('Dose','মাত্রা')}]}/>
        <TemplateEditor key={editing.id} template={editing} close={()=>setEditing(null)}/></>}
    </details>
    <details className="mt-4"><summary className="cursor-pointer">{t('Search generic alternatives','জেনেরিক বিকল্প খুঁজুন')}</summary>
      <form className="my-3 flex gap-2" onSubmit={e=>{e.preventDefault();setQuery(generic.trim());}}>
        <Input value={generic} onChange={e=>setGeneric(e.target.value)} required placeholder={t('Exact generic name','সঠিক জেনেরিক নাম')}/>
        <Button type="submit">{t('Search','খুঁজুন')}</Button>
      </form>
      {query&&<Rows rows={alternatives.data??[]} loading={alternatives.isLoading} error={alternatives.isError} columns={[
        {field:'name',label:t('Medicine','ওষুধ')},{field:'strength',label:t('Strength','মাত্রাশক্তি')},
        {field:'available',label:t('Eligible units','যোগ্য একক')},
      ]}/>}
    </details>
    <details className="mt-4"><summary className="cursor-pointer">{t('Clinical rule and dose review','ক্লিনিক্যাল নিয়ম ও মাত্রা পর্যালোচনা')}</summary>
      <Rows rows={rules.data??[]} loading={rules.isLoading} error={rules.isError} columns={[
        {field:'name',label:t('Medicine','ওষুধ')},{field:'species',label:t('Species','প্রজাতি')},{field:'version',label:t('Version','সংস্করণ')},
        {field:'protocol',label:t('Protocol reference','প্রোটোকল রেফারেন্স')},{field:'approved',type:'state',label:t('Decision','সিদ্ধান্ত')},
      ]} action={row=>!row.decided_at&&<Button type="button" size="sm" variant="outline" onClick={()=>setReview(String(row.id))}>{t('Review','পর্যালোচনা')}</Button>}/>
      {review&&<FormFields key={review} busy={action.busy} submit={t('Record rule decision','নিয়মের সিদ্ধান্ত সংরক্ষণ করুন')} fields={[
        {name:'approved',label:t('Decision','সিদ্ধান্ত'),required:true,options:[{value:'true',label:t('Approve','অনুমোদন')},{value:'false',label:t('Reject','প্রত্যাখ্যান')}]},
        {name:'evidence',label:t('Independent veterinary evidence','স্বতন্ত্র ভেটেরিনারি প্রমাণ'),required:true,type:'memo'},
      ]} run={async v=>{if(await action.run('post','/prescribing/rules/'+review+'/decision',{evidence:v.evidence,approved:v.approved==='true'}))setReview('');}}/>}
      <FormFields busy={action.busy} submit={t('Calculate for review','পর্যালোচনার জন্য হিসাব করুন')} fields={[
        {name:'ruleId',label:t('Approved rule','অনুমোদিত নিয়ম'),required:true,options:(rules.data??[]).filter(row=>row.approved===true)
          .map(row=>({value:String(row.id),label:row.name+' · '+row.species+' · '+row.version}))},
        {name:'measurementId',label:t('Measurement from this visit','এই পরামর্শের পরিমাপ'),required:true,
          options:current.map(row=>({value:String(row.id),label:row.weight_kg+' kg · '+String(row.measured_at)}))},
      ]} run={async v=>{
        setCandidate(null);setProposal(null);
        const input={ruleId:v.ruleId,measurementId:v.measurementId};
        const next=await action.run<Candidate>('post','/visits/'+visit+'/dose-review',{...input,confirmed:false});
        if(next){setProposal(input);setCandidate(next);}
      }}/>
      {candidate&&proposal&&<div className="my-3 rounded border p-3">
        <p>{candidate.name} · {candidate.amount} mg · {candidate.weight} kg · {t('Rule version','নিয়মের সংস্করণ')} {candidate.version}</p>
        <Button type="button" disabled={action.busy||candidate.confirmed} onClick={async()=>{
          const accepted=await action.run<Candidate>('post','/visits/'+visit+'/dose-review',{...proposal,confirmed:true});
          if(accepted?.id){setCandidate(accepted);chooseDose({...accepted,id:accepted.id});}
        }}>{candidate.confirmed?t('Reviewed','পর্যালোচিত'):t('Confirm reviewed dose','পর্যালোচিত মাত্রা নিশ্চিত করুন')}</Button>
      </div>}
      <details className="my-3"><summary className="cursor-pointer">{t('Propose a veterinary rule','ভেটেরিনারি নিয়মের প্রস্তাব')}</summary>
        <FormFields busy={action.busy} submit={t('Submit for independent review','স্বতন্ত্র পর্যালোচনার জন্য পাঠান')} fields={[
          {name:'medicineId',label:t('Medicine','ওষুধ'),required:true,options:(medicines.data??[]).map(row=>({value:String(row.id),label:String(row.name)}))},
          {name:'species',label:t('Species, as recorded','রেকর্ড অনুযায়ী প্রজাতি'),required:true},
          {name:'protocol',label:t('Approved-source reference and applicability','অনুমোদিত উৎস ও প্রয়োগের বিবরণ'),required:true,type:'memo'},
          {name:'rate',label:t('Clinician-supplied mg/kg','চিকিৎসকের দেওয়া mg/kg'),required:true},
          {name:'minWeight',label:t('Minimum kg per protocol','প্রোটোকল অনুযায়ী সর্বনিম্ন kg'),required:true},
          {name:'maxWeight',label:t('Maximum kg per protocol','প্রোটোকল অনুযায়ী সর্বোচ্চ kg'),required:true},
          {name:'maxAmount',label:t('Maximum mg per protocol','প্রোটোকল অনুযায়ী সর্বোচ্চ mg'),required:true},
        ]} run={async (v,form)=>{if(await action.run('post','/prescribing/rules',v))form.reset();}}/>
      </details>
    </details>
  </>;
}

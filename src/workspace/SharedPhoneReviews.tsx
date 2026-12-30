import {useState} from 'react';
import {Button} from '@/components/ui/button';
import {FormFields, Panel, Rows, type Row, useCommand, useText, useWorkspace} from './ui';

export type SharedPhoneReviewData={canApprove:boolean;hasMore:boolean;items:Row[]};

export function SharedPhoneRequest({client,queue}:{client?:Row;queue:ReturnType<typeof useWorkspace<SharedPhoneReviewData>>}){
  const t=useText(),action=useCommand();
  return <details className="my-4 rounded-lg border p-3">
    <summary className="cursor-pointer font-medium">
      {t('Request a shared mobile number','একই মোবাইল নম্বর ব্যবহারের আবেদন')}
    </summary>
    <p className="my-3 text-sm">{t('Record the proposed name and mobile exactly as they will be saved. Use an evidence reference and keep the evidence in the approved clinic record.',
      'প্রস্তাবিত নাম ও মোবাইল নম্বর সংরক্ষণের মতো করে লিখুন। প্রমাণের রেফারেন্স দিন এবং প্রমাণ অনুমোদিত ক্লিনিক রেকর্ডে রাখুন।')}</p>
    {queue.data&&!queue.data.canApprove&&<p className="my-2 text-sm">{t('Requests can be recorded while approval awaits the clinic policy.',
      'ক্লিনিকের নীতি অনুমোদনের অপেক্ষায় থাকলেও আবেদন সংরক্ষণ করা যায়।')}</p>}
    <FormFields key={String(client?.id??'registration')} busy={action.busy} submit={t('Request independent approval','স্বতন্ত্র অনুমোদনের আবেদন করুন')} fields={[
      {name:'name',label:t('Proposed client name','প্রস্তাবিত অভিভাবকের নাম'),initial:String(client?.name??''),required:true},
      {name:'phone',label:t('Shared mobile number','একই মোবাইল নম্বর'),type:'tel',required:true},
      {name:'evidenceReference',label:t('Clinic evidence reference','ক্লিনিকের প্রমাণের রেফারেন্স'),required:true},
      {name:'reviewed',label:t('Ownership review','ব্যবহারের অধিকার যাচাই'),required:true,
        options:[{value:'1',label:t('I checked the separate clients and the right to use this number','পৃথক অভিভাবকদের পরিচয় ও নম্বর ব্যবহারের অধিকার যাচাই করেছি')}]},
    ]} run={async ({name,phone,evidenceReference,reviewed},form)=>{
      const result=await action.run('post','/shared-phone-reviews',
        {name,phone,evidenceReference,evidenceChecked:reviewed==='1',targetId:client?.id});
      if(result)form.reset();
    }}/>
    <Rows rows={queue.data?.items??[]} loading={queue.isLoading} error={queue.isError} columns={[
      {field:'applicant_name',label:t('Proposed client','প্রস্তাবিত অভিভাবক')},
      {field:'phone',label:t('Mobile','মোবাইল')},
      {field:'status',type:'state',label:t('Review status','পর্যালোচনার অবস্থা')},
    ]}/>
  </details>;
}

export function SharedPhoneDecisionQueue(){
  const t=useText(),action=useCommand();
  const [page,setPage]=useState(1);
  const queue=useWorkspace<SharedPhoneReviewData>('/shared-phone-reviews?page='+page,true);
  const labels={approved:t('Approve assignment','বরাদ্দ অনুমোদন করুন'),
    declined:t('Decline','প্রত্যাখ্যান করুন'),revoked:t('Withdraw unused approval','অব্যবহৃত অনুমোদন প্রত্যাহার করুন')};
  return <Panel title={t('Shared mobile reviews','একই মোবাইল নম্বরের পর্যালোচনা')}>
    {queue.data&&!queue.data.canApprove&&<p className="my-2 text-sm">{t('The clinic must approve the shared-number policy before assignments can be approved.',
      'বরাদ্দ অনুমোদনের আগে একই নম্বর ব্যবহারের নীতিতে ক্লিনিকের অনুমোদন প্রয়োজন।')}</p>}
    <Rows rows={queue.data?.items??[]} loading={queue.isLoading} error={queue.isError} columns={[
      {field:'applicant_name',label:t('Proposed client','প্রস্তাবিত অভিভাবক')},
      {field:'phone',label:t('Mobile','মোবাইল')},
      {field:'holder_count',type:'number',label:t('Reviewed holders','পর্যালোচিত নম্বর ব্যবহারকারী')},
      {field:'evidence_reference',label:t('Evidence reference','প্রমাণের রেফারেন্স')},
      {field:'status',type:'state',label:t('Review status','পর্যালোচনার অবস্থা')},
    ]} action={row=><div className="flex flex-wrap justify-end gap-2">
      {(row.status==='pending'?(['approved','declined'] as const):row.status==='approved'?(['revoked'] as const):[])
        .map(decision=><Button key={decision} size="sm" variant="outline" disabled={action.busy||(decision==='approved'&&!queue.data?.canApprove)}
          onClick={()=>{
            if(window.confirm(t('Confirm that you independently reviewed the evidence for this decision.',
              'এই সিদ্ধান্তের প্রমাণ স্বাধীনভাবে পর্যালোচনা করেছেন নিশ্চিত করুন।')))
              void action.run('post','/shared-phone-reviews/'+row.id+'/decision',{decision,evidenceChecked:true});
          }}>{labels[decision]}</Button>)}
    </div>}/>
    <div className="mt-3 flex gap-2">
      <Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>{t('Previous','আগের পৃষ্ঠা')}</Button>
      <Button variant="outline" disabled={!queue.data?.hasMore} onClick={()=>setPage(page+1)}>{t('Next','পরের পৃষ্ঠা')}</Button>
    </div>
  </Panel>;
}

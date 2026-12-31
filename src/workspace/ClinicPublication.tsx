import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { formatBdt } from '@/lib/commercialFormat';
import {Panel,useText,useCommand,useWorkspace,useLocale} from './ui';

type Model={
  doctors:{id:string;name:string;specialty:string|null;bio:string|null;published:boolean|null;revision:number|null;
    services:{service:string;minutes:number}[]}[];
  services:{id:string;label:string;active:boolean;fee:string}[];
};
const path='/settings/public-clinic';

export default function ClinicPublication(){
  const t=useText(),locale=useLocale(),cmd=useCommand(),query=useWorkspace<Model>(path);
  return <Panel title={t('Public clinic','ওয়েবসাইটে ক্লিনিক')}>
    <div className="mb-5 flex flex-wrap gap-4 text-sm underline">
      <Link to="/admin/workspace?view=staff">{t('Doctor details','চিকিৎসকের তথ্য')}</Link>
      <Link to="?view=settings&section=services">{t('Services and fees','সেবা ও ফি')}</Link>
      <Link to="/admin/workspace?view=calendar&section=availability">{t('Schedules and breaks','সময়সূচি ও বিরতি')}</Link>
      <Link to="/#vets">{t('View website','ওয়েবসাইট দেখুন')}</Link>
    </div>
    <p>{t('Only published profiles appear. Enter a visit duration to offer a service. Clear it to remove the service.',
      'শুধু প্রকাশিত প্রোফাইল দেখা যাবে। সেবা যোগ করতে সময় দিন। সেবা সরাতে সময় মুছুন।')}</p>
    {query.isError?<Button onClick={()=>void query.refetch()}>{t('Retry loading','আবার চেষ্টা করুন')}</Button>
    :query.isLoading?t('Loading…','লোড হচ্ছে…'):!query.data?.doctors.length?t('No active doctors','কোনো সক্রিয় চিকিৎসক নেই'):
      query.data.doctors.map(d=><form key={d.id+':'+d.revision} className="my-4 space-y-4 rounded-xl border p-4" onSubmit={async e=>{
        e.preventDefault();
        const values=new FormData(e.currentTarget);
        const services=query.data.services.flatMap(s=>values.get(s.id)?[{service:s.id,minutes:Number(values.get(s.id))}]:[]);
        if(await cmd.run('patch',path+'/'+d.id,{revision:d.revision,published:values.has('published'),bio:values.get('bio'),services}))
          toast.success(t('Clinic listing saved','ক্লিনিকের তথ্য সংরক্ষিত হয়েছে'));
      }}>
        <h3 className="font-semibold">{d.name} · {d.specialty}</h3>
        {d.revision===null?<p>{t('Complete doctor registration under Staff first.','প্রথমে স্টাফ বিভাগে চিকিৎসকের নিবন্ধন সম্পন্ন করুন।')}</p>:<>
          <label className="flex items-center gap-2"><input name="published" type="checkbox" defaultChecked={!!d.published}/>
            {t('Publish profile and selected services','প্রোফাইল ও নির্বাচিত সেবা প্রকাশ করুন')}</label>
          <label className="block">{t('Public introduction','প্রকাশ্য পরিচিতি')}
            <textarea className="mt-1 block w-full rounded border p-2" name="bio" maxLength={600} defaultValue={d.bio??''}/></label>
          {query.data.services.map(s=><label key={s.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>{s.label} · {formatBdt(Number(s.fee)/100,locale)} {!s.active&&t('(inactive)','(নিষ্ক্রিয়)')}</span>
            <span><input type="number" className="w-24 rounded border p-2" name={s.id} min={1} max={1440}
              defaultValue={d.services.find(x=>x.service===s.id)?.minutes??''}/> {t('minutes','মিনিট')}</span>
          </label>)}
          <Button type="submit" disabled={cmd.busy}>{t('Save listing','তথ্য সংরক্ষণ করুন')}</Button>
        </>}
      </form>)}
  </Panel>;
}

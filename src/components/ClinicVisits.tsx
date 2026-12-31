import { useRef,useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { Link,useNavigate,useSearchParams } from 'react-router-dom';
import { CalendarDays, Stethoscope } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { publicApi } from '@/lib/api/publicClient';
import { customerApi } from '@/lib/api/customerClient';
import { managedMediaUrl } from '@/lib/publicMedia';
import { formatBdt,formatDhakaDateTime } from '@/lib/commercialFormat';
import { useCommerceLocale,CommerceLanguage } from '@/pages/account/AccountLocale';

type Service={id:string;label:string;fee:string;minutes:number};
type Doctor={id:string;name:string;specialty:string|null;bio:string|null;image?:string;services:Service[]};
type Account={pets:{id:string;name:string;species:string}[];bookings:{
  id:string;pet:string;doctor:string;service:string;fee:string;status:string;starts_at:string;ends_at:string
}[]};
const select='w-full rounded-xl border border-[#1a3d1a]/20 bg-white p-3 text-sm';
const dhakaDay=(time:number)=>new Date(time+21600000).toISOString().slice(0,10);
const today=()=>dhakaDay(Date.now());

export default function ClinicVisits({account=false}:{account?:boolean}){
  const {t,locale,changeLocale}=useCommerceLocale();
  const {customer,privateKey}=useCustomerAuth();
  const [params]=useSearchParams();
  const [doctor,setDoctor]=useState(account?params.get('doctor')??'':'');
  const [service,setService]=useState(account?params.get('service')??'':'');
  const [date,setDate]=useState(account&&params.get('date')||today());
  const [start,setStart]=useState(account?params.get('start')??'':'');
  const [pet,setPet]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const key=useRef({args:'',id:''});
  const client=useQueryClient(),navigate=useNavigate();
  const directory=useQuery({queryKey:['public-clinic'],refetchInterval:30000,
    queryFn:async({signal})=>(await publicApi.get<{data:Doctor[]}>('/public/clinic',{signal})).data.data});
  const selected=directory.data?.find(d=>d.id===doctor);
  const offering=selected?.services.find(s=>s.id===service);
  const mine=useQuery({queryKey:privateKey('clinic-appointments'),enabled:!!customer&&(account||!!offering),refetchInterval:20000,
    queryFn:async({signal})=>(await customerApi.get<{data:Account}>('/customer/appointments',{signal})).data.data});
  const slots=useQuery({queryKey:['clinic-times',doctor,service,date,offering?.minutes,7],enabled:!!offering&&!!date,
    refetchInterval:15000,queryFn:async({signal})=>(await publicApi.get<{data:string[]}>('/public/clinic/slots',
      {params:{doctor,service,date,days:7},signal})).data.data});
  const available=slots.data?.filter(slot=>dhakaDay(Date.parse(slot))===date);
  const laterDays=[...new Set((slots.data??[]).map(slot=>dhakaDay(Date.parse(slot))))].filter(day=>day>date);
  const chooseDate=(value:string)=>{setDate(value);setStart('');setMessage('');};
  const statuses:Record<string,string>={
    requested:t('Requested · awaiting confirmation','অনুরোধ করা হয়েছে · নিশ্চিতকরণের অপেক্ষায়'),
    scheduled:t('Confirmed','নিশ্চিত'),checked_in:t('Checked in','উপস্থিত'),in_consultation:t('In consultation','পরামর্শ চলছে'),
    no_show:t('Did not attend','অনুপস্থিত'),cancelled:t('Cancelled','বাতিল'),completed:t('Completed','সম্পন্ন')};
  const money=(fee:string)=>formatBdt(Number(fee)/100,locale);
  const time=(stamp:string)=>new Date(stamp).toLocaleTimeString(locale,{timeZone:'Asia/Dhaka',hour:'numeric',minute:'2-digit'});
  const path='/account/appointments';
  const next=path+'?'+new URLSearchParams({doctor,service,start,date});
  const valid=!!offering&&!!available?.includes(start)&&!!mine.data?.pets.some(p=>p.id===pet);
  async function submit(){
    if(!valid||!offering||inFlight.current)return;
    inFlight.current=true;setBusy(true);setMessage('');
    const data={date,doctor,service,pet,start,minutes:offering.minutes,fee:offering.fee};
    const args=JSON.stringify(data);
    if(key.current.args!==args)key.current={args,id:crypto.randomUUID()};
    try{
      await customerApi.post('/customer/appointments',{...data,requestId:key.current.id});
      setMessage(t('Request received. Check My appointments for confirmation.','অনুরোধ গৃহীত হয়েছে। নিশ্চিতকরণের জন্য আমার অ্যাপয়েন্টমেন্ট দেখুন।'));
      setStart('');key.current={args:'',id:''};
      if(!account)navigate(path);
    }catch{
      setMessage(t('Could not confirm submission. Check My appointments before retrying and review available times.',
        'অনুরোধের ফল জানা যায়নি। আবার চেষ্টা করার আগে আমার অ্যাপয়েন্টমেন্ট ও খালি সময় দেখুন।'));
    }finally{
      await Promise.all([client.invalidateQueries({queryKey:privateKey('clinic-appointments')}),
        client.invalidateQueries({queryKey:['clinic-times']}),client.invalidateQueries({queryKey:['public-clinic']})]);
      setBusy(false);inFlight.current=false;
    }
  }
  const retry=(run:()=>unknown)=><Button variant="outline" onClick={()=>void run()}>{t('Could not load. Retry','লোড হয়নি। আবার চেষ্টা করুন')}</Button>;
  return <section id="vets" className={account?'space-y-6':'pp-clinic bg-[#f5faf4] py-16 text-[#1a3d1a] scroll-mt-20'}>
    <div className={account?'space-y-5':'container mx-auto space-y-6 px-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-serif-display text-3xl font-bold">{account?t('My appointments','আমার অ্যাপয়েন্টমেন্ট'):t('Our vets & services','আমাদের চিকিৎসক ও সেবা')}</h2>
        {!account&&<CommerceLanguage locale={locale} changeLocale={changeLocale}/>}
      </div>
      {message&&<p role="status" className="rounded-lg border bg-white p-3">{message}</p>}
      {account&&(mine.isLoading?t('Loading…','লোড হচ্ছে…'):mine.isError?retry(mine.refetch):!mine.data?.bookings.length?
        <p>{t('No online clinic requests yet.','এখনো কোনো অনলাইন অনুরোধ নেই।')}</p>:
        <div className="grid gap-3 lg:grid-cols-2">{mine.data.bookings.map(b=><article className="rounded-xl border bg-white p-4" key={b.id}>
          <strong>{b.pet} · {b.service} · {money(b.fee)}</strong><p>{b.doctor}</p>
          <p>{formatDhakaDateTime(b.starts_at,locale)} – {time(b.ends_at)}</p>
          <span className="mt-2 inline-block rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-900">{statuses[b.status]}</span>
        </article>)}</div>)}
      <div id="services" className="scroll-mt-28 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {directory.isLoading?t('Loading…','লোড হচ্ছে…'):directory.isError?retry(directory.refetch):!directory.data?.length?
          <Link className="underline" to="/#contact">{t('Contact the clinic for availability','সময় জানতে ক্লিনিকে যোগাযোগ করুন')}</Link>:
          directory.data.map(d=><article key={d.id} data-reveal={account?undefined:''} className={'rounded-3xl border bg-white p-5 shadow-sm '+(selected===d?'border-orange-500':'')}>
            <div className="mb-3 flex items-center gap-3">
              {managedMediaUrl(d.image)?<img className="h-16 w-16 rounded-full object-cover" alt="" src={managedMediaUrl(d.image)}/>:
                <Stethoscope className="h-12 w-12 rounded-full bg-emerald-50 p-3"/>}
              <div><h3 className="text-xl font-semibold">{d.name}</h3><p>{d.specialty}</p></div>
            </div>
            <p className="mb-4 whitespace-pre-wrap break-words text-sm">{d.bio}</p>
            {d.services.map(s=><button type="button" key={s.id} disabled={busy} aria-pressed={d.id===doctor&&s.id===service}
              className="flex w-full items-center justify-between gap-2 rounded-lg border-b p-3 text-left hover:bg-orange-50 aria-pressed:bg-orange-100"
              onClick={()=>{setDoctor(d.id);setService(s.id);setStart('');setMessage('');
                requestAnimationFrame(()=>document.getElementById('clinic-times')?.scrollIntoView({block:'nearest'}));}}>
              <span>{s.label}<small className="block">{s.minutes.toLocaleString(locale)} {t('min · View times','মিনিট · সময় দেখুন')}</small></span>
              <strong>{money(s.fee)}</strong></button>)}
          </article>)}
      </div>
      {offering&&<fieldset disabled={busy} id="clinic-times" className="min-w-0 space-y-4 rounded-3xl border bg-white p-5">
        <h3 className="flex items-center gap-2 text-xl font-semibold"><CalendarDays/>{selected?.name} · {offering.label} · {money(offering.fee)}</h3>
        <label className="block max-w-xs">{t('Visit date (Dhaka)','তারিখ (ঢাকা)')}
          <input className={select} type="date" min={today()} value={date} onChange={e=>chooseDate(e.target.value)}/></label>
        <div className="flex flex-wrap gap-2">{slots.isError?retry(slots.refetch):slots.isFetching&&!slots.data?t('Loading…','লোড হচ্ছে…'):
          !available?.length?t('No times available. Choose another day.','সময় খালি নেই। অন্য তারিখ দেখুন।'):
          available.map(slot=><Button type="button" variant={slot===start?'default':'outline'} key={slot}
            onClick={()=>setStart(slot)} aria-pressed={slot===start}>{time(slot)}</Button>)}</div>
        {!slots.isError&&laterDays.length>0&&<div className="flex flex-wrap items-center gap-2 text-sm">
          {t('Upcoming availability','পরবর্তী খালি তারিখ')}
          {laterDays.map(day=><Button key={day} type="button" variant="secondary" size="sm" onClick={()=>chooseDate(day)}>
            {new Date(day+'T00:00:00+06:00').toLocaleDateString(locale,{weekday:'short',day:'numeric',month:'short',timeZone:'Asia/Dhaka'})}
          </Button>)}
        </div>}
        {!customer?<Button asChild><Link to="/account/login" state={{from:{pathname:next}}}>{t('Sign in to request a visit','অনুরোধ করতে সাইন ইন করুন')}</Link></Button>
        :mine.isError?retry(mine.refetch):mine.isLoading?t('Loading…','লোড হচ্ছে…'):!mine.data?.pets.length?
          <p>{t('No linked pets. Ask reception to verify your account and link your pet record.','কোনো পোষা প্রাণী যুক্ত নেই। রিসেপশনে পরিচয় যাচাই করে রেকর্ড যুক্ত করুন।')} <Link className="underline" to="/#contact">{t('Contact','যোগাযোগ')}</Link></p>
        :<>
          <label className="block max-w-sm">{t('Pet','পোষা প্রাণী')}
            <select className={select} value={pet} onChange={e=>setPet(e.target.value)}>
              <option value="">{t('Select a pet','পোষা প্রাণী বাছুন')}</option>
              {mine.data.pets.map(p=><option value={p.id} key={p.id}>{p.name} · {p.species}</option>)}
            </select></label>
          <p>{t('Reception must confirm your request before your visit.','ভিজিটের আগে রিসেপশনের নিশ্চিতকরণ প্রয়োজন।')}</p>
          <Button disabled={!valid||busy||slots.isError} onClick={()=>void submit()}>{t('Request appointment','অ্যাপয়েন্টমেন্টের অনুরোধ করুন')}</Button>
        </>}
        {!account&&customer&&<Link className="block underline" to={path}>{t('My appointments','আমার অ্যাপয়েন্টমেন্ট')}</Link>}
      </fieldset>}
    </div>
  </section>;
}

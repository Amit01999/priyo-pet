import {Link} from 'react-router-dom';
import {useContext,useDeferredValue,useLayoutEffect,useRef,useState,useSyncExternalStore} from 'react';
import {onlineManager,useIsFetching,useQueryClient} from '@tanstack/react-query';
import {ArrowUpRight,CalendarDays,ClipboardList,Clock3,Package,ReceiptText,ShieldCheck,Stethoscope,Users,Wallet,type LucideIcon} from 'lucide-react';
import {Area,AreaChart,CartesianGrid,Tooltip,XAxis,YAxis} from 'recharts';
import {useAdminAuth} from '@/contexts/AdminAuthContext';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {formatDhakaDate} from '@/lib/commercialFormat';
import {ManagementOverview} from './Operational';
import type {WorkspacePreferences} from './Governance';
import {Panel,RefreshSeconds,Rows,dhakaToday,moneyMinor,useCommand,useLocale,useText,useWorkspace,type Row} from './ui';
import PatientContext from './PatientContext';
import {offsetDay} from './ScheduleBoard';

const route=(view:string,section?:string)=>'/admin/workspace?'+new URLSearchParams({view,...(section?{section}:{})});
type Metric={label:string;value:string;Icon:LucideIcon;href?:string};

function Metrics({items}:{items:Metric[]}) {
  return <dl className="workspace-metrics">
    {items.map(({label,value,Icon,href})=><div key={label}>
      <dt><Icon size={17} aria-hidden="true"/>{label}</dt>
      <dd>{href?<Link to={href} aria-label={label+' '+value}>{value}<ArrowUpRight size={15} aria-hidden="true"/></Link>:value}</dd>
    </div>)}
  </dl>;
}

function CollectionsChart({points}:{points:{day:string;shop:number;receipts:number}[]}) {
  const t=useText(),locale=useLocale();
  const frame=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({width:0,height:0});
  const tick=new Intl.NumberFormat(locale,{maximumFractionDigits:0});
  useLayoutEffect(()=>{
    const element=frame.current;
    if(!element)return;
    function measure() {
      if(!element)return;
      const {clientWidth:width,clientHeight:height}=element;
      setSize(previous=>previous.width===width&&previous.height===height?previous:{width,height});
    }
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(element);
    return ()=>observer.disconnect();
  },[]);
  return <div ref={frame} className="workspace-chart" aria-hidden="true">
    {size.width>0&&size.height>0&&<AreaChart width={size.width} height={size.height} data={points} margin={{top:8,right:12,bottom:4,left:4}}>
      <CartesianGrid stroke="#dce5e8" strokeDasharray="3 4" vertical={false}/>
      <XAxis dataKey="day" tick={{fontSize:11}} minTickGap={size.width<400?45:28} tickLine={false}/>
      <YAxis width={48} tick={{fontSize:11}} tickFormatter={value=>tick.format(value)} tickLine={false}/>
      <Tooltip formatter={(value:number)=>'৳'+tick.format(value)}/>
      <Area type="linear" dataKey="shop" name={t('Shop','দোকান')} stroke="#08796e" fill="#d9eee8" isAnimationActive={false}/>
      <Area type="linear" dataKey="receipts" name={t('Clinic','ক্লিনিক')} stroke="#a96615" fill="#f4e5cd" isAnimationActive={false}/>
    </AreaChart>}
  </div>;
}

function FinanceTrend({day}:{day:string}) {
  const t=useText(), locale=useLocale();
  const [duration,setDuration]=useState(14);
  const from=offsetDay(day,1-duration);
  const data=useWorkspace<Row[]>('/reports/daily-finance?'+new URLSearchParams({from,to:day,locale}),true);
  const total=(field:string)=>moneyMinor(data.data?.reduce((sum,row)=>sum+BigInt(String(row[field]??0)),0n).toString(),locale);
  const points=(data.data??[]).map(row=>({...row,day:formatDhakaDate(String(row.day),locale),
    shop:Number(row.shop_verified_minor??0)/100,receipts:Number(row.collected_minor??0)/100}));
  const tick=new Intl.NumberFormat(locale,{maximumFractionDigits:0});
  return <Panel title={t('Collection trends','পরিশোধের ধারা')}>
    <div className="mb-2 flex gap-2" role="group" aria-label={t('Collection period','পরিশোধের সময়সীমা')}>
      {[14,30].map(days=><Button key={days} size="sm" variant={days===duration?'default':'outline'}
        aria-pressed={days===duration} onClick={()=>setDuration(days)}>{tick.format(days)} {t('days','দিন')}</Button>)}
    </div>
    {data.isLoading&&<p role="status">{t('Loading collections…','পরিশোধ লোড হচ্ছে…')}</p>}
    {data.isError&&<p role="alert">{t('Could not load collections.','পরিশোধ লোড করা যায়নি।')}</p>}
    {data.data&&<>
      <p className="workspace-panel-note">{t('Verified shop payments and recorded clinic receipts, grouped by Dhaka day.',
        'ঢাকার তারিখ অনুযায়ী যাচাইকৃত দোকান পরিশোধ ও ক্লিনিকের নথিভুক্ত পরিশোধ।')}</p>
      <dl className="workspace-profile-summary my-2">
        <div><dt className="text-teal-800">{t('Verified shop payments','যাচাইকৃত দোকান পরিশোধ')}</dt><dd>{total('shop_verified_minor')}</dd></div>
        <div><dt className="text-amber-800">{t('Recorded clinic receipts','ক্লিনিকের নথিভুক্ত পরিশোধ')}</dt><dd>{total('collected_minor')}</dd></div>
      </dl>
      <CollectionsChart points={points}/>
      <details><summary>{t('View chart data','চার্টের তথ্য দেখুন')}</summary>
        <Rows rows={data.data} columns={[{field:'day',type:'date',label:t('Dhaka date','ঢাকার তারিখ')},
          {field:'shop_verified_minor',type:'money',label:t('Verified shop payments','যাচাইকৃত দোকান পরিশোধ')},
          {field:'collected_minor',type:'money',label:t('Recorded clinic receipts','ক্লিনিকের নথিভুক্ত পরিশোধ')}]}/>
      </details>
    </>}
  </Panel>;
}

function DoctorFocus({queue,day}:{queue:Row[];day:string}) {
  const t=useText(),command=useCommand();
  const [started,setStarted]=useState<{appointment:Row['id'];visit:string}>();
  const appointment=queue.find(row=>row.status==='in_consultation')??queue.find(row=>row.status==='checked_in')??
    queue.find(row=>row.status==='scheduled'&&Date.parse(String(row.starts_at))>=Date.now());
  const id=appointment?.visit_id??(started?.appointment===appointment?.id?started?.visit:undefined);
  const context=useWorkspace<{visit:Row;weights:Row[];history:Row[]}>(id?'/visits/'+id:null);
  const alerts=useWorkspace<Row[]>(appointment?.pet_id?'/pets/'+appointment.pet_id+'/alerts':null);
  const follow=useWorkspace<Row[]>('/preventive/due?'+new URLSearchParams({from:day,to:offsetDay(day,7),limit:'5'}),true);
  return <div className="workspace-overview-grid">
    <Panel title={appointment?.status==='in_consultation'?t('Current consultation','চলমান পরামর্শ'):t('Next patient','পরবর্তী রোগী')}>
      {appointment?<><PatientContext pet={context.data?.visit??{...appointment,guardian:appointment.client}}
        weight={context.data?.weights[0]} previous={context.data?.history.find(row=>row.id!==id)}/>
        <Rows rows={[appointment]} columns={[{field:'starts_at',type:'dateTime',label:t('Appointment','অ্যাপয়েন্টমেন্ট')},
          {field:'status',type:'state',label:t('Status','অবস্থা')},{field:'reason',label:t('Reason','কারণ')}]}/>
        {alerts.isError&&<p role="alert">{t('Medical alerts could not be loaded.','চিকিৎসা সতর্কতা লোড করা যায়নি।')}</p>}
        {alerts.data?.filter(row=>!row.resolved_at).map(row=><p key={row.id} role="status" className="workspace-notice">
          <strong>{row.category==='allergy'?t('Allergy','অ্যালার্জি'):t('Clinical alert','চিকিৎসা সতর্কতা')} · </strong>{row.body}</p>)}
        <div className="mt-3 flex flex-wrap gap-2">
          {id?<><Button asChild><Link to={route('calendar','queue')+'&visit='+id}>{t('Continue consultation','পরামর্শ চালিয়ে যান')}</Link></Button>
            <Button asChild variant="outline"><Link to={route('calendar','queue')+'&visit='+id+'&visitSection=prescriptions'}>{t('Prescriptions','প্রেসক্রিপশন')}</Link></Button></>:
            appointment.status==='checked_in'&&<Button disabled={command.busy} onClick={async ()=>{
              const result=await command.run<{id:string}>('post','/appointments/'+appointment.id+'/visit');
              if(result)setStarted({appointment:appointment.id,visit:result.id});
            }}>{t('Start consultation','পরামর্শ শুরু করুন')}</Button>}
        </div>
      </>:<p>{t('No waiting or upcoming assigned patients today.','আজ অপেক্ষমাণ বা আসন্ন নির্ধারিত রোগী নেই।')}</p>}
    </Panel>
    <Panel title={t('Follow-ups in the next seven days','আগামী সাত দিনের ফলো-আপ')}>
      <Rows rows={follow.data??[]} loading={follow.isLoading} error={follow.isError} columns={[
        {field:'pet',label:t('Patient','রোগী')},{field:'label',label:t('Care','চিকিৎসা')},
        {field:'due_on',type:'date',label:t('Due','পরবর্তী তারিখ')}]}/>
      <Button variant="ghost" size="sm" asChild><Link to={route('calendar','follow-up')}>{t('View follow-ups','ফলো-আপ দেখুন')}</Link></Button>
    </Panel>
  </div>;
}

function FrontDesk({day,registry,clinical}:{day:string;registry:boolean;clinical:boolean}) {
  const t=useText();
  const [search,setSearch]=useState('');
  const term=useDeferredValue(search.trim());
  const clients=useWorkspace<{data:Row[]}>(registry&&term?'/clients?'+new URLSearchParams({search:term,limit:'5'}):null);
  const schedules=useWorkspace<Row[]>(clinical?'/schedules?date='+day:null,true);
  return <div className="workspace-overview-grid">
    {registry&&<Panel title={t('Find a client or pet','অভিভাবক বা পোষা প্রাণী খুঁজুন')}>
      <Input aria-label={t('Search by name or phone','নাম বা ফোন দিয়ে খুঁজুন')} type="search" value={search} maxLength={160}
        placeholder={t('Client, pet or phone','অভিভাবক, পোষা প্রাণী বা ফোন')} onChange={event=>setSearch(event.target.value)}/>
      {term&&<Rows rows={clients.data?.data??[]} loading={clients.isLoading} error={clients.isError} columns={[
        {field:'name',label:t('Client','অভিভাবক')},{field:'phone',label:t('Phone','ফোন')}]} action={row=>
          <Button asChild size="sm" variant="outline"><Link to={route('clients','record')+'&client='+row.id}>{t('Open profile','প্রোফাইল খুলুন')}</Link></Button>}/>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" asChild><Link to={route('clients','registration')}>{t('Register client and pet','অভিভাবক ও পোষা প্রাণী নিবন্ধন')}</Link></Button>
        {clinical&&<Button size="sm" variant="outline" asChild><Link to={route('calendar','booking')+'&intake=walk-in'}>{t('Book a walk-in','সরাসরি আসা রোগী নিবন্ধন')}</Link></Button>}
      </div>
    </Panel>}
    {clinical&&<Panel title={t('Doctor availability today','আজ চিকিৎসকদের কর্মসময়')}>
      <Rows rows={(schedules.data??[]).slice(0,5)} loading={schedules.isLoading} error={schedules.isError} columns={[
        {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'starts_at',type:'dateTime',label:t('Starts','শুরু')},
        {field:'ends_at',type:'dateTime',label:t('Ends','শেষ')}]}/>
      <Button size="sm" variant="ghost" asChild><Link to={route('calendar','availability')+'&mode=day'}>{t('Open calendar','ক্যালেন্ডার খুলুন')}</Link></Button>
    </Panel>}
  </div>;
}

export default function WorkspaceHome() {
  const {admin,privateKey}=useAdminAuth();
  const t=useText(), locale=useLocale(), day=dhakaToday();
  const seconds=useContext(RefreshSeconds);
  const client=useQueryClient();
  const workspaceKey=privateKey('workspace');
  const refreshing=useIsFetching({queryKey:workspaceKey})>0;
  const online=useSyncExternalStore(listener=>onlineManager.subscribe(listener),()=>onlineManager.isOnline());
  const role=admin?.role;
  const desk=role==='receptionist', doctor=role==='doctor', manager=role==='manager';
  const superadmin=role==='superadmin';
  const clinical=desk||doctor||manager;
  const access=useWorkspace<WorkspacePreferences>('/preferences');
  const allowed=(area:string)=>Boolean(access.data&&!access.data.deniedAreas.includes(area));
  const board=useWorkspace<{appointments:Row[];inventory?:Row;finance?:Row;work?:Row}>('/dashboard',true);
  const summary=useWorkspace<{summary:Row}>(!doctor&&!desk?'/dashboard/management':null,true);
  const ops=useWorkspace<{queues:Row[];backup:Row}>(superadmin?'/settings/ops-health':null,true);
  const queue=useWorkspace<Row[]>(clinical&&allowed('clinical')?'/appointments?date='+day:null,true);
  const upcoming=useWorkspace<Row[]>(!clinical&&!superadmin&&allowed('clinical')?'/schedule-overview':null,true);
  const audit=useWorkspace<Row[]>(!clinical?'/audit?limit=5':null,true);
  const visible=[board,...(!doctor&&!desk?[summary]:[]),...(superadmin?[ops]:[]),
    ...(clinical&&allowed('clinical')?[queue]:[]),...(!clinical&&!superadmin&&allowed('clinical')?[upcoming]:[]),...(!clinical?[audit]:[])];
  const lastComplete=visible.every(query=>query.dataUpdatedAt>0)?Math.min(...visible.map(query=>query.dataUpdatedAt)):0;
  const refreshFailed=visible.some(query=>query.isError);
  const command=useCommand();
  const format=new Intl.NumberFormat(locale);
  const count=(status:string)=>Number(board.data?.appointments.find(row=>row.status===status)?.count??0);
  const total=board.data?.appointments.reduce((sum,row)=>sum+Number(row.count??0),0);
  const number=(value:unknown)=>value==null?'—':format.format(Number(value));
  const metric=(label:string,value:string,Icon:LucideIcon,view?:string,section?:string,area='clinical'):Metric=>({
    label,value,Icon,href:view&&allowed(area)?route(view,section):undefined,
  });
  const metrics:Metric[]=doctor?[
    metric(t('Assigned today','আজ নির্ধারিত'),number(total),CalendarDays,'calendar','queue'),
    metric(t('Waiting patients','অপেক্ষমাণ রোগী'),board.data?number(count('checked_in')):'—',Clock3,'calendar','queue'),
    metric(t('Open consultations','চলমান পরামর্শ'),number(board.data?.work?.open_visits),Stethoscope,'calendar','queue'),
    metric(t('Completed today','আজ সম্পন্ন'),number(board.data?.work?.finalized_visits),ClipboardList,'calendar','queue'),
  ]:desk?[
    metric(t('Appointments today','আজকের অ্যাপয়েন্টমেন্ট'),number(total),CalendarDays,'calendar','queue'),
    metric(t('Waiting patients','অপেক্ষমাণ রোগী'),board.data?number(count('checked_in')):'—',Clock3,'calendar','queue'),
    metric(t('My draft invoices','আমার খসড়া চালান'),number(board.data?.work?.own_drafts),ReceiptText,'billing','invoices','billing'),
    metric(t('My open cash drawers','আমার খোলা নগদ হিসাব'),number(board.data?.work?.own_open_drawers),Wallet,'billing','cash','billing'),
  ]:manager?[
    metric(t('Clinic receipts today','আজ ক্লিনিকে জমা'),moneyMinor(board.data?.finance?.receipts_minor,locale),Wallet,'reports','operations','reports'),
    metric(t('Outstanding clinic balances','ক্লিনিকের বকেয়া'),moneyMinor(summary.data?.summary.outstanding_minor,locale),ReceiptText,'billing','outstanding','billing'),
    metric(t('Low-stock medicines','কম মজুতের ওষুধ'),number(board.data?.inventory?.low_stock),Package,'pharmacy','catalogue','inventory'),
    metric(t('Batches nearing expiry','শিগগির মেয়াদ শেষ হবে এমন ব্যাচ'),number(summary.data?.summary.nearly_expired),Clock3,'pharmacy','batches','inventory'),
  ]:superadmin?[
    metric(t('Registered clients','নিবন্ধিত অভিভাবক'),number(summary.data?.summary.clients),Users),
    metric(t('Registered pets','নিবন্ধিত পোষা প্রাণী'),number(summary.data?.summary.pets),Stethoscope),
    metric(t('Operational queues','কার্যক্রমের তালিকা'),number(ops.data?.queues.length),ClipboardList,'settings','operations'),
    metric(t('Restore review','পুনরুদ্ধার পর্যালোচনা'),ops.data?(ops.data.backup.monthly_restore_due?t('Due','বাকি'):t('Current','হালনাগাদ')):'—',
      ShieldCheck,'audit','backups'),
  ]:[
    metric(t('Appointments today','আজকের অ্যাপয়েন্টমেন্ট'),number(total),CalendarDays,'calendar','availability'),
    metric(t('Registered clients','নিবন্ধিত অভিভাবক'),number(summary.data?.summary.clients),Users),
    metric(t('Registered pets','নিবন্ধিত পোষা প্রাণী'),number(summary.data?.summary.pets),Stethoscope),
    metric(t('Clinic receipts today','আজ ক্লিনিকে জমা'),moneyMinor(board.data?.finance?.receipts_minor,locale),Wallet,'reports','operations','reports'),
  ];
  const quick=doctor?[
    ['calendar','queue','clinical',t('Assigned queue','আমার অ্যাপয়েন্টমেন্ট')],
    ['calendar','follow-up','clinical',t('Follow-ups','ফলো-আপ')],
  ]:desk?[
    ['clients','registration','registry',t('Register client','অভিভাবক নিবন্ধন')],
    ['calendar','booking','clinical',t('Book appointment','অ্যাপয়েন্টমেন্ট নিন')],
    ['billing','pos','billing',t('Open POS','বিক্রয় কেন্দ্র খুলুন')],
  ]:manager?[
    ['pharmacy','purchases','inventory',t('Supplier purchases','সরবরাহকারী ও ক্রয়')],
    ['reports','products','reports',t('Product sales','পণ্য বিক্রয়')],
    ['reports','commissions','reports',t('Commissions','কমিশন')],
  ]:superadmin?[
    ['staff','directory','',t('Staff directory','কর্মীদের তালিকা')],
    ['settings','permissions','',t('Permissions','অনুমতি')],
    ['audit','activity','',t('Audit activity','অডিট কার্যক্রম')],
  ]:[
    ['calendar','availability','clinical',t('Doctor availability','চিকিৎসকের সময়সূচি')],
    ['pharmacy','batches','inventory',t('Review stock','মজুত পর্যালোচনা')],
    ['reports','operations','reports',t('Daily reports','দৈনিক প্রতিবেদন')],
  ];
  return <>
    <div className="workspace-overview-bar">
      <div><p>{formatDhakaDate(day,locale)} · {t('Dhaka','ঢাকা')}</p>
        {lastComplete>0&&<small>{t('Dashboard data as of','ড্যাশবোর্ডের তথ্যের সময়')} {new Intl.DateTimeFormat(locale,{
          timeZone:'Asia/Dhaka',timeStyle:'short',
        }).format(lastComplete)}</small>}</div>
      <div className="flex flex-wrap gap-2">
        {quick.filter(([, ,area])=>!area||allowed(area)).map(([view,section,,label],i)=>
          <Button key={view+section} asChild size="sm" variant={i?'outline':'default'}><Link to={route(view,section)}>{label}</Link></Button>)}
        {!clinical&&!superadmin&&<Button asChild size="sm" variant="outline"><Link to="/admin/shop-dashboard">{t('Shop admin','দোকান পরিচালনা')}</Link></Button>}
        <Button variant="ghost" size="sm" disabled={refreshing||!online}
          onClick={()=>void client.refetchQueries({queryKey:workspaceKey,type:'active'})}>{t('Refresh dashboard','ড্যাশবোর্ড হালনাগাদ করুন')}</Button>
      </div>
    </div>
    <p role="status" className="workspace-panel-note">{!online?t('Offline. Displayed data may be out of date.','ইন্টারনেট সংযোগ নেই। প্রদর্শিত তথ্য পুরোনো হতে পারে।'):
      refreshFailed?t('Some panels could not refresh. Check their last available values before acting.','কিছু তথ্য হালনাগাদ হয়নি। পদক্ষেপ নেওয়ার আগে সর্বশেষ প্রাপ্ত তথ্য যাচাই করুন।'):
      refreshing?t('Refreshing dashboard…','ড্যাশবোর্ড হালনাগাদ হচ্ছে…'):
      t(`Refreshes every ${format.format(seconds)} seconds while open.`,`খোলা থাকলে প্রতি ${format.format(seconds)} সেকেন্ডে হালনাগাদ হয়।`)}</p>
    <Metrics items={metrics}/>
    {doctor&&allowed('clinical')&&queue.data&&<DoctorFocus queue={queue.data} day={day}/>}
    {desk&&<FrontDesk day={day} registry={allowed('registry')} clinical={allowed('clinical')}/>}
    <div className="workspace-overview-grid">
      {clinical&&!manager&&allowed('clinical')?<Panel title={doctor?t('Assigned patients today','আজকের নির্ধারিত রোগী'):t('Today’s appointment queue','আজকের অ্যাপয়েন্টমেন্ট তালিকা')}>
        <Rows rows={(queue.data??[]).filter(row=>!['cancelled','no_show'].includes(String(row.status))).slice(0,8)}
          loading={queue.isLoading} error={queue.isError} columns={[
            {field:'starts_at',type:'dateTime',label:t('Time','সময়')},{field:'pet',label:t('Patient','রোগী')},
            {field:'doctor',label:t('Doctor','চিকিৎসক')},{field:'status',type:'state',label:t('Status','অবস্থা')},
          ]} action={doctor?row=>row.visit_id&&<Button size="sm" variant="outline" asChild><Link
            to={route('calendar','queue')+'&visit='+encodeURIComponent(String(row.visit_id))}>{t('Consultation','পরামর্শ')}</Link></Button>:
            desk?row=>row.status==='scheduled'&&<div className="flex flex-wrap justify-end gap-1">
              <Button size="sm" variant="outline" disabled={command.busy} onClick={()=>command.run('patch','/appointments/'+row.id+'/status',
                {status:'checked_in',revision:row.revision})}>{t('Check in','উপস্থিত')}</Button>
              <Button size="sm" variant="ghost" asChild><Link to={route('calendar','queue')+'&date='+day+'&reschedule='+row.id}>
                {t('Reschedule','সময় পরিবর্তন')}</Link></Button>
            </div>:undefined}/>
        <Button asChild variant="ghost" size="sm" className="mt-2"><Link to={route('calendar','queue')}>{t('View the full queue','পুরো তালিকা দেখুন')}<ArrowUpRight size={14}/></Link></Button>
      </Panel>:!doctor&&!desk&&!superadmin&&allowed('reports')?<FinanceTrend day={day}/>:
        superadmin?<Panel title={t('Recent audit activity','সাম্প্রতিক অডিট কার্যক্রম')}>
          <Rows rows={audit.data??[]} loading={audit.isLoading} error={audit.isError} columns={[
            {field:'occurred_at',type:'dateTime',label:t('Time','সময়')},{field:'action',label:t('Action','কার্যক্রম')},
            {field:'resource_kind',label:t('Record type','রেকর্ডের ধরন')}]}/>
          <Button size="sm" variant="ghost" asChild><Link to={route('audit','activity')}>{t('Open audit log','অডিট লগ খুলুন')}</Link></Button>
        </Panel>:null}
      <Panel title={superadmin?t('Operations to review','পর্যালোচনার কার্যক্রম'):t('Needs attention','নজর দিন')}>
        {superadmin?<ul className="workspace-attention">
          {(ops.data?.queues??[]).map(row=><li key={row.id}><ShieldCheck size={17}/>
            <Link to={route('settings','operations')}>{({
              messages:t('Messages','বার্তা'),'inventory-digest':t('Inventory digest','মজুত সারাংশ'),
              'held-checkouts':t('Held checkouts','পর্যালোচনাধীন চেকআউট'),'stock-restoration':t('Stock restoration','মজুত পুনরুদ্ধার'),
            })[String(row.id)]??row.id}</Link><strong>{number(row.review)}</strong>
          </li>)}
          {ops.data?.backup.monthly_restore_due&&<li><Clock3 size={17}/><Link to={route('audit','backups')}>{t('Monthly restore due','মাসিক পুনরুদ্ধার বাকি')}</Link></li>}
        </ul>:<ul className="workspace-attention">
          <li><Clock3 size={17}/><span>{t('Waiting patients','অপেক্ষমাণ রোগী')}</span><strong>{board.data?number(count('checked_in')):'—'}</strong></li>
          {!desk&&!doctor&&<>
            {allowed('inventory')&&<li data-warning={Number(board.data?.inventory?.low_stock)>0||undefined}><Package size={17}/><Link to={route('pharmacy','catalogue')}>{t('Low-stock medicines','কম মজুতের ওষুধ')}</Link>
              <strong>{number(board.data?.inventory?.low_stock)}</strong></li>}
            {allowed('inventory')&&<li data-warning={Number(summary.data?.summary.nearly_expired)>0||undefined}>
              <Clock3 size={17}/><Link to={route('pharmacy','batches')}>{t('Review batches nearing expiry','শিগগির মেয়াদ শেষ হবে এমন ব্যাচ দেখুন')}</Link>
              <strong>{number(summary.data?.summary.nearly_expired)}</strong></li>}
            {allowed('inventory')&&<li data-warning={Number(summary.data?.summary.expired_lots)>0||undefined}>
              <Clock3 size={17}/><Link to={route('pharmacy','batches')}>{t('Expired batches','মেয়াদোত্তীর্ণ ব্যাচ')}</Link>
              <strong>{number(summary.data?.summary.expired_lots)}</strong></li>}
            <li><CalendarDays size={17}/>{manager&&allowed('clinical')?<Link to={route('calendar','follow-up')}>
              {t('Preventive care due within 7 days','৭ দিনের মধ্যে প্রতিরোধমূলক চিকিৎসা')}</Link>:
              <span>{t('Preventive care due within 7 days','৭ দিনের মধ্যে প্রতিরোধমূলক চিকিৎসা')}</span>}<strong>{number(summary.data?.summary.preventive_due)}</strong></li>
          </>}
          {desk&&allowed('communications')&&<li><ClipboardList size={17}/><Link to={route('comms','queue')+'&review=1'}>
            {t('My messages needing review','আমার পর্যালোচনাযোগ্য বার্তা')}</Link><strong>{number(board.data?.work?.own_messages_to_review)}</strong></li>}
          {desk&&allowed('billing')&&<li><ReceiptText size={17}/><Link to={route('billing','outstanding')}>
            {t('My outstanding invoices','আমার বকেয়া চালান')}</Link></li>}
          {doctor&&<li><Stethoscope size={17}/><span>{t('In consultation','পরামর্শ চলছে')}</span><strong>{board.data?number(count('in_consultation')):'—'}</strong></li>}
        </ul>}
      </Panel>
    </div>
    {!clinical&&!superadmin&&<div className="workspace-overview-grid">
      {allowed('clinical')&&<Panel title={t('Upcoming appointments','আসন্ন অ্যাপয়েন্টমেন্ট')}>
        <Rows rows={upcoming.data??[]} loading={upcoming.isLoading} error={upcoming.isError} columns={[
          {field:'starts_at',type:'dateTime',label:t('Time','সময়')},{field:'doctor',label:t('Doctor','চিকিৎসক')},
          {field:'status',type:'state',label:t('Status','অবস্থা')}]}/>
        <Button size="sm" asChild variant="ghost"><Link to={route('calendar','availability')+'&mode=week'}>{t('View schedules','সময়সূচি দেখুন')}</Link></Button>
      </Panel>}
      <Panel title={t('Recent operational activity','সাম্প্রতিক কার্যক্রম')}>
        <Rows rows={audit.data??[]} loading={audit.isLoading} error={audit.isError} columns={[
          {field:'occurred_at',type:'dateTime',label:t('Time','সময়')},{field:'action',label:t('Action','কার্যক্রম')}]}/>
      </Panel>
    </div>}
    {!doctor&&!desk&&!superadmin&&allowed('reports')&&<ManagementOverview inventory={allowed('inventory')}/>}
  </>;
}

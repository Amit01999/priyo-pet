import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { formatDhakaDate } from '@/lib/commercialFormat';
import { useState, type ReactNode } from 'react';
import { Rows, dhakaToday, useLocale, useText, type Row } from './ui';

export type CalendarMode = 'agenda'|'day'|'week';
export const offsetDay=(day:string,days:number)=>new Date(Date.parse(day)+days*86400000).toISOString().slice(0,10);
const dayKey=(value:unknown)=>new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit',
}).format(new Date(String(value)));
const epoch=(value:unknown)=>Date.parse(String(value));

function openings(schedule:Row,bookings:Row[],day:string) {
  const start=Math.max(epoch(schedule.starts_at),Date.parse(day+'T00:00:00+06:00'));
  const end=Math.min(epoch(schedule.ends_at),Date.parse(offsetDay(day,1)+'T00:00:00+06:00'));
  const occupied=bookings.filter(row=>row.schedule_id===schedule.id&&!['cancelled','no_show'].includes(String(row.status)))
    .concat(Array.isArray(schedule.blocks)?schedule.blocks:[])
    .sort((a,b)=>epoch(a.starts_at)-epoch(b.starts_at));
  let cursor=start;
  const free:Array<[Date,Date]>=[];
  for(const row of occupied) {
    const begins=Math.min(epoch(row.starts_at),end);
    if(begins>cursor)free.push([new Date(cursor),new Date(begins)]);
    cursor=Math.max(cursor,epoch(row.ends_at));
  }
  if(end>cursor)free.push([new Date(cursor),new Date(end)]);
  return free;
}

export function CalendarControls({mode,day,onMode,onDay}:{mode:CalendarMode;day:string;onMode:(mode:CalendarMode)=>void;onDay:(day:string)=>void}) {
  const t=useText();
  const modes=[['agenda',t('Agenda','তালিকা')],['day',t('Day','দিন')],['week',t('Week','সপ্তাহ')]] as const;
  return <div className="schedule-toolbar">
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('Calendar view','ক্যালেন্ডার দৃশ্য')}>
      {modes.map(([key,label])=><Button key={key} size="sm" variant={key===mode?'default':'outline'}
        aria-pressed={key===mode} onClick={()=>onMode(key)}>{label}</Button>)}
    </div>
    <div className="flex flex-wrap gap-1">
      <Button size="icon" variant="outline" disabled={!day} aria-label={t('Previous period','আগের সময়')}
        onClick={()=>onDay(offsetDay(day,mode==='week'?-7:-1))}><ChevronLeft size={17}/></Button>
      <Button size="sm" variant="outline" onClick={()=>onDay(dhakaToday())}>{t('Today','আজ')}</Button>
      <Button size="icon" variant="outline" disabled={!day} aria-label={t('Next period','পরের সময়')}
        onClick={()=>onDay(offsetDay(day,mode==='week'?7:1))}><ChevronRight size={17}/></Button>
    </div>
  </div>;
}

export default function ScheduleBoard({day,mode,appointments,schedules,loading,error,action,occupancy}:{
  day:string;mode:CalendarMode;appointments:Row[];schedules:Row[];loading:boolean;error:boolean;action?:(row:Row)=>ReactNode;
  occupancy:boolean;
}) {
  const t=useText(),locale=useLocale();
  const [selected,setSelected]=useState<string|null>(null);
  const selectedRow=appointments.find(row=>row.id===selected);
  const time=new Intl.DateTimeFormat(locale,{timeZone:'Asia/Dhaka',timeStyle:'short'});
  const clock=(start:unknown,end:unknown)=>time.format(new Date(String(start)))+' – '+time.format(new Date(String(end)));
  const dates=Array.from({length:mode==='week'?7:1},(_,index)=>offsetDay(day,index));
  const status:Record<string,string>={requested:t('Requested','অনুরোধ করা হয়েছে'),scheduled:t('Scheduled','নির্ধারিত'),checked_in:t('Arrived','উপস্থিত'),
    in_consultation:t('In consultation','পরামর্শ চলছে'),completed:t('Completed','সম্পন্ন'),
    cancelled:t('Cancelled','বাতিল'),no_show:t('No show','অনুপস্থিত')};
  if(loading||error)return <Rows rows={[]} columns={[]} loading={loading} error={error}/>;
  const appointmentCard=(row:Row)=><button className="schedule-booking" type="button" key={row.id} data-status={row.status}
    onClick={()=>setSelected(String(row.id))}>
    <strong>{row.pet}</strong><span>{clock(row.starts_at,row.ends_at)}</span>
    <small>{status[String(row.status)]??row.status} · {row.doctor}</small>
  </button>;
  return <>
    <div className="schedule-board" data-week={mode==='week'||undefined}>
      {dates.map(date=>{
        const availability=schedules.filter(row=>dayKey(row.starts_at)<=date&&dayKey(row.ends_at)>=date&&
          new Date(String(row.ends_at)).getTime()>Date.parse(date+'T00:00:00+06:00'));
        const booked=appointments.filter(row=>dayKey(row.starts_at)===date);
        const displayedSchedules=new Set(availability.map(row=>row.id));
        return <section className="schedule-day" key={date} aria-label={formatDhakaDate(date,locale)}>
          <h3><CalendarDays size={16}/>{formatDhakaDate(date,locale)}</h3>
          <div className="schedule-doctors">
          {availability.map(row=>{
            const gaps=occupancy?openings(row,appointments,date):[];
            return <div key={row.id} className="schedule-doctor">
              <div className="schedule-window">
                <strong>{row.doctor}</strong><span>{clock(row.starts_at,row.ends_at)}</span>
                {occupancy?(gaps.length?gaps.map(([start,end])=><small key={start.toISOString()}>
                  {t('Available','খালি')} · {clock(start,end)}</small>):<small>{t('Occupied','বুক করা')}</small>):
                  <small>{t('Scheduled hours','নির্ধারিত কর্মসময়')}</small>}
              </div>
              {booked.filter(booking=>booking.schedule_id===row.id).map(appointmentCard)}
            </div>;
          })}
          {booked.filter(booking=>!displayedSchedules.has(String(booking.schedule_id))).map(appointmentCard)}
          </div>
          {!availability.length&&!booked.length&&<p className="workspace-panel-note">{t('No schedules or appointments.','কর্মসময় বা অ্যাপয়েন্টমেন্ট নেই।')}</p>}
        </section>;
      })}
    </div>
    <Dialog open={Boolean(selectedRow)} onOpenChange={open=>{if(!open)setSelected(null);}}>
      {selectedRow&&<DialogContent><DialogHeader><DialogTitle>{selectedRow.pet}</DialogTitle></DialogHeader>
        <p>{selectedRow.doctor} · {clock(selectedRow.starts_at,selectedRow.ends_at)}</p>
        <p>{status[String(selectedRow.status)]??selectedRow.status}</p>
        {selectedRow.reason&&<p className="break-words">{selectedRow.reason}</p>}
        {action&&<div onClick={()=>setSelected(null)}>{action(selectedRow)}</div>}
      </DialogContent>}
    </Dialog>
  </>;
}

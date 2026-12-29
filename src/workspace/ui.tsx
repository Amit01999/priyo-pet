import { createContext, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { api, getApiErrorCode, getApiErrorMessage, type ApiSuccess } from '@/lib/api/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDhakaDate } from '@/lib/commercialFormat';

export const Locale = createContext<'bn-BD'|'en-BD'>('bn-BD');
export const useLocale=()=>useContext(Locale);
export const RefreshSeconds = createContext(30);
export function useText() {
  const locale = useContext(Locale);
  return (en:string,bn:string) => locale === 'bn-BD' ? bn : en;
}
export const prefix = '/workspace';
export type Cell = string | number | boolean | null | undefined;
export type Row = { id?: string; [key:string]:Cell };
export type Column = { field:string; label:string; type?:'date'|'dateTime'|'money'|'state'|'number' };
export type Field = { name:string; label:string; required?:boolean; type?:string; initial?:string;
  options?:{ value:string; label:string }[]; onChange?:(value:string)=>void; min?:number;max?:number;step?:number };
const currencies={
  'en-BD':new Intl.NumberFormat('en-BD',{style:'currency',currency:'BDT',minimumFractionDigits:2}),
  'bn-BD':new Intl.NumberFormat('bn-BD',{style:'currency',currency:'BDT',minimumFractionDigits:2}),
};
const fractions={
  'en-BD':new Intl.NumberFormat('en-BD',{minimumIntegerDigits:2,useGrouping:false}),
  'bn-BD':new Intl.NumberFormat('bn-BD',{minimumIntegerDigits:2,useGrouping:false}),
};
export function moneyMinor(value: Cell, locale:keyof typeof currencies='en-BD') {
  if((typeof value!=='string'&&typeof value!=='number')||! /^-?\d+$/.test(String(value))) return '—';
  const minor=BigInt(value);
  const absolute=minor<0n?-minor:minor;
  const number=minor<0n&&absolute<100n?-0:minor/100n;
  const decimal=fractions[locale].format(absolute%100n);
  return currencies[locale].formatToParts(number).map(part=>part.type==='fraction'?decimal:part.value).join('');
}
export function dhakaToday() {
  const values = new Intl.DateTimeFormat('en-CA',{ year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Dhaka' }).formatToParts(new Date());
  return ['year','month','day'].map(type=>values.find(value=>value.type===type)?.value).join('-');
}
export function dateInDhaka(value: string) {
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return '';
  const date=new Date(value+':00+06:00');
  return Number.isFinite(date.getTime())?date.toISOString():'';
}
function timeInDhaka(value:Cell,locale:string) {
  const date=new Date(String(value??''));
  return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(locale,{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}).format(date) : '—';
}
export function useWorkspace<T>(path: string | null, live=false) {
  const session = useAdminAuth();
  const seconds=useContext(RefreshSeconds);
  return useQuery({ queryKey:session.privateKey('workspace',path), enabled:!!path,
    refetchInterval:live?seconds*1000:false,
    refetchIntervalInBackground:false,
    queryFn: async ({ signal }) => (await api.get<ApiSuccess<T>>(prefix + path,{signal})).data.data });
}
export function DataFreshness({updatedAt,isError}:{updatedAt:number;isError:boolean}) {
  const t=useText(),locale=useLocale();
  if(!updatedAt)return null;
  return <p className="mb-2 text-xs text-muted-foreground">
    {isError?t('Refresh failed. Last successful update','হালনাগাদ ব্যর্থ। সর্বশেষ সফল হালনাগাদ'):
      t('Last updated','সর্বশেষ হালনাগাদ')} · {timeInDhaka(new Date(updatedAt).toISOString(),locale)}
  </p>;
}
export function useCommand() {
  const client = useQueryClient();
  const session = useAdminAuth();
  const t=useText();
  const [busy,setBusy] = useState(false);
  const inFlight=useRef(false);
  return { busy, run: async <T,>(method:'post'|'patch'|'delete', path:string, body?:unknown) => {
    if(inFlight.current)return;
    inFlight.current=true;
    setBusy(true);
    try {
      const result = await api.request<ApiSuccess<T>>({ method,url:prefix+path,data:body });
      await client.invalidateQueries({queryKey:session.privateKey('workspace')});
      return result.data.data;
    } catch (error) {
      toast.error(localWorkspaceError(error,t));
    } finally { inFlight.current=false;setBusy(false); }
  } };
}
function localWorkspaceError(error:unknown,t:(en:string,bn:string)=>string) {
  const code=getApiErrorCode(error);
  const messages:Record<string,[string,string]>={
    WORKFLOW_CONFLICT:['The record has changed. Reload it and try again.','রেকর্ড বদলেছে। পুনরায় লোড করে আবার চেষ্টা করুন।'],
    FORBIDDEN:['This action requires an authorized role or approved policy.','এই কাজের জন্য অনুমোদিত ভূমিকা বা নীতি প্রয়োজন।'],
    NOT_FOUND:['The requested record is unavailable.','অনুরোধের রেকর্ড পাওয়া যায়নি।'],
    UNAUTHORIZED:['Sign in again to continue.','চালিয়ে যেতে আবার লগইন করুন।'],
    VALIDATION_ERROR:['Check the submitted values and try again.','দেওয়া তথ্য যাচাই করে আবার চেষ্টা করুন।'],
  };
  const translated=code&&messages[code];
  const fallback=getApiErrorMessage(error,'The request could not be completed');
  return translated?t(fallback,translated[1]):t(fallback,'অনুরোধটি সম্পন্ন করা যায়নি।');
}
export async function download(path:string, fileName:string, body?:object) {
  try {
    const response = await api.request<Blob>({ method:body?'post':'get',url:prefix+path,data:body,responseType:'blob' });
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href=url;
    link.download=fileName;
    link.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),2000);
  } catch (error) {
    toast.error(getApiErrorMessage(error,'Download unavailable'));
  }
}
export function Panel({ title, children }: {title:string; children:ReactNode}) {
  return <section className="workspace-card"><h2 className="mb-4 text-lg font-semibold">{title}</h2>{children}</section>;
}
export function FormFields({ fields, submit, run, busy, onEdit }: { fields:Field[]; submit:string; busy:boolean;onEdit?:()=>void;
  run:(values:Record<string,string>, form:HTMLFormElement)=>Promise<void> }) {
  const t=useText();
  const pending=useRef(false);
  async function onSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy||pending.current)return;
    const form = event.currentTarget;
    const data = new FormData(form);
    pending.current=true;
    try { await run(Object.fromEntries(fields.map(field=>[field.name,String(data.get(field.name) ?? '')])),form); }
    finally { pending.current=false; }
  }
  return <form onSubmit={onSubmit} onChange={onEdit} aria-busy={busy} className="grid gap-4 sm:grid-cols-2">
    {fields.map(field=><label key={field.name} className={'grid gap-1.5 text-sm font-medium'+(field.type==='memo'?' sm:col-span-2':'')}>
      <span>{field.label}{field.required&&<span aria-hidden="true" className="ms-1 text-destructive">*</span>}</span>
      {field.options ? <select name={field.name} defaultValue={field.initial ?? ''} required={field.required}
        onChange={field.onChange?event=>field.onChange?.(event.target.value):undefined}
        className="h-10 rounded-md border border-input bg-background px-3 text-sm">
        <option value="">{t('Select an option','একটি বিকল্প নির্বাচন করুন')}</option>
        {field.options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
      </select> : field.type==='memo' ? <textarea className="min-h-24 rounded-md border border-input px-3 py-2" required={field.required}
        name={field.name} defaultValue={field.initial} maxLength={8000} /> : <Input defaultValue={field.initial}
        type={field.type ?? 'text'} name={field.name} required={field.required} min={field.min} max={field.max} step={field.step}
        onChange={field.onChange?event=>field.onChange?.(event.target.value):undefined} />}
    </label>)}
    <div className="sm:col-span-2"><Button type="submit" disabled={busy} className="workspace-primary">{submit}</Button></div>
  </form>;
}
export function Rows({ columns, rows, loading, error, action, sticky, secondary=[] }: {
    columns:Column[]; rows:Row[]; loading?:boolean; error?:boolean; action?:(row:Row)=>ReactNode;
    sticky?:string; secondary?:Column[];
}) {
  const t=useText();
  const locale=useContext(Locale);
  const [extra,setExtra]=useState<string[]>([]);
  const states:Record<string,[string,string]>={
    scheduled:['Scheduled','নির্ধারিত'],checked_in:['Arrived','উপস্থিত'],in_consultation:['In consultation','পরামর্শ চলছে'],
    completed:['Completed','সম্পন্ন'],cancelled:['Cancelled','বাতিল'],no_show:['No show','অনুপস্থিত'],
    queued:['Queued','তালিকাভুক্ত'],working:['Processing','প্রক্রিয়াধীন'],submitted:['Provider accepted','প্রদানকারী গ্রহণ করেছে'],
    sent:['Submitted','প্রদানকারীকে পাঠানো হয়েছে'],confirmed:['Delivery confirmed','পৌঁছানো নিশ্চিত'],delivered:['Delivered','পৌঁছেছে'],
    read:['Read','পড়া হয়েছে'],blocked:['Blocked','বন্ধ'],failed:['Failed','ব্যর্থ'],uncertain:['Needs review','পর্যালোচনা প্রয়োজন'],
    requested:['Requested','আবেদন করা হয়েছে'],authorized:['Authorized','অনুমোদিত'],settled:['Payout recorded','ফেরত সংরক্ষিত'],
    declined:['Declined','প্রত্যাখ্যাত'],draft:['Draft','খসড়া'],issued:['Issued','ইস্যু করা হয়েছে'],
    damaged:['Damaged','ক্ষতিগ্রস্ত'],expired:['Expired','মেয়াদোত্তীর্ণ'],missing:['Missing','অনুপস্থিত'],
    supplier_return:['Supplier return','সরবরাহকারীকে ফেরত'],quarantine:['Quarantine','পৃথক রাখা'],sellable:['Sellable','বিক্রয়যোগ্য'],
    purchase:['Purchase','ক্রয়'],sale:['Sale','বিক্রয়'],adjustment:['Adjustment','সমন্বয়'],return:['Return','ফেরত'],
    vaccination:['Vaccination','টিকাদান'],deworming:['Deworming','কৃমিনাশক'],checkup:['Checkup','স্বাস্থ্য পরীক্ষা'],follow_up:['Follow-up','ফলো-আপ'],
    pet_photo:['Pet photo','পোষা প্রাণীর ছবি'],laboratory:['Lab report','ল্যাব রিপোর্ট'],xray:['X-ray','এক্স-রে'],
    medical_pdf:['Medical PDF','চিকিৎসা পিডিএফ'],consent:['Consent document','সম্মতি নথি'],
  };
  function renderCell(column:Column,value:Cell) {
    if(['sku','sku_key'].includes(column.field)&&value!=null)return <details className="workspace-sku">
      <summary title={String(value)}>{String(value)}</summary><code>{String(value)}</code>
    </details>;
    if(column.type==='money') return moneyMinor(value,locale);
    if(column.type==='date') return formatDhakaDate(String(value??''),locale);
    if(column.type==='dateTime') return timeInDhaka(value,locale);
    if(column.type==='number'&&value!=null&&value!=='')return new Intl.NumberFormat(locale).format(Number(value));
    if(column.type==='state'&&typeof value==='boolean') return <span className="workspace-status" data-tone={value?'positive':undefined}>
      {value?t('Active','সক্রিয়'):t('Inactive','নিষ্ক্রিয়')}</span>;
    const state=column.type==='state'&&typeof value==='string'?states[value]:undefined;
    const tone=['completed','sellable','confirmed','delivered','authorized','issued','settled'].includes(String(value))?'positive':
      ['checked_in','queued','uncertain','requested','quarantine'].includes(String(value))?'warning':
      ['failed','cancelled','expired','declined','blocked','no_show'].includes(String(value))?'danger':'info';
    return state?<span className="workspace-status" data-tone={tone}>{t(...state)}</span>:String(value??'—');
  }
  const numeric=(column:Column)=>column.type==='money'||column.type==='number';
  if(loading) return <div role="status" className="workspace-skeleton"><span aria-hidden="true"/><span aria-hidden="true"/>
    <span aria-hidden="true"/><p className="sr-only">{t('Loading…','লোড হচ্ছে…')}</p></div>;
  if(error) return <p role="alert" className="text-destructive">{t('Could not load records.','রেকর্ড লোড করা যায়নি।')}</p>;
  if(!rows.length) return <p className="text-muted-foreground">{t('No matching records.','কোনো রেকর্ড পাওয়া যায়নি।')}</p>;
  const visible=[...columns,...secondary.filter(column=>extra.includes(column.field))];
  const hasDetails=secondary.length>0;
  const detailsLabel=t('Details','বিস্তারিত');
  return <>
    {hasDetails&&<details className="workspace-column-chooser">
      <summary>{t('Choose additional columns','অতিরিক্ত কলাম বাছুন')}</summary>
      <div>{secondary.map(column=><label key={column.field}><input type="checkbox" checked={extra.includes(column.field)}
        onChange={event=>setExtra(previous=>event.target.checked?[...previous,column.field]:previous.filter(field=>field!==column.field))}/>
        {column.label}</label>)}</div>
    </details>}
    <div className="workspace-table" data-wide={visible.length>8||undefined} data-report={hasDetails||undefined}
      tabIndex={hasDetails?0:undefined} aria-label={hasDetails?t('Product sales table','পণ্য বিক্রয় সারণি'):undefined}><table role="table">
    <thead role="rowgroup"><tr role="row">{visible.map(x=><th scope="col" role="columnheader" data-sticky={x.field===sticky||undefined}
      data-number={numeric(x)||undefined} key={x.field}>{x.label}</th>)}
      {action && <th scope="col" role="columnheader" className="text-right">{t('Actions','করণীয়')}</th>}
      {hasDetails&&<th scope="col" role="columnheader">{detailsLabel}</th>}</tr></thead>
    <tbody role="rowgroup">{rows.map((row,i)=><tr role="row" key={row.id ?? i}>
      {visible.map(col=><td role="cell" data-label={col.label} data-sticky={col.field===sticky||undefined}
        data-number={numeric(col)||undefined} key={col.field}><div className="workspace-cell-value">{renderCell(col,row[col.field])}</div></td>)}
      {action && <td role="cell" className="text-right">{action(row)}</td>}
      {hasDetails&&<td role="cell" data-label={detailsLabel}><details className="workspace-row-details"><summary>{t('Show breakdown','হিসাব দেখুন')}</summary>
        <dl>{secondary.map(column=><div key={column.field}><dt>{column.label}</dt><dd>{renderCell(column,row[column.field])}</dd></div>)}</dl>
      </details></td>}
    </tr>)}</tbody>
  </table></div></>;
}

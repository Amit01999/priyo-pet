const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' });
const amount = new Intl.NumberFormat('en-BD', { maximumFractionDigits: 2 });
const dateBn = new Intl.DateTimeFormat('bn-BD', { timeZone: 'Asia/Dhaka', dateStyle: 'medium' });
const amountBn = new Intl.NumberFormat('bn-BD', { maximumFractionDigits: 2 });
const dateTime = {
  'en-BD':new Intl.DateTimeFormat('en-BD',{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}),
  'bn-BD':new Intl.DateTimeFormat('bn-BD',{timeZone:'Asia/Dhaka',dateStyle:'medium',timeStyle:'short'}),
};

export const formatDhakaDate = (value:string,locale:'en-BD'|'bn-BD'='en-BD') => {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? (locale==='bn-BD'?dateBn:date).format(parsed) : '—';
};
export const formatDhakaDateTime=(value:string,locale:'en-BD'|'bn-BD')=>{
  const parsed=new Date(value);
  return Number.isFinite(parsed.getTime())?dateTime[locale].format(parsed):'—';
};
export const formatBdt = (value:number,locale:'en-BD'|'bn-BD'='en-BD') => `৳${(locale==='bn-BD'?amountBn:amount).format(value)}`;

export function parseDeliveryCharge(value: string) {
  if (!/^\d+(?:\.\d+)?$/.test(value.trim())) return undefined;
  const amount = Number(value);
  return amount <= Number.MAX_SAFE_INTEGER ? amount : undefined;
}

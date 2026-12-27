import { PawPrint } from 'lucide-react';
import { formatDhakaDate } from '@/lib/commercialFormat';
import { dhakaToday, useLocale, useText, type Row } from './ui';

function yearsSince(value:unknown) {
  const birth=String(value??'').slice(0,10);
  const today=dhakaToday();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birth)||birth>today)return null;
  return Number(today.slice(0,4))-Number(birth.slice(0,4))-(today.slice(5)<birth.slice(5)?1:0);
}

export default function PatientContext({pet,weight,previous}:{pet:Row;weight?:Row;previous?:Row}) {
  const t=useText(),locale=useLocale(),format=new Intl.NumberFormat(locale);
  const age=yearsSince(pet.birth_date);
  return <><div className="patient-identity">
    <div className="patient-avatar"><PawPrint size={26} aria-hidden="true"/></div>
    <div className="min-w-0"><h2>{pet.pet??pet.name}</h2>
      <p>{[pet.species,pet.breed,pet.color].filter(Boolean).join(' · ')||t('Species unrecorded','প্রজাতি নথিভুক্ত নেই')}</p>
      <dl>
        <div><dt>{t('Age','বয়স')}</dt><dd>{age===null?'—':age===0?t('Under one year','এক বছরের কম'):
          format.format(age)+' '+t(age===1?'year':'years','বছর')}</dd></div>
        {weight&&<div><dt>{t('Latest weight','সর্বশেষ ওজন')}</dt><dd>{format.format(Number(weight.weight_kg))} kg</dd></div>}
        {pet.guardian&&<div><dt>{t('Guardian','অভিভাবক')}</dt><dd>{pet.guardian}</dd></div>}
        {previous?.finalized_at&&<div><dt>{t('Previous visit','আগের পরামর্শ')}</dt>
          <dd>{formatDhakaDate(String(previous.finalized_at),locale)}</dd></div>}
      </dl>
    </div>
  </div>
  {pet.intake_warning&&<div className="my-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
    <h3 className="font-semibold">{t('Reported at intake · clinical review needed','নিবন্ধনের সময় জানানো হয়েছে · চিকিৎসকের পর্যালোচনা প্রয়োজন')}</h3>
    <p className="whitespace-pre-wrap break-words">{pet.intake_warning}</p>
  </div>}</>;
}

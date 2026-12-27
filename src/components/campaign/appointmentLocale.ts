import { formatBengaliDayMonth, formatBengaliTime } from '@/lib/bengaliDate';
import { formatDhakaDate } from '@/lib/commercialFormat';
import { useLocale, useText } from '@/workspace/ui';

const optionNames:Record<string,string>={
  dog:'Dog',cat:'Cat',other:'Other',male:'Male',female:'Female',
  lt_3m:'Under 3 months',m3_6:'3–6 months',m6_12:'6–12 months',y1_3:'1–3 years',gt_3y:'Over 3 years',
  healthy:'Healthy',sick:'Unwell',pregnant:'Pregnant',nursing:'Nursing',under_treatment:'Receiving treatment or medication',
  facebook:'Facebook',friend_relative:'Friend or relative',vet_doctor:'Veterinarian',
};
export function useAppointmentLocale(){
  const locale=useLocale(),t=useText();
  return {locale,t,
    translateError:(field:string,message:string)=>locale==='en-BD'?(englishValidation[field]??message):message,
    label:(option:{value:string;label:string})=>t(optionNames[option.value]??option.label,option.label),
    day:(date:string)=>locale==='bn-BD'?formatBengaliDayMonth(date):formatDhakaDate(date,locale),
    time:(value:string)=>locale==='bn-BD'?formatBengaliTime(value):value,
    number:(value:number)=>value.toLocaleString(locale),
  };
}

const englishValidation:Record<string,string>={
  guardianName:'Enter your full name.',mobileNumber:'Enter a valid Bangladesh mobile number.',
  alternateMobileNumber:'Enter a valid alternate mobile number.',email:'Enter a valid email address.',
  petName:'Enter your pet’s name.',animalType:'Select at least one animal type.',gender:'Select the sex.',
  age:'Select an age range.',weight:'Enter the approximate weight.',colorMarkings:'Enter the colour or markings.',
  previousVaccinationInfo:'Enter the vaccination history or “No” within 2,000 characters.',
  currentHealthStatus:'Select the current health status.',appointmentDate:'Select a date.',slotNumber:'Select an available time.',
  hearAboutCampaign:'Select how you heard about the campaign.',consentAcknowledged:'Read and acknowledge the consent form.',
  paymentReference:'Enter a bKash transaction ID of 4–40 characters.',paymentConfirmedByUser:'Confirm that you have sent the payment.',
};

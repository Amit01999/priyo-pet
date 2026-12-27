import { useAppointmentLocale } from '../appointmentLocale';
import { useFormContext } from 'react-hook-form';
import { Checkbox } from '@/components/ui/checkbox';
import { FormControl, FormField, FormItem, FormMessage } from '@/components/ui/form';
import {
  ANIMAL_TYPE_OPTIONS,
  GENDER_OPTIONS,
  AGE_OPTIONS,
  HEALTH_STATUS_OPTIONS,
  HEAR_ABOUT_OPTIONS,
} from '@/lib/validation/campaignFormSchema';
import type { AppointmentFormValues } from '@/lib/validation/campaignFormSchema';
import type { CampaignContent } from '@/content/campaigns/rabies-2026.content';


interface StepReviewConsentProps {
  content: CampaignContent;
  selectedSlotTime?: string;
}

const StepReviewConsent = ({ content, selectedSlotTime }: StepReviewConsentProps) => {
  const { t, day, time, number, label, translateError } = useAppointmentLocale();
  const { control, watch } = useFormContext<AppointmentFormValues>();
  const values = watch();
  const labelFor=(options:readonly {value:string;label:string}[],value?:string)=>{
    const option=options.find(item=>item.value===value);
    return option?label(option):'—';
  };

  const rows: { label: string; value: string }[] = [
    { label: t('Guardian','অভিভাবকের নাম'), value: values.guardianName },
    { label: t('Mobile number','মোবাইল নম্বর'), value: values.mobileNumber },
    { label: t('Alternate mobile','বিকল্প মোবাইল নম্বর'), value: values.alternateMobileNumber || '—' },
    { label: t('Email','ইমেইল'), value: values.email },
    { label: t('Pet name','পোষা প্রাণীর নাম'), value: values.petName },
    { label: t('Animal type','প্রাণীর ধরন'), value: (values.animalType ?? []).map((v) => labelFor(ANIMAL_TYPE_OPTIONS, v)).join(', ') },
    { label: t('Breed','জাত'), value: values.breed || '—' },
    { label: t('Sex','লিঙ্গ'), value: labelFor(GENDER_OPTIONS, values.gender) },
    { label: t('Age','বয়স'), value: labelFor(AGE_OPTIONS, values.age) },
    { label: t('Weight','ওজন'), value: values.weight },
    { label: t('Colour or markings','রং/বিশেষ পরিচিতি'), value: values.colorMarkings },
    { label: t('Vaccination history','পূর্ববর্তী টিকাদান তথ্য'), value: values.previousVaccinationInfo },
    { label: t('Current health status','বর্তমান স্বাস্থ্য অবস্থা'), value: labelFor(HEALTH_STATUS_OPTIONS, values.currentHealthStatus) },
    {
      label: t('Requested time','অ্যাপয়েন্টমেন্টের দিন ও সময়'),
      value: values.appointmentDate
        ? `${day(values.appointmentDate)}${
            selectedSlotTime ? `, ${time(selectedSlotTime)}` : ''
          }${values.slotNumber ? ` (${t("Slot","স্লট")} #${number(values.slotNumber)})` : ''}`
        : '—',
    },
    { label: t('Referral source','কীভাবে জেনেছেন'), value: labelFor(HEAR_ABOUT_OPTIONS, values.hearAboutCampaign) },
  ];

  return (
    <div className="space-y-6">
      <h3 className="font-serif-display text-xl md:text-2xl text-[#1a3d1a]">{t('Review and consent','পর্যালোচনা ও সম্মতি')}</h3>

      <div className="bg-[#F7FFF8] rounded-[20px] border border-[#1a3d1a]/[0.06] p-5 space-y-2.5 max-h-72 overflow-y-auto">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-sm">
            <span className="font-semibold text-[#1a3d1a]/50 sm:w-48 flex-shrink-0">{row.label}</span>
            <span className="text-[#1a3d1a] break-words">{row.value}</span>
          </div>
        ))}
      </div>

      <div className="bg-white border border-[#E86A10]/25 rounded-[20px] p-5">
        <h4 className="font-serif-display text-lg text-[#1a3d1a] mb-2">{t('Consent form','সম্মতিপত্র')}</h4>
        <p className="text-sm text-[#1a3d1a]/65 leading-relaxed whitespace-pre-line">
          <span lang="bn">{content.consentText}</span>
        </p>
      </div>

      <FormField
        control={control}
        name="consentAcknowledged"
        render={({ field }) => (
          <FormItem>
            <label className="flex items-start gap-3 cursor-pointer">
              <FormControl>
                <Checkbox
                  className="mt-0.5 border-[#1a3d1a]/40 data-[state=checked]:bg-[#1a3d1a] data-[state=checked]:border-[#1a3d1a] data-[state=checked]:text-white"
                  checked={field.value === true}
                  onCheckedChange={(checked) => field.onChange(checked === true)}
                />
              </FormControl>
              <span className="text-[#1a3d1a]/80 text-sm leading-relaxed">
                {t('I have read and agree to the consent form above. *','আমি উপরের সম্মতিপত্র পড়েছি এবং তাতে সম্মত আছি। *')}
              </span>
            </label>
            <FormMessage translateError={translateError} />
          </FormItem>
        )}
      />
    </div>
  );
};

export default StepReviewConsent;

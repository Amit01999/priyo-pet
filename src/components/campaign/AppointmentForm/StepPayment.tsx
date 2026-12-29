import { useAppointmentLocale } from '../appointmentLocale';
import { useFormContext } from 'react-hook-form';
import { Smartphone, Wallet } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import type { AppointmentFormValues } from '@/lib/validation/campaignFormSchema';
import type { PublicCampaign } from '@/lib/api/types';
import { managedMediaUrl } from '@/lib/publicMedia';

const inputCls =
  'h-11 rounded-xl border-[#1a3d1a]/15 bg-[#F7FFF8]/60 focus-visible:ring-[#1a3d1a]/25 focus:border-[#1a3d1a]/40 transition-colors';

interface StepPaymentProps {
  campaign: PublicCampaign;
}

const StepPayment = ({ campaign }: StepPaymentProps) => {
  const { t, number, translateError } = useAppointmentLocale();
  const { control } = useFormContext<AppointmentFormValues>();
  const bkashNumber = campaign.paymentInfo?.bkashNumber?.trim();
  const qr=bkashNumber?managedMediaUrl(campaign.paymentInfo?.qrUrl):undefined;
  const amountBdt = campaign.paymentInfo.amountBdt;

  return (
    <div className="space-y-6">
      <h3 className="font-serif-display text-xl md:text-2xl text-[#1a3d1a]">{t('Payment details','পেমেন্ট ভেরিফিকেশন')}</h3>

      {!bkashNumber && <p role="alert">{t('The payment number is unavailable. Please contact the clinic.','পেমেন্টের নম্বর এখন পাওয়া যাচ্ছে না। অনুগ্রহ করে ক্লিনিকে যোগাযোগ করুন।')}</p>}

      <div className="bg-[#E86A10]/[0.06] border border-[#E86A10]/20 rounded-[20px] p-5 flex flex-col sm:flex-row gap-5 items-center">
        <div className="w-32 h-32 rounded-xl border border-[#1a3d1a]/10 bg-white flex-shrink-0 grid place-items-center">
          {qr?<img src={qr} alt={t('Verified bKash merchant QR','যাচাইকৃত বিকাশ মার্চেন্ট QR')} className="h-full w-full object-contain p-2"/>:
            <Smartphone aria-hidden="true" className="w-10 h-10 text-[#E86A10]" />}
        </div>
        <div className="flex-1 space-y-3 text-center sm:text-left">
          <div className="flex items-center justify-center sm:justify-start gap-2">
            <Wallet className="w-4 h-4 text-[#E86A10]" />
            <span className="font-semibold text-[#1a3d1a]">{t('bKash (Send Money)','বিকাশ (Send Money)')}</span>
          </div>
          <div className="font-serif-display text-2xl text-[#E86A10]">৳{number(amountBdt)}</div>
          <div className="inline-flex items-center gap-2 bg-white border border-[#1a3d1a]/10 rounded-full px-4 py-1.5">
            <Smartphone className="w-3.5 h-3.5 text-[#1a3d1a]/60" />
            <span className="font-semibold text-[#1a3d1a] tracking-wide">{bkashNumber || t('Unavailable','পাওয়া যায়নি')}</span>
          </div>
        </div>
      </div>

      {bkashNumber && <p className="text-sm text-[#1a3d1a]/65 leading-relaxed bg-[#F7FFF8] border border-[#1a3d1a]/[0.06] rounded-[16px] p-4">
        {t(`Send ৳${number(amountBdt)} using bKash Send Money. Enter the transaction ID below before submitting.`,
          `অনুগ্রহ করে বিকাশ (Send Money) এর মাধ্যমে ৳${number(amountBdt)} প্রদান করুন। অর্থ পাঠানোর পর বিকাশের রেফারেন্স নম্বরটি নিচে লিখে ফর্ম জমা দিন।`)}
      </p>}

      <FormField
        control={control}
        name="paymentReference"
        render={({ field }) => (
          <FormItem>
            <FormLabel className="text-[#1a3d1a]/80">{t('bKash transaction ID *','বিকাশ রেফারেন্স নম্বর (Transaction ID) *')}</FormLabel>
            <FormControl>
              <Input placeholder={t('For example, 8N7A6B5C4D','যেমন: 8N7A6B5C4D')} className={inputCls} {...field} />
            </FormControl>
            <FormMessage translateError={translateError} />
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name="paymentConfirmedByUser"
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
                {t(`I confirm that I sent ৳${number(amountBdt)} to the bKash number above. *`,
                  `আমি নিশ্চিত করছি যে, আমি উল্লিখিত বিকাশ নম্বরে ৳${number(amountBdt)} Send Money করেছি। *`)}
              </span>
            </label>
            <FormMessage translateError={translateError} />
          </FormItem>
        )}
      />
    </div>
  );
};

export default StepPayment;

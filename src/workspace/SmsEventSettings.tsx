import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FormFields, Panel, useCommand, useText, useWorkspace } from './ui';

const events = [
  ['order_update','Order updates','অর্ডারের আপডেট'],
  ['payment_update','Payment updates','পেমেন্টের আপডেট'],
  ['clinic_booking','Clinic bookings','ক্লিনিক বুকিং'],
  ['clinic_reminder','Clinic reminders','ক্লিনিকের অ্যাপয়েন্টমেন্ট স্মরণ করানো'],
  ['campaign_registration','Campaign registrations','ক্যাম্পেইন নিবন্ধন'],
  ['campaign_reminder','Campaign reminders','ক্যাম্পেইন স্মরণ করানো'],
  ['vaccination_followup','Vaccination follow-ups','টিকার ফলোআপ'],
  ['checkup_followup','Checkup follow-ups','চেকআপের ফলোআপ'],
  ['promotion','Opt-in promotions','সম্মতিভিত্তিক প্রচার'],
] as const;
const path='/settings/sms-events';

export function SmsEventSettings() {
  const t=useText(),cmd=useCommand();
  const query=useWorkspace<{revision:number;value:Record<string,string>}>(path);
  const config=query.data;
  return <Panel title={t('Manor SMS events','ম্যানর এসএমএস বার্তা')}>
    <p>Priyo_Pet · 8809644952017</p>
    <p className="my-3 text-sm text-muted-foreground">{t(
      'Only new events qualify. Sending also requires approved delivery, a matching approved SMS template and current client consent.',
      'শুধু নতুন ইভেন্টের জন্য। পাঠাতে অনুমোদিত সেবা, সংশ্লিষ্ট অনুমোদিত এসএমএস টেমপ্লেট এবং গ্রাহকের বর্তমান সম্মতি প্রয়োজন।')}</p>
    {query.isError?<Button variant="outline" onClick={()=>void query.refetch()}>{t('Could not load. Retry','লোড হয়নি। আবার চেষ্টা করুন')}</Button>
    :!config?<p>{t('Loading…','লোড হচ্ছে…')}</p>
    :<form key={config.revision} onSubmit={async e=>{
      e.preventDefault();
      const enabled=new FormData(e.currentTarget).getAll('enabled');
      if(await cmd.run('patch',path,{revision:config.revision,enabled}))toast.success(t('SMS settings saved','এসএমএস সেটিংস সংরক্ষিত হয়েছে'));
    }}>
      <fieldset disabled={cmd.busy} className="mb-4 grid gap-2 sm:grid-cols-2">
        {events.map(([name,en,bn])=><label key={name} className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
          <input type="checkbox" role="switch" name="enabled" value={name} className="h-5 w-5 accent-primary"
            defaultChecked={!!config.value[name]}/>
          <span>{t(en,bn)}<code className="block break-all text-xs text-muted-foreground">sms_{name}</code></span>
        </label>)}
      </fieldset>
      <Button type="submit" disabled={cmd.busy}>{t('Save SMS settings','এসএমএস সেটিংস সংরক্ষণ করুন')}</Button>
    </form>}
    <details className="mt-5">
      <summary className="cursor-pointer">{t('Link a campaign registration to a verified client','যাচাইকৃত গ্রাহকের সঙ্গে ক্যাম্পেইন নিবন্ধন যুক্ত করুন')}</summary>
      <p className="my-2 text-sm">{t('Confirm guardian identity first. Matching phone numbers alone do not establish consent.',
        'আগে অভিভাবকের পরিচয় যাচাই করুন। শুধু ফোন নম্বর মিললে সম্মতি প্রমাণ হয় না।')}</p>
      <FormFields busy={cmd.busy} submit={t('Link registration','নিবন্ধন যুক্ত করুন')} fields={[
        {name:'campaignId',label:t('Campaign ID','ক্যাম্পেইন আইডি'),required:true},
        {name:'appointmentId',label:t('Appointment ID','অ্যাপয়েন্টমেন্ট আইডি'),required:true},
        {name:'clientId',label:t('Client ID','গ্রাহক আইডি'),required:true},
      ]} run={async(values,form)=>{
        if(await cmd.run('post',path+'/campaign-link',values)){
          toast.success(t('Registration linked','নিবন্ধন যুক্ত হয়েছে'));form.reset();
        }
      }}/>
    </details>
  </Panel>;
}

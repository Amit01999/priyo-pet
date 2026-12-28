import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Loader2, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useCustomerAuth } from '@/contexts/CustomerAuthContext';
import { getApiErrorMessage, type ApiSuccess } from '@/lib/api/client';
import { customerApi } from '@/lib/api/customerClient';
import { postgresWorkspace } from '@/lib/api/publicClient';
import { useAccountLocale } from './AccountLocale';

const inputCls =
  'h-11 rounded-xl border-[#1a3d1a]/15 bg-[#F7FFF8]/60 focus-visible:ring-[#1a3d1a]/25 focus:border-[#1a3d1a]/40 transition-colors';

const profileSchema = z.object({
  name: z.string().trim().min(2, 'name-too-short'),
  phone: z.string().trim().optional(),
  address: z.string().trim().optional(),
  district: z.string().trim().optional(),
});
type ProfileValues = z.infer<typeof profileSchema>;

const requestKind={export:['Data export','তথ্যের কপি'],erasure:['Erasure','তথ্য অপসারণ']} as const;
const requestStatus={review:['Under review','পর্যালোচনাধীন'],declined:['Declined','প্রত্যাখ্যাত'],
  approved:['Approved','অনুমোদিত'],processed:['Processed','প্রক্রিয়া সম্পন্ন']} as const;
type PrivacyRequest={id:string;kind:keyof typeof requestKind;status:keyof typeof requestStatus;created_at:string;downloadable?:boolean};
function PrivacyRequests() {
  const {privateKey}=useCustomerAuth();
  const {t,label}=useAccountLocale();
  const client=useQueryClient();
  const key=privateKey('privacy-requests');
  const path='/customer/privacy-requests';
  const [exportCursor,setExportCursor]=useState<string|null>(null);
  const exportShop=useMutation({mutationKey:privateKey('shop-account-export'),mutationFn:async ()=>{
    const result=(await customerApi.get<ApiSuccess<{next:string|null}>>('/customer/account-export',{
      params:exportCursor?{after:exportCursor}:undefined,
    })).data.data;
    const url=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}));
    const anchor=document.createElement('a');
    anchor.href=url;anchor.download='priyopet-shop-account'+(exportCursor?'-continued':'')+'.json';anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    setExportCursor(result.next);
  },onError:()=>toast.error(t('Account export could not be downloaded.','অ্যাকাউন্টের তথ্য ডাউনলোড করা যায়নি।'))});
  const list=useQuery({queryKey:key,queryFn:async ({signal})=>
    (await customerApi.get<ApiSuccess<{canRequest:boolean;history:PrivacyRequest[]}>>(path,{signal})).data.data});
  const submit=useMutation({
    mutationKey:privateKey('privacy-request-submit'),
    mutationFn:async (kind:PrivacyRequest['kind'])=>(await customerApi.post<ApiSuccess<PrivacyRequest>>(path,{kind})).data.data,
    onSuccess:async ()=>{await client.invalidateQueries({queryKey:key});toast.success(t('Request submitted for review','আবেদন পর্যালোচনার জন্য জমা হয়েছে'));},
  });
  const receive=useMutation({mutationKey:privateKey('privacy-export-download'),mutationFn:async (id:string)=>{
    const response=await customerApi.post<Blob>(path+'/'+id+'/download',{}, {responseType:'blob'});
    const url=URL.createObjectURL(response.data);
    const anchor=document.createElement('a');
    anchor.href=url;
    anchor.download='priyopet-contact-export.json';
    anchor.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  },onSuccess:()=>client.invalidateQueries({queryKey:key})});
  return <section aria-labelledby="account-privacy-title" className="space-y-3 rounded-[20px] border border-[#1a3d1a]/[0.06] bg-white p-6">
    <h2 id="account-privacy-title" className="font-serif-display text-lg text-[#1a3d1a]">{t('Privacy requests','গোপনীয়তার আবেদন')}</h2>
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={exportShop.isPending} onClick={()=>exportShop.mutate()}>
        {exportCursor?t('Download next page of shop data','দোকানের তথ্যের পরের পৃষ্ঠা ডাউনলোড করুন'):t('Download shop account summary','দোকান অ্যাকাউন্টের সারাংশ ডাউনলোড করুন')}
      </Button>
      {exportCursor&&<Button variant="ghost" disabled={exportShop.isPending} onClick={()=>setExportCursor(null)}>{t('Start again','আবার শুরু করুন')}</Button>}
    </div>
    {list.isLoading&&<p role="status">{t('Loading requests…','আবেদন লোড হচ্ছে…')}</p>}
    {list.error&&<p role="alert">{t(getApiErrorMessage(list.error,'Could not load requests'),'আবেদনের তালিকা লোড করা যায়নি')}</p>}
    {list.data&&!list.data.canRequest&&<p>{t('Ask the clinic to verify your account link before submitting an online request.',
      'অনলাইনে আবেদনের আগে ক্লিনিকের মাধ্যমে আপনার অ্যাকাউন্ট সংযোগ যাচাই করুন।')}</p>}
    {list.data?.canRequest&&<div className="flex flex-wrap gap-2">
      {(Object.keys(requestKind) as PrivacyRequest['kind'][]).map(kind=>
        <Button key={kind} type="button" variant="outline" disabled={submit.isPending||
          list.data.history.some(row=>row.kind===kind&&['review','approved'].includes(row.status))}
          onClick={()=>submit.mutate(kind)}>{label(requestKind[kind])}</Button>)}
    </div>}
    {submit.error&&<p role="alert">{t(getApiErrorMessage(submit.error,'Could not submit the request'),'আবেদন জমা দেওয়া যায়নি')}</p>}
    {receive.error&&<p role="alert">{t('Could not download the export','তথ্যের কপি ডাউনলোড করা যায়নি')}</p>}
    {list.data?.history.length===0&&<p className="text-sm text-muted-foreground">{t('No previous requests.','পূর্বের কোনো আবেদন নেই।')}</p>}
    {!!list.data?.history.length&&<ul className="space-y-2 text-sm">{list.data.history.map(row=><li key={row.id} className="flex justify-between gap-3">
      <span>{label(requestKind[row.kind])}</span><span>{label(requestStatus[row.status])}</span>
      {row.downloadable&&<Button variant="outline" size="sm" type="button" disabled={receive.isPending} onClick={()=>receive.mutate(row.id)}>
        {t('Download','ডাউনলোড')}</Button>}
    </li>)}</ul>}
  </section>;
}

const AccountProfile = () => {
  const { customer, refreshProfile } = useCustomerAuth();
  const {t}=useAccountLocale();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: customer?.name ?? '',
      phone: customer?.phone ?? '',
      address: customer?.address ?? '',
      district: customer?.district ?? '',
    },
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitting(true);
    try {
      await refreshProfile(values);
      toast.success(t('Profile saved','প্রোফাইল আপডেট হয়েছে'));
    } catch (err) {
      toast.error(t(getApiErrorMessage(err,'Could not update the profile'),'প্রোফাইল আপডেট করা যায়নি'));
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <div className="max-w-lg space-y-6">
      <div className="flex items-center gap-4">
        <span className="w-14 h-14 rounded-full bg-[#1a3d1a] text-white flex items-center justify-center text-xl font-semibold flex-shrink-0">
          {customer?.name?.[0]?.toUpperCase() ?? 'A'}
        </span>
        <div>
          <h1 className="font-serif-display text-2xl text-[#1a3d1a]">{t('Profile','প্রোফাইল')}</h1>
          <p className="text-sm text-[#1a3d1a]/50">{customer?.name}</p>
        </div>
      </div>

      <div className="bg-white rounded-[20px] border border-[#1a3d1a]/[0.06] shadow-[0_2px_14px_-6px_rgba(26,61,26,0.1)] p-6">
        <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/80">{t('Name','নাম')}</FormLabel>
                  <FormControl>
                    <Input className={inputCls} {...field} />
                  </FormControl>
                  {form.formState.errors.name&&<p role="alert" className="text-sm text-destructive">
                    {t('Enter a name with at least two characters.','অন্তত দুই অক্ষরের নাম লিখুন।')}
                  </p>}
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/80">{t('Mobile number','মোবাইল নম্বর')}</FormLabel>
                  <FormControl>
                    <Input inputMode="tel" className={inputCls} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="address"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/80">{t('Address','ঠিকানা')}</FormLabel>
                  <FormControl>
                    <Input className={inputCls} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="district"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/80">{t('District','জেলা')}</FormLabel>
                  <FormControl>
                    <Input className={inputCls} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <Button
              type="submit"
              disabled={submitting}
              className="bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
            >
              {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              {t('Save','সংরক্ষণ করুন')}
            </Button>
          </form>
        </Form>
      </div>

      <div className="bg-white rounded-[20px] border border-[#1a3d1a]/[0.06] shadow-[0_2px_14px_-6px_rgba(26,61,26,0.1)] p-6">
        <h3 className="font-serif-display text-lg text-[#1a3d1a] mb-2">{t('Email','ইমেইল')}</h3>
        <p className="text-[#1a3d1a]/60 text-sm">{customer?.email}</p>
        {postgresWorkspace&&customer&&<div className="mt-4 border-t pt-4">
          <h3 className="mb-1 font-medium">{t('Customer reference','গ্রাহকের রেফারেন্স')}</h3>
          <p className="mb-2 text-sm text-muted-foreground">{t('Use this reference when asking the clinic to review a record link.',
            'ক্লিনিকের রেকর্ড সংযোগ পর্যালোচনার জন্য এই রেফারেন্সটি দিন।')}</p>
          <code className="break-all text-sm">{customer.id}</code>
        </div>}
      </div>
      {postgresWorkspace&&<PrivacyRequests key={customer?.id}/>}
    </div>
  );
};

export default AccountProfile;

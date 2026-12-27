import {createContext,useContext,useEffect,useSyncExternalStore,type ReactNode} from 'react';
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query';
import {toast} from 'sonner';
import {postgresWorkspace} from '@/lib/api/publicClient';
import {customerApi,customerSession} from '@/lib/api/customerClient';
import type {ApiSuccess} from '@/lib/api/client';
import {useCustomerAuth} from '@/contexts/CustomerAuthContext';

type Language='bn-BD'|'en-BD';
const AccountLanguage=createContext<Language>('bn-BD');
const preferences=new Map<string,Language>();
const listeners=new Set<()=>void>();
const prefix='priyopet:account-locale:'+(postgresWorkspace?'sql:':'shop:');
function subscribe(listener:()=>void) {
  listeners.add(listener);
  window.addEventListener('storage',listener);
  return()=>{listeners.delete(listener);window.removeEventListener('storage',listener);};
}
function savePreference(key:string, language:Language) {
  preferences.set(key,language);
  try {window.localStorage.setItem(key,language);} catch{ /* Browser storage can be unavailable. */ }
  listeners.forEach(listener=>listener());
}
function usePreference(accountId:string) {
  const key=prefix+accountId;
  const {customer,generation,privateKey}=useCustomerAuth();
  const client=useQueryClient();
  const authenticated=postgresWorkspace&&customer?.id===accountId;
  const queryKey=privateKey('locale');
  const path='/customer/preferences/locale';
  const activeAccount=()=>{
    const session=customerSession.getSnapshot();
    return session.user?.id===accountId&&session.generation===generation;
  };
  const locale=useSyncExternalStore(subscribe,()=>{
    try{const value=window.localStorage.getItem(key);return value==='en-BD'?'en-BD':value==='bn-BD'?'bn-BD':preferences.get(key)??'bn-BD';}
    catch{return preferences.get(key)??'bn-BD';}
  });
  const remote=useQuery({queryKey,enabled:authenticated,staleTime:300_000,queryFn:async ({signal})=>{
    const response=await customerApi.get<ApiSuccess<{locale:Language|null}>>(path,{signal});
    return response.data.data;
  }});
  const mutation=useMutation({scope:{id:'customer-locale:'+accountId+':'+generation},mutationFn:async (language:Language)=>{
    if(!activeAccount()) return;
    await customerApi.patch(path,{locale:language});
  },onError:(_error,language)=>{
    if(activeAccount()) toast.error(language==='en-BD'?'Language was changed on this device. Account sync failed.':'এই ডিভাইসে ভাষা পরিবর্তিত হয়েছে। অ্যাকাউন্টে সংরক্ষণ করা যায়নি।');
  }});
  useEffect(()=>{
    if(authenticated&&remote.data?.locale) savePreference(key,remote.data.locale);
  },[authenticated,key,remote.data?.locale]);
  return {locale,changeLocale:(language:Language)=>{
    savePreference(key,language);
    if(authenticated&&activeAccount()){
      void client.cancelQueries({queryKey,exact:true},{revert:false});
      client.setQueryData(queryKey,{locale:language});
      mutation.mutate(language);
    }
  }};
}

export function useAccountLocale() {
  const locale=useContext(AccountLanguage);
  return {locale,t:(en:string,bn:string)=>locale==='en-BD'?en:bn,
    label:(pair:readonly [string,string])=>pair[locale==='en-BD'?0:1]};
}

export function AccountLanguageProvider({accountId,children}:{accountId:string;
  children:(locale:Language,changeLocale:(language:Language)=>void)=>ReactNode}) {
  const {locale,changeLocale}=usePreference(accountId);
  return <AccountLanguage.Provider value={locale}>{children(locale,changeLocale)}</AccountLanguage.Provider>;
}

export function useCommerceLocale() {
  const {customer}=useCustomerAuth();
  const {locale,changeLocale}=usePreference(customer?.id??'public');
  return {locale,changeLocale,t:(en:string,bn:string)=>locale==='en-BD'?en:bn};
}

export function CommerceLanguage({locale,changeLocale}:{locale:Language;changeLocale:(value:Language)=>void}) {
  return <select aria-label={locale==='en-BD'?'Shop language':'দোকানের ভাষা'} value={locale}
    className="h-10 rounded-lg border border-[#1a3d1a]/30 bg-white px-2 text-sm"
    onChange={event=>changeLocale(event.target.value==='en-BD'?'en-BD':'bn-BD')}>
    <option value="bn-BD" lang="bn">বাংলা</option><option value="en-BD" lang="en">English</option>
  </select>;
}

const states:Record<string,string>={
  Confirmed:'নিশ্চিত',Completed:'সম্পন্ন',Validating:'যাচাই চলছে',Reserving:'মজুত সংরক্ষণ চলছে',
  Aborting:'বাতিল হচ্ছে',Aborted:'বন্ধ হয়েছে',Committed:'নথিভুক্ত',
  Pending:'অপেক্ষমান',Approved:'অনুমোদিত',Processing:'প্রক্রিয়াধীন',Shipped:'পাঠানো হয়েছে',
  Delivered:'ডেলিভার হয়েছে',Cancelled:'বাতিল',Verified:'যাচাই করা হয়েছে',Rejected:'প্রত্যাখ্যাত',
  'Pending Verification':'যাচাইয়ের অপেক্ষায়',
};
export function accountState(state:string,locale:Language) {
  return locale==='bn-BD'?(states[state]??state):state;
}

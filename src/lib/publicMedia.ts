import { useQuery } from '@tanstack/react-query';
import { API_BASE_URL,postgresWorkspace,publicApi } from '@/lib/api/publicClient';

type PublicBusiness={displayName:string;phone:string;email:string;address:string;hoursEn:string;hoursBn:string;logoUrl:string|null};
type LocalizedCopy={en:string;bn:string};
type ListingMedia={kind:'category'|'campaign'|'doctor';id:string;name:string;slug:string|null;specialty:string|null;image:string};
type EditorialContent={heading:LocalizedCopy;description:LocalizedCopy;heroImage:string|null;placements:ListingMedia[]};

export function usePublicBusiness() {
  return useQuery({queryKey:['public-business-profile'],enabled:postgresWorkspace,staleTime:30_000,
    queryFn:async()=> (await publicApi.get<{data:PublicBusiness|null}>('/public/business-profile')).data.data});
}

export function usePublicEditorial() {
  return useQuery({queryKey:['public-editorial'],enabled:postgresWorkspace,staleTime:30_000,
    queryFn:async()=> (await publicApi.get<{data:EditorialContent}>('/public/editorial')).data.data});
}

export function localizedCopy(copy:LocalizedCopy|undefined,locale:'bn-BD'|'en-BD') {
  return locale==='bn-BD'?(copy?.bn||copy?.en):(copy?.en||copy?.bn);
}

export function publicClinicPhone(value:string|undefined) {
  const cleaned=value?.trim().replace(/[\s()-]/g,'');
  return cleaned&&/^\+?\d{7,18}$/.test(cleaned)?{number:value!,href:'tel:'+cleaned}:undefined;
}

const mediaPath=/^\/api\/files\/(?:b2-images|product-images)\/[a-f0-9-]{36}$/i;
export function managedMediaUrl(path:string|null|undefined) {
  if(!path||!mediaPath.test(path))return undefined;
  return API_BASE_URL.startsWith('/')?path:new URL(path,API_BASE_URL).toString();
}

export function b2ImageSrcSet(url:string|null|undefined) {
  if(!url)return undefined;
  const b2Path=/^\/api\/files\/b2-images\/[a-f0-9-]{36}$/i;
  const render=(base:string)=>`${base}?width=480 480w, ${base}?width=1280 1280w`;
  if(b2Path.test(url))return render(managedMediaUrl(url)!);
  try {
    const absolute=new URL(url);
    if((absolute.protocol==='https:'||absolute.origin==='http://127.0.0.1:4406')&&b2Path.test(absolute.pathname)&&
      !absolute.search&&!absolute.hash&&!absolute.username&&!absolute.password)return render(url);
  } catch { return undefined; }
}

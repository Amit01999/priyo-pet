import {AsyncLocalStorage} from 'node:async_hooks';

type Area='registry'|'clinical'|'inventory'|'billing'|'communications'|'reports';
type BusinessActor={id:string;source:'staff'|'customer';generation?:number;area?:Area}|{source:'public'|'automation'};
const businessActor=new AsyncLocalStorage<BusinessActor>();

export const currentBusinessActor=()=>businessActor.getStore();
export function withBusinessActor<T>(actor:BusinessActor,callback:()=>T) {
  return businessActor.run(actor,callback);
}

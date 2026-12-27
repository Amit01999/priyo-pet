import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {openPostgres} from '../src/db/postgres/client.js';

type IdRecord = {id:string};
type Family = IdRecord & {pet:IdRecord};
type PriorFixtures = {fixtureDay?:string;'clinic schedule'?:IdRecord;'future doctor availability'?:IdRecord};
type Login = {email:string;password:string;name:string};
const local=new URL('../postgres.local/dev/',import.meta.url);
const fixture=new URL('round06-records.json',local);
const origin='http://127.0.0.1:4406/api';

async function json<T>(file:URL,fallback?:T):Promise<T> {
  try{return JSON.parse(await readFile(file,'utf8')) as T;}
  catch(error){
    if((error as NodeJS.ErrnoException).code==='ENOENT'&&fallback!==undefined)return fallback;
    throw error;
  }
}
function dayOffset(day:string,offset:number) {
  return new Date(Date.parse(day)+offset*86400000).toISOString().slice(0,10);
}
const timestamp=(day:string,time:string)=>new Date(day+'T'+time+':00+06:00').toISOString();

async function main() {
  if(process.argv[2]!=='dev')throw new Error('Run with the explicit dev target');
  const env=new Map((await readFile(new URL('local-demo.env',local),'utf8')).trim().split(/\r?\n/).map(line=>{
    const index=line.indexOf('=');
    return [line.slice(0,index),line.slice(index+1)];
  }));
  if(env.get('PRIYOPET_SQL_ISOLATED')!=='1'||env.get('NODE_ENV')!=='development')throw new Error('Isolated development profile required');
  const db=await openPostgres('dev',{POSTGRES_DATABASE_URL:env.get('POSTGRES_DATABASE_URL')});
  try{
    const readiness=await fetch(origin+'/readiness',{redirect:'error'});
    if(!readiness.ok)throw new Error('Start the isolated API first');
    const accounts=await json<Record<string,Login>>(new URL('demo-logins.json',local));
    const state=await json<Record<string,unknown>>(fixture,{});
    const prior=await json<PriorFixtures>(new URL('demo-records.json',local),{});
    const progress=()=>writeFile(fixture,JSON.stringify(state,null,2)+'\n');
    async function record<T>(key:string,create:()=>Promise<T>):Promise<T> {
      if(Object.hasOwn(state,key))return state[key] as T;
      const item=await create();
      state[key]=item??true;
      await progress();
      return item;
    }
    const tokens=new Map<string,string>();
    async function send<T=IdRecord>(path:string,role?:string,method='GET',body?:unknown):Promise<T> {
      const response=await fetch(origin+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{...(role?{Authorization:'Bearer '+tokens.get(role)}:{}),...(body?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined});
      const data=await response.json() as {success:boolean;errorCode?:string;data:T};
      if(!response.ok||data.success!==true)throw new Error(method+' '+path+' returned '+response.status+' '+(data.errorCode??''));
      return data.data;
    }
    const ws=<T=IdRecord>(path:string,role:string,method='GET',body?:unknown)=>send<T>('/workspace'+path,role,method,body);
    async function login(role:string,account:Login,expected=role) {
      if(!account.email.endsWith('.priyopet.demo@example.test'))throw new Error('Only the synthetic demonstration account is allowed');
      const result=await send<{admin?:IdRecord&{email:string;role:string};accessToken?:string}>(
        '/admin/auth/login',undefined,'POST',{email:account.email,password:account.password});
      if(result.admin?.role!==expected||result.admin.email!==account.email||typeof result.accessToken!=='string')
        throw new Error('Synthetic staff identity could not be verified');
      tokens.set(role,result.accessToken);
      return result.admin;
    }
    const admin=await login('admin',accounts.admin);
    await login('manager',accounts.manager);
    await login('receptionist',accounts.receptionist);
    const primary=await login('doctor',accounts.doctor);
    const extraFile=new URL('round06-staff.json',local);
    const extra=await json<Login>(extraFile,{email:'round06.doctor.priyopet.demo@example.test',
      password:'Priyo-'+randomBytes(12).toString('hex')+'!7',name:'Demo · Dr. সামিরা রহমান'});
    await writeFile(extraFile,JSON.stringify(extra,null,2)+'\n');
    await record('secondaryDoctor',async()=>{
      const {rows}=await db.pool.query('SELECT public_id FROM priyopet_identity.accounts WHERE email=$1 AND staff_role=$2',[extra.email,'doctor']);
      if(rows.length)return {id:rows[0].public_id};
      return ws('/staff','admin','POST',{...extra,role:'doctor'});
    });
    const secondary=await login('secondDoctor',extra,'doctor');
    await record('secondaryRegistration',()=>ws('/doctors/'+secondary.id+'/profile','admin','PATCH',{
      registration:'DEMO-R06-NOT-A-LICENSE',specialty:'Synthetic general care',
    }));
    const staff={admin,primary,secondary};
    const dateParts=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Dhaka'}).formatToParts(new Date());
    const current=['year','month','day'].map(part=>dateParts.find(item=>item.type===part)?.value).join('-');
    const day=typeof state.day==='string'?state.day:current;
    state.day=day;
    await progress();
    const names=['আসমা হক','Samira Rahman','তারেক আহমেদ','Nabila Sultana','সুমাইয়া নাসরিন','Arif Chowdhury',
      'মো. রায়হান কবির','Priya Das','মাহিরা ইসলাম','Ayesha Mahmood','নূর ই জান্নাত','Tanvir Hossain'];
    const pets=['মিঠু','Ginger','কুটুস','Olive','বৃষ্টি','Mochi','চাঁদ','Teddy','লিচু','Poppy','মেঘ','Peanut'];
    const families:Family[]=[];
    for(let i=0;i<36;i++){
      const n=String(i+1).padStart(2,'0');
      const family=await record('family-'+n,()=>ws<Family>('/clients','receptionist','POST',{
        name:names[i%names.length]+' · Demo '+n,phone:'01700001'+String(i).padStart(3,'0'),
        email:'round06.family'+n+'.priyopet.demo@example.test',locale:i%2?'en-BD':'bn-BD',
        address:i%2?'Synthetic home, Sonadanga, Khulna':'নমুনা ঠিকানা, সোনাডাঙ্গা, খুলনা',
        pet:{name:pets[i%pets.length]+' '+n,species:i%3?'Cat':'Dog',sex:i%2?'female':'male',breed:i%3?'Domestic Shorthair':'Mixed breed'},
      }));
      families.push(family);
      if(i<18)await record('pet-second-'+n,()=>ws('/clients/'+family.id+'/pets','receptionist','POST',{
        name:pets[(i+3)%pets.length]+' '+n+'B',species:i%3?'Dog':'Cat',sex:'unknown',
      }));
    }
    console.info('Added 36 synthetic families and 54 pets');
    const supplierNames=['Demo · Rupsha Clinical Supply','Demo · খুলনা প্রাণিসেবা সরবরাহ','Demo · Gateway Pet Distributors'];
    const suppliers:IdRecord[]=[];
    for(const [index,name] of supplierNames.entries())suppliers.push(await record('supplier-'+index,
      ()=>ws('/suppliers','manager','POST',{name,address:'Synthetic supplier, Khulna'})));
    const cat=await record('category',()=>send<{_id:string}>('/admin/shop/categories','admin','POST',{
      name:'Demo · Care and home',slug:'round06-demo-care',
    }));
    const supplies=['Sterile saline rinse','Gauze dressing','Absorbent pad','Oral hydration sachet','Protective wrap','Sample wound-care kit',
      'Specimen transport pack','Dressing tape','Soft restraint wrap','Disposable clinic apron','Veterinary examination glove','Synthetic care label'];
    const shop=['Feeding bowl','Grooming brush','Travel litter tray','Cat food refill','Pet carrier liner','Collar','Cleaning mat',
      'Water bowl','Pet travel mat','Scratching pad','Lead','Comfort blanket'];
    const medicines:IdRecord[]=[];
    for(let i=0;i<37;i++){
      const n=String(i+1).padStart(2,'0');
      medicines.push(await record('medicine-'+n,()=>ws('/medicines','manager','POST',{
        sku:'R06-MD-'+n,name:'Demo · '+supplies[i%supplies.length]+' '+n,unit:['pack','piece','sachet'][i%3],
        category:'Demo care supplies',type:'Synthetic catalogue item',price:(85+i*7.5).toFixed(2),lowUnits:4+i%6,
      })));
      if(i<36)await record('product-'+n,()=>send('/admin/shop/products','admin','POST',{
        name:'Demo · '+shop[i%shop.length]+' '+n,slug:'round06-demo-product-'+n,categoryId:cat._id,
        description:'Synthetic item for the local PriyoPet review.',
        ...(i%7===0?{hasVariants:true,variants:[
          {label:'Small',priceRegular:340,priceDiscounted:295,stock:9},
          {label:'Large',priceRegular:485,priceDiscounted:430,stock:4},
        ]}:{priceRegular:180+i*34,priceDiscounted:160+i*33,stock:i%8===0?0:4+i%21}),
      }));
    }
    console.info('Added 37 pharmacy items and 36 shop products');
    await record('archived-receiving-fixture',async()=>{
      const client=await db.pool.connect();
      try {
        await client.query('BEGIN');
        const {rows:[actor]}=await client.query("SELECT id FROM priyopet_identity.accounts WHERE email=$1 AND staff_role='manager'",[accounts.manager.email]);
        if(!actor)throw new Error('Synthetic manager could not be verified');
        for(const [i,supplier] of suppliers.entries()){
          const reference='DEMO-R06-RECEIVED-'+(i+1);
          const {rows:[purchase]}=await client.query(`INSERT INTO priyopet_workspace.purchases(supplier_id,vendor_reference,purchased_on,recorded_by)
            SELECT id,$2,$3::date,$4 FROM priyopet_workspace.suppliers WHERE id=$1 AND name LIKE 'Demo · %'
            ON CONFLICT(supplier_id,vendor_reference) DO NOTHING RETURNING id`,[supplier.id,reference,dayOffset(day,-14-35*i),actor.id]);
          if(!purchase)continue;
          for(let j=i;j<medicines.length;j+=suppliers.length){
            const quantity=j%5===0?2:10+(j*5)%38;
            const expires=dayOffset(day,j%8===0?-3:j%3===0?18:110+j);
            const cost=4600+j*350;
            const {rows:[lot]}=await client.query(`INSERT INTO priyopet_workspace.stock_lots
              (medicine_id,purchase_id,lot_number,expires_on,purchase_unit,units_per_purchase,cost_minor,on_hand,state)
              SELECT id,$2,$3,$4,'pack',1,$5,$6,$7 FROM priyopet_workspace.medicines WHERE id=$1 AND sku LIKE 'R06-MD-%' RETURNING id`,
              [medicines[j].id,purchase.id,'DEMO-R06-LOT-'+(j+1),expires,cost,quantity,j%8===0||j%9===0?'quarantine':'sellable']);
            await client.query(`INSERT INTO priyopet_workspace.stock_movements(lot_id,operation_key,units,kind,cost_minor,actor,reason)
              VALUES($1,$2,$3,'purchase',$4,$5,'Synthetic historical receipt imported for local UI review')`,
              [lot.id,'purchase:'+lot.id,quantity,cost,actor.id]);
          }
        }
        await client.query('COMMIT');
        return true;
      } catch(error){await client.query('ROLLBACK');throw error;}
      finally{client.release();}
    });
    const service=await record('service',()=>ws('/services','manager','POST',{
      code:'DEMO-R06-CARE',label:'Demo · Follow-up consultation',price:'725.00',
    }));
    const counts=[8,6,5,3,3];
    for(const [group,offset] of [0,2,8,-33,-68].entries()){
      const scheduledDay=dayOffset(day,offset);
      for(let index=0;index<counts[group];index++){
        const key=group+'-'+index;
        const role=index%2?'doctor':'secondDoctor';
        const doctorId=role==='doctor'?staff.primary.id:staff.secondary.id;
        const family=families[(group*7+index)%families.length];
        const startHour=offset===0&&role==='doctor'?15:9;
        const availability=await record('schedule-'+group+'-'+role,async()=>{
          if(role==='doctor'&&prior.fixtureDay){
            if(scheduledDay===prior.fixtureDay&&prior['clinic schedule'])return prior['clinic schedule'];
            if(scheduledDay===dayOffset(prior.fixtureDay,2)&&prior['future doctor availability'])return prior['future doctor availability'];
          }
          return ws('/schedules','manager','POST',{
            doctorId,startsAt:timestamp(scheduledDay,String(startHour).padStart(2,'0')+':00'),endsAt:timestamp(scheduledDay,'19:00'),
          });
        });
        const start=startHour*60+Math.floor(index/2)*40;
        const minutes=(value:number)=>String(Math.floor(value/60)).padStart(2,'0')+':'+String(value%60).padStart(2,'0');
        const appointment=await record('appointment-'+key,()=>ws('/appointments','receptionist','POST',{
          scheduleId:availability.id,petId:family.pet.id,type:index%2?'Wellness review':'Follow-up',
          reason:'Synthetic review appointment',startsAt:timestamp(scheduledDay,minutes(start)),endsAt:timestamp(scheduledDay,minutes(start+25)),
        }));
        if(offset>0)continue;
        if(offset===0&&index===6){
          await record('cancelled-'+key,()=>ws('/appointments/'+appointment.id+'/status','receptionist','PATCH',{status:'cancelled',revision:0}));
          continue;
        }
        if(offset===0&&index>5)continue;
        await record('checked-in-'+key,()=>ws('/appointments/'+appointment.id+'/status','receptionist','PATCH',{status:'checked_in',revision:0}));
        if(offset===0&&index>2)continue;
        const visit=await record('visit-'+key,()=>ws('/appointments/'+appointment.id+'/visit',role,'POST'));
        await record('measurement-'+key,()=>ws('/visits/'+visit.id+'/measurements',role,'POST',{weight:(3.4+index*1.75).toFixed(2)}));
        await record('care-'+key,()=>ws('/visits/'+visit.id+'/preventive',role,'POST',{
          category:index%2?'vaccination':'follow_up',label:index%2?'Demo historical vaccination entry':'Demo follow-up date',
          dueOn:dayOffset(day,3+index),note:'Fictional clinical record for UI review only.',
        }));
        if(index===0)await record('prescription-'+key,()=>ws('/visits/'+visit.id+'/prescriptions',role,'POST',{
          directions:'Synthetic record. Do not dispense.',items:[
            {medicine:'Training placeholder',strength:'Demo only',dose:'None',frequency:'Not applicable',duration:'Not applicable'},
          ],
        }));
        await record('finalized-'+key,()=>ws('/visits/'+visit.id,role,'PATCH',{
          symptoms:'Synthetic consultation note',diagnosis:'Demo record only',notes:'No medical advice or treatment plan.',
          revision:0,finalize:true,
        }));
        await record('billing-'+key,()=>ws('/invoices','receptionist','POST',{
          key:randomUUID(),clientId:family.id,visitId:visit.id,lines:[{kind:'service',serviceId:service.id,quantity:1}],
        }));
      }
    }
    if(current===dayOffset(day,1)) {
      // Allow a review that crosses Dhaka midnight to retain both days of fixtures.
      for(let index=0;index<5;index++) {
        const key='next-day-'+current+'-'+index;
        const role=index%2?'secondDoctor':'doctor';
        const doctorId=role==='doctor'?staff.primary.id:staff.secondary.id;
        const schedule=await record('next-day-schedule-'+current+'-'+role,()=>ws('/schedules','manager','POST',{
          doctorId,startsAt:timestamp(current,'09:00'),endsAt:timestamp(current,'16:00'),
        }));
        const hour=String(9+Math.floor(index/2)).padStart(2,'0');
        const family=families[index+19];
        const appointment=await record(key,()=>ws('/appointments','receptionist','POST',{
          scheduleId:schedule.id,petId:family.pet.id,type:'Demo wellness review',
          reason:'Synthetic appointment for the current Dhaka workday',
          startsAt:timestamp(current,hour+':00'),endsAt:timestamp(current,hour+':30'),
        }));
        if(index<3)await record(key+'-arrived',()=>ws('/appointments/'+appointment.id+'/status','receptionist','PATCH',{
          status:'checked_in',revision:0,
        }));
        if(index===0)await record(key+'-visit',()=>ws('/appointments/'+appointment.id+'/visit',role,'POST'));
      }
    }
    console.info('Round 6 synthetic dataset ready. Application policy flags were not modified.');
  } finally {await db.close();}
}
void main().catch(error=>{console.error(error instanceof Error?error.message:'Synthetic demo operation failed');process.exitCode=1;});

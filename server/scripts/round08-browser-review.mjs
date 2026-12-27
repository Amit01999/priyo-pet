import {spawn} from 'node:child_process';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setTimeout as pause} from 'node:timers/promises';

const mode='screenshots';
const smoke=process.argv.includes('--round081-smoke');
const root=new URL(smoke?'../../docs/upgrade/round-08-01-vercel-readiness/':'../../docs/upgrade/round-08-production-readiness/',import.meta.url);
const out=new URL(mode+'/',root);
const profile=new URL('../postgres.local/round08-integration/round08-chromium-'+Date.now()+'/',import.meta.url);
await mkdir(out,{recursive:true});
await mkdir(profile);
const accounts=JSON.parse(await readFile(new URL('../postgres.local/round08-integration/browser-accounts.json',import.meta.url),'utf8'));
if(Object.values(accounts).some(account=>!account.email.endsWith('@example.test')))throw Error('Use only generated rehearsal accounts');
const frontend='http://127.0.0.1:5177';
const browser=spawn(process.env.PRIYOPET_ROUND08_CHROME??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--no-first-run','--disable-gpu','--disable-background-networking','--disable-component-update',
  '--disable-sync','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--remote-debugging-port=0','--user-data-dir='+fileURLToPath(profile),'about:blank',
],{stdio:'ignore',windowsHide:true});

let socket;
const pending=new Map();
let next=0;
const targetRole=process.argv.slice(2).find(arg=>!arg.startsWith('--'));
const observations='round08-'+(targetRole?.split(',')[0]??'all')+'.json';
const results=[];
async function until(task,message,attempts=125) {
  for(let i=0;i<attempts;i++){
    const result=await task().catch(()=>false);
    if(result)return result;
    await pause(220);
  }
  throw new Error(message);
}
function ask(method,params={},sessionId) {
  const id=++next;
  return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject});
    socket.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
  });
}
async function evalIn(session,expression) {
  const result=await ask('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},session);
  if(result.exceptionDetails)throw Error('Browser evaluation failed');
  return result.result.value;
}
async function context() {
  const {browserContextId}=await ask('Target.createBrowserContext');
  const {targetId}=await ask('Target.createTarget',{url:'about:blank',browserContextId});
  const {sessionId}=await ask('Target.attachToTarget',{targetId,flatten:true});
  return {id:browserContextId,session:sessionId};
}
async function size(session,width,height) {
  await ask('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false},session);
}
async function go(session,url,criterion) {
  await ask('Page.navigate',{url},session);
  try {
    await until(()=>evalIn(session,'location.href==='+JSON.stringify(url)+' && ('+criterion+')'),'Screen unavailable');
  } catch (error) {
    const info=await evalIn(session,"[location.pathname,document.readyState,!!document.querySelector('input[type=email]'),document.querySelector('#root')?.childElementCount,!!document.querySelector('vite-error-overlay')]");
    throw Error(error.message+' '+JSON.stringify(info));
  }
  await evalIn(session,'document.fonts.ready.then(()=>true)').catch(()=>false);
  await pause(150);
}
async function capture(session,name,{full=true}={}) {
  await ask('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]},session);
  await evalIn(session,'document.fonts.ready.then(()=>true)');
  await pause(340);
  await evalIn(session,`(() => {
    const adminMail=document.querySelector('.clinic-admin [data-sidebar=footer] p');if(adminMail)adminMail.style.visibility='hidden';
    const texts=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let node;
    window.__round06Redactions=[];
    while((node=texts.nextNode()))if(/[a-z.]+\\.priyopet\\.demo@example\\.test/i.test(node.nodeValue)&&!node.parentElement?.matches('script,style')){
      window.__round06Redactions.push([node,node.nodeValue]);node.nodeValue=node.nodeValue.replace(/[a-z.]+\\.priyopet\\.demo@example\\.test/gi,'[demo login hidden]');
    }
    return true;
  })()`);

  const view=await ask('Page.getLayoutMetrics',{},session);
  const viewport=view.cssLayoutViewport, content=view.cssContentSize;
  const {data}=await ask('Page.captureScreenshot',{format:'jpeg',quality:86,captureBeyondViewport:true,
    clip:{x:0,y:0,width:viewport.clientWidth,height:full?Math.min(11000,Math.max(content.height,viewport.clientHeight)):viewport.clientHeight,scale:1}},session);
  await writeFile(new URL(name+'.jpg',out),Buffer.from(data,'base64'));
  await evalIn(session,'(window.__round06Redactions??[]).forEach(([node,text])=>{node.nodeValue=text});true').catch(()=>false);
}
async function locale(session,lang,customer) {
  const script=`(() => {
    const select=Array.from(document.querySelectorAll('select')).find(node=>
      Array.from(node.options).some(option=>option.value==='bn-BD')&&Array.from(node.options).some(option=>option.value==='en-BD'));
    if(!select)return false;
    if(select.value!==${JSON.stringify(lang)}){
      select.value=${JSON.stringify(lang)};select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    return true;
  })()`;
  const rootSelector=customer?'main,h1':'.priyopet-workspace,.clinic-admin';
  await until(()=>evalIn(session,script),'Language control unavailable');
  await until(()=>evalIn(session,`Boolean(document.querySelector(${JSON.stringify(rootSelector)})?.closest('[lang="${lang}"]')||document.documentElement.lang==='${lang}')`),'Language did not apply').catch(()=>false);
  await pause(250);
}
async function login(session,role) {
  const account=accounts[role], customer=role==='customer';
  await go(session,frontend+(customer?'/account/login':'/admin/login'),"Boolean(document.querySelector('input[type=email]'))");

  await evalIn(session,`(() => {
    const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
    for(const [type,value] of Object.entries(${JSON.stringify({email:account.email,password:account.password})})){
      const field=document.querySelector('input[type='+type+']');
      set.call(field,value); field.dispatchEvent(new Event('input',{bubbles:true}));
    }
    document.querySelector('form button[type=submit]').click();
    return true;
  })()`);
  await until(()=>evalIn(session,customer?"location.pathname==='/account' && Boolean(document.querySelector('main h1'))":
    "location.pathname==='/admin/workspace' && Boolean(document.querySelector('main h1'))"),'Login failed');
}
async function bounds(session) {
  return evalIn(session,`({pageWidth:document.documentElement.clientWidth,
    scrollWidth:document.documentElement.scrollWidth,heading:document.querySelector('main h1,h1')?.textContent?.trim()??'',
    alerts:Array.from(document.querySelectorAll('main [role=alert]')).map(el=>el.textContent.trim()).slice(0,3),
    lang:document.querySelector('main h1,h1')?.closest('[lang]')?.lang??document.documentElement.lang})`);
}
async function clickText(session,text) {
  return evalIn(session,`(() => {
    const button=Array.from(document.querySelectorAll('button')).find(el=>el.textContent.trim()===${JSON.stringify(text)});
    if(!button||button.disabled)return false;
    button.click();return true;
  })()`);
}

const workspace='/admin/workspace?view=';
const find=async(s,selector)=>until(()=>evalIn(s,'Boolean(document.querySelector('+JSON.stringify(selector)+'))'),'Missing control '+selector);
const click=async(s,name)=>until(()=>clickText(s,name),'Missing action '+name);
async function edit(s,selector,value) {
  await find(s,selector);
  await evalIn(s,`(()=>{const el=document.querySelector(${JSON.stringify(selector)});
    const setter=Object.getOwnPropertyDescriptor(el instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set;
    setter.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
}
async function benchmark(s) {
  const field='input[aria-label*="Search by client"]';
  await go(s,frontend+workspace+'clients&section=directory','Boolean(document.querySelector('+JSON.stringify(field)+'))');
  const cases=[['Guardian 11999','Guardian 11999'],['অভিভাবক 11998','অভিভাবক 11998'],['Pet 0011999','Guardian 11999'],['পোষা 0011998','অভিভাবক 11998'],['+8801790011999','Guardian 11999'],['01790011998','অভিভাবক 11998']];
  const samples=[];
  for(let pass=0;pass<3;pass++){
    for(const [query,expected] of cases){
      const elapsed=await evalIn(s,`new Promise(resolve=>{
        const field=document.querySelector(${JSON.stringify(field)});
        const term=${JSON.stringify(query)},wanted=${JSON.stringify(expected)};
        const start=performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,term);
        field.dispatchEvent(new Event('input',{bubbles:true}));
        function check(){if(document.querySelector('main')?.innerText.includes(wanted)&&field.value===term){
          requestAnimationFrame(()=>resolve(Math.round(performance.now()-start)));return;}
          if(performance.now()-start>10000){resolve(-1);return;}requestAnimationFrame(check);}
        requestAnimationFrame(check);
      })`);
      if(elapsed<0)throw Error('No result for synthetic search '+query);
      samples.push({pass,query,ms:elapsed});
    }
  }
  results.push({role:'receptionist',check:'Search input to browser paint',samples});
  const key=String(Date.now()).slice(-6);
  await go(s,frontend+workspace+'clients&section=registration','Boolean(document.querySelector('+JSON.stringify('input[name="pet.name"]')+'))');
  const started=Date.now();
  for(const [name,value] of Object.entries({name:'Round08 Intake '+key,phone:'01895'+key,'pet.name':'Synthetic patient '+key,'pet.species':'Fixture','pet.intakeWarning':'Guardian-reported test warning'})){
    await edit(s,'[name="'+name+'"]',value);
  }
  await click(s,'Register client');
  await find(s,'input[type=file]');
  await until(()=>evalIn(s,"document.body.innerText.includes('Guardian-reported test warning')"),'Missing intake warning');
  const file=await evalIn(s,`(()=>{const input=document.querySelector('input[type=file]');const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aJX0AAAAASUVORK5CYII='),x=>x.charCodeAt(0));const transfer=new DataTransfer();transfer.items.add(new File([bytes],'sample.png',{type:'image/png'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
  if(!file)throw Error('Photo attachment failed');
  await click(s,'Upload');
  await until(()=>evalIn(s,"document.body.innerText.includes('Preview')"),'Missing persisted photo');
  const path=await evalIn(s,'location.href');
  await go(s,path,"document.body.innerText.includes('Guardian-reported test warning')&&document.body.innerText.includes('Preview')");
  results.push({role:'receptionist',check:'Registration with photo and reported concern, including reload',ms:Date.now()-started});
  await click(s,'Preview');
  await until(()=>evalIn(s,"Boolean(document.querySelector('[role=dialog] img[src^=blob]')?.naturalWidth)"),'Photo preview failed');
}
async function campaign(s) {
  const path=frontend+'/campaigns/rabies-vaccination-2026';
  await go(s,path,"Boolean(document.querySelector('#appointment-form form'))");
  await locale(s,'en-BD',true);
  const base='#appointment-form form ';
  const choose=async(sel)=>{await find(s,base+sel);await evalIn(s,'document.querySelector('+JSON.stringify(base+sel)+').click();true');};
  const next=async()=>click(s,'Next');
  await next();
  await until(()=>evalIn(s,"document.querySelector('#appointment-form').textContent.includes('Enter your full name.')"),'English validation missing');
  const key=String(Date.now()).slice(-6);
  for(const [field,value] of Object.entries({guardianName:'Synthetic guardian',mobileNumber:'01695'+key,email:'fixture.'+key+'@example.test'}))await edit(s,base+'[name="'+field+'"]',value);
  await next();
  await edit(s,base+'[name=petName]','Synthetic pet '+key);
  await choose('button[role=checkbox]');
  await choose('button[role=radio][value=male]');
  await choose('button[role=radio][value=gt_3y]');
  await edit(s,base+'[name=weight]','Synthetic weight');
  await edit(s,base+'[name=colorMarkings]','Grey');
  await next();
  await edit(s,base+'textarea','No');
  await choose('button[role=radio][value=healthy]');
  await next();
  await choose('button[role=radio]');
  await choose('[role=listbox] button:not(:disabled)');
  await choose('button[role=radio][value=facebook]');
  await next();
  await choose('button[role=checkbox]');
  await next();
  await edit(s,base+'[name=paymentReference]','FIXTURE'+key);
  await choose('button[role=checkbox]');
  await click(s,'Submit appointment request');
  await until(()=>evalIn(s,"document.querySelector('#appointment-form').textContent.includes('pending payment verification')"),'Booking submission did not return pending status');
  results.push({role:'customer',check:'Open campaign form validation, submission and pending payment in isolated fixture'});
}
try {
  const [port,path]=(await until(()=>readFile(new URL('DevToolsActivePort',profile),'utf8'),'Chrome unavailable')).split(/\r?\n/);
  socket=new WebSocket('ws://127.0.0.1:'+port+path);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  socket.addEventListener('message',event=>{
    const data=JSON.parse(event.data), waiter=pending.get(data.id);
    if(!waiter)return;
    pending.delete(data.id);
    if(data.error)waiter.reject(Error(data.error.message));else waiter.resolve(data.result);
  });

  for(const role of ['superadmin','admin','doctor','manager','receptionist','customer']){
    if(targetRole&&!targetRole.split(',').includes(role))continue;
    const {id,session}=await context();
    try{
      await size(session,1440,900);
      await login(session,role);
      await locale(session,'en-BD',role==='customer');
      for(const [width,height] of [[1440,900],[768,1024],[390,844]]){
        await size(session,width,height);
        await pause(300);
        const screen=await bounds(session);
        results.push({role,check:'dashboard',width,overflow:screen.scrollWidth-screen.pageWidth,heading:screen.heading});
      }
      await size(session,1440,900);
      if(!smoke&&role==='receptionist')await benchmark(session);
      if(!smoke&&role==='customer')await campaign(session);
      if(role==='doctor'||role==='receptionist'){
        await go(session,frontend+workspace+'reports&section=commissions',"Boolean(document.querySelector('main h1'))");
        await pause(450);
        if(await evalIn(session,"document.querySelector('main').innerText.includes('Commission rates')"))throw Error('Restricted reports were displayed');
        results.push({role,check:'Restricted financial view unavailable'});
      }
    }catch(error){results.push({role,error:error.message});}
    finally{
      await ask('Target.disposeBrowserContext',{browserContextId:id});
      await writeFile(new URL(observations,out),JSON.stringify(results,null,2)+'\n');
    }
    console.log(role+' finished');
  }
}finally{socket?.close();browser.kill();}
if(results.some(row=>row.error||row.overflow>0))process.exitCode=1;

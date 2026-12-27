import {useDeferredValue,useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronRight,ChevronsUpDown,Menu,PanelLeftClose,PanelLeftOpen,Search,type LucideIcon} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '@/components/ui/dialog';
import {Sheet,SheetContent,SheetDescription,SheetTitle} from '@/components/ui/sheet';
import {DropdownMenu,DropdownMenuContent,DropdownMenuItem,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {dhakaToday,useText,useWorkspace,type Row} from './ui';

type Destination={key:string;title:string;Icon:LucideIcon;href:string};
type Group={name:string;items:Destination[]};

function Rail({groups,current,clinic,compact,onNavigate}:{groups:Group[];current?:string;clinic:string;
  compact?:boolean;onNavigate?:()=>void}) {
  const t=useText();
  return <>
    <Link to="/admin/workspace" className="workspace-brand" onClick={onNavigate} title={clinic}>
      <img src="/logo1.png" alt="" width="36" height="36"/>
      <span className="workspace-rail-label">{clinic}</span>
      {compact&&<span className="sr-only">{clinic}</span>}
    </Link>
    <nav aria-label={t('Workspace navigation','কর্মক্ষেত্রের নেভিগেশন')} className="workspace-nav">
      {groups.filter(group=>group.items.length>0).map(group=><div key={group.name} className="workspace-nav-group">
        <p className="workspace-nav-label">{group.name}</p>
        {group.items.map(({key,title,Icon,href})=><Link key={key} to={href} onClick={onNavigate}
          title={compact?title:undefined} aria-label={title} aria-current={current===key?'page':undefined}>
          <Icon size={18} aria-hidden="true"/><span className="workspace-rail-label">{title}</span>
        </Link>)}
      </div>)}
    </nav>
  </>;
}

function SearchWorkspace({open,onOpen,items,registry,doctor}:{open:boolean;onOpen:(open:boolean)=>void;
  items:Destination[];registry:boolean;doctor:boolean}) {
  const t=useText();
  const [input,setInput]=useState('');
  const value=useDeferredValue(input.trim());
  const clients=useWorkspace<{data:Row[]}>(open&&registry&&value.length>=2?'/clients?'+new URLSearchParams({search:value,limit:'8'}):null);
  const appointments=useWorkspace<Row[]>(open&&doctor&&value.length>=2?'/appointments?date='+dhakaToday():null);
  const matching=items.filter(item=>item.title.toLocaleLowerCase().includes(value.toLocaleLowerCase()));
  const records=(clients.data?.data??[]).map(row=>({id:row.id,label:row.name,
    href:'/admin/workspace?'+new URLSearchParams({view:'clients',section:'record',client:String(row.id)})}));
  const assigned=(appointments.data??[]).filter(row=>String(row.pet).toLocaleLowerCase().includes(value.toLocaleLowerCase()))
    .slice(0,8).map(row=>({id:row.id,label:row.pet,href:'/admin/workspace?view=calendar&section=queue'+
      (row.visit_id?'&visit='+encodeURIComponent(String(row.visit_id)):'')}));
  const close=()=>{setInput('');onOpen(false);};
  return <Dialog open={open} onOpenChange={next=>{if(!next)close();else onOpen(true);}}>
    <DialogContent className="max-w-[min(94vw,36rem)]">
      <DialogHeader><DialogTitle>{t('Find in workspace','কর্মক্ষেত্রে খুঁজুন')}</DialogTitle>
        <DialogDescription>{registry?t('Search modules, clients, phone numbers or pet names.','বিভাগ, অভিভাবক, ফোন নম্বর বা পোষা প্রাণীর নাম খুঁজুন।'):
          doctor?t('Search modules or your assigned patients today.','বিভাগ বা আজকের নির্ধারিত রোগী খুঁজুন।'):
          t('Search modules available to your role.','আপনার ভূমিকার জন্য উপলব্ধ বিভাগ খুঁজুন।')}</DialogDescription>
      </DialogHeader>
      <Input value={input} maxLength={160} aria-label={t('Search query','অনুসন্ধান')} onChange={event=>setInput(event.target.value)}/>
      <div className="max-h-72 overflow-y-auto space-y-1">
        {matching.map(({key,title,Icon,href})=><Link key={key} to={href} onClick={close}
          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-slate-100 focus-visible:outline"><Icon size={16}/>{title}</Link>)}
        {[...records,...assigned].map(({id,label,href})=><Link key={id} to={href} onClick={close}
          className="block rounded-md px-3 py-2 text-sm hover:bg-slate-100 focus-visible:outline">{label}</Link>)}
        {(clients.isLoading||appointments.isLoading)&&<p role="status" className="p-2 text-sm">{t('Searching…','খোঁজা হচ্ছে…')}</p>}
        {(clients.isError||appointments.isError)&&<p role="alert" className="p-2 text-sm text-destructive">{t('Could not search records.','রেকর্ড অনুসন্ধান করা যায়নি।')}</p>}
        {!matching.length&&!records.length&&!assigned.length&&!clients.isFetching&&!appointments.isFetching&&
          <p className="p-2 text-sm text-muted-foreground">{t('No matching results.','মিল পাওয়া যায়নি।')}</p>}
      </div>
    </DialogContent>
  </Dialog>;
}

export function WorkspaceChrome({groups,current,clinic,name,role,language,onLanguage,languageBusy,logout,registry,doctor,children}:{
  groups:Group[];current?:Destination;clinic:string;name:string;role:string;language:'bn-BD'|'en-BD';
  onLanguage:(value:'bn-BD'|'en-BD')=>void;languageBusy:boolean;logout:()=>void;registry:boolean;doctor:boolean;children:React.ReactNode;
}) {
  const t=useText();
  const [compact,setCompact]=useState(false);
  const [mobile,setMobile]=useState(false);
  const [search,setSearch]=useState(false);
  useEffect(()=>{
    function shortcut(event:KeyboardEvent) {
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setSearch(true);}
    }
    window.addEventListener('keydown',shortcut);
    return()=>window.removeEventListener('keydown',shortcut);
  },[]);
  const title=current?.title??t('Workspace','কর্মক্ষেত্র');
  return <div className={'workspace-shell'+(compact?' workspace-compact':'')}>
    <a href="#workspace-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-white focus:p-3">
      {t('Skip to workspace content','কর্মক্ষেত্রের বিষয়বস্তুতে যান')}</a>
    <aside className="workspace-rail workspace-desktop-rail"><Rail groups={groups} current={current?.key} clinic={clinic} compact={compact}/></aside>
    <div className="workspace-body">
      <header className="workspace-topbar">
        <Button type="button" size="icon" variant="ghost" className="workspace-mobile-trigger" onClick={()=>setMobile(true)}
          aria-label={t('Open navigation','নেভিগেশন খুলুন')}><Menu size={20}/></Button>
        <Button type="button" size="icon" variant="ghost" className="workspace-rail-trigger" onClick={()=>setCompact(!compact)}
          aria-label={compact?t('Expand sidebar','সাইডবার প্রসারিত করুন'):t('Collapse sidebar','সাইডবার ছোট করুন')}>
          {compact?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}
        </Button>
        <nav className="workspace-breadcrumb" aria-label={t('Breadcrumb','অবস্থান')}>
          <Link to="/admin/workspace">{t('Workspace','কর্মক্ষেত্র')}</Link><ChevronRight size={15} aria-hidden="true"/>
          <span aria-current="page">{title}</span>
        </nav>
        <div className="workspace-top-actions">
          <Button type="button" variant="outline" className="workspace-search-trigger" onClick={()=>setSearch(true)}
            aria-label={t('Open workspace search','কর্মক্ষেত্রে অনুসন্ধান খুলুন')}><Search size={17}/>
            <span>{t('Search','খুঁজুন')}</span><kbd aria-hidden="true">Ctrl K</kbd>
          </Button>
          <select value={language} disabled={languageBusy} aria-label={t('Workspace language','কর্মক্ষেত্রের ভাষা')}
            onChange={event=>onLanguage(event.target.value==='en-BD'?'en-BD':'bn-BD')}>
            <option value="bn-BD" lang="bn">বাংলা</option><option value="en-BD" lang="en">English</option>
          </select>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" className="workspace-profile" aria-label={t('Account menu','অ্যাকাউন্ট মেনু')}>
              <span className="workspace-avatar" aria-hidden="true">{Array.from(name.trim())[0]??'P'}</span>
              <span className="workspace-profile-text">{name}<small>{role}</small></span><ChevronsUpDown size={15} aria-hidden="true"/>
            </Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end"><DropdownMenuLabel>{name}<p className="text-xs font-normal">{role}</p></DropdownMenuLabel>
              <DropdownMenuSeparator/><DropdownMenuItem onSelect={logout}>{t('Sign out','লগ আউট')}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main id="workspace-main" tabIndex={-1} className="workspace-main">
        <div className="workspace-page-heading"><h1>{title}</h1></div>
        {children}
      </main>
    </div>
    <Sheet open={mobile} onOpenChange={setMobile}><SheetContent side="left" className="workspace-mobile-rail p-3">
      <SheetTitle className="sr-only">{t('Workspace navigation','কর্মক্ষেত্রের নেভিগেশন')}</SheetTitle>
      <SheetDescription className="sr-only">{t('Modules available to your role','আপনার ভূমিকার জন্য উপলব্ধ বিভাগ')}</SheetDescription>
      <Rail groups={groups} current={current?.key} clinic={clinic} onNavigate={()=>setMobile(false)}/>
    </SheetContent></Sheet>
    <SearchWorkspace open={search} onOpen={setSearch} items={groups.flatMap(group=>group.items)} registry={registry} doctor={doctor}/>
  </div>;
}

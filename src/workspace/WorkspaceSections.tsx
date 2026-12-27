import {useSearchParams} from 'react-router-dom';
import {useText} from './ui';

export type Section = {key:string;label:string};

export function useWorkspaceSection(sections:readonly Section[],parameter='section') {
  const [params,setParams]=useSearchParams();
  const selected=params.get(parameter);
  const current=sections.find(section=>section.key===selected)?.key??sections[0]?.key;
  function select(key:string) {
    if(!sections.some(section=>section.key===key))return;
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      next.set(parameter,key);
      return next;
    },{preventScrollReset:true});
  }
  return {current,select};
}

export function WorkspaceSections({sections,current,select}:{sections:readonly Section[];current?:string;select:(key:string)=>void}) {
  const t=useText();
  if(sections.length<2)return null;
  return <nav className="workspace-sections" aria-label={t('Workflow sections','কাজের বিভাগ')}>
    {sections.map(section=><button type="button" key={section.key} aria-current={section.key===current?'page':undefined}
      onClick={()=>select(section.key)}>{section.label}</button>)}
  </nav>;
}

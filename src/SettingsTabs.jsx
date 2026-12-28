import React,{useId,useState} from 'react';
import {PartnerOptionList} from './Expertise.jsx';
import BugSettings from './BugReports.jsx';
import Tree from './Tree.jsx';
import './settings-tabs.css';

export default function SettingsTabs(props){
 const {db,org,canManage}=props;
 const prefix=useId();
 const [selected,select]=useState('tree');
 const [visited,remember]=useState(['tree']);
 const tabs=[
  ['tree','Tree Configuration',<Tree {...props}/>],
  ...(canManage?['expertise','industry'].map(kind=>[
   kind,kind==='expertise'?'Expertise':'Industry',<PartnerOptionList db={db} org={org} kind={kind}/>
  ]):[]),
  ['bugs','Bug Reporting',<BugSettings/>]
 ];
 const active=tabs.some(([id])=>id===selected)?selected:'tree';
 function activate(id){
  select(id);
  remember(old=>old.includes(id)?old:[...old,id]);
 }
 function move(e,index){
  const n=tabs.length;
  const target={ArrowLeft:(index+n-1)%n,ArrowRight:(index+1)%n,Home:0,End:n-1}[e.key];
  if(target===undefined)return;
  e.preventDefault();
  activate(tabs[target][0]);
  e.currentTarget.parentElement.children[target].focus();
 }
 return <section className="settings-tabs">
  <div role="tablist" aria-label="Settings">
   {tabs.map(([id,label],i)=><button key={id} type="button" role="tab" id={prefix+id}
    aria-controls={prefix+id+'-panel'} aria-selected={id===active} tabIndex={id===active?0:-1}
    onKeyDown={e=>move(e,i)} onClick={()=>activate(id)}>{label}</button>)}
  </div>
  {tabs.map(([id,,content])=><div key={id} role="tabpanel" id={prefix+id+'-panel'}
   aria-labelledby={prefix+id} hidden={id!==active} tabIndex={0}>
   {visited.includes(id)&&content}
  </div>)}
 </section>;
}

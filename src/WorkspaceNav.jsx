import React,{useEffect,useState} from 'react';

const paths={
 Overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 Contacts:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
 Relationships:'M15 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M22 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M12 8v4H5v3 M12 12h7v3',
 Essentials:'M3 7h18v14H3z M8 7V3h8v4 M3 12h18 M10 12v2h4v-2',
 Communication:'M2 5h20v14H2z M2 6l10 8L22 6',
 Import:'M12 3v12 M7 10l5 5 5-5 M3 15v5h18v-5',
 Workspace:'M3 6h5m4 0h9 M3 12h11m4 0h3 M3 18h3m4 0h11 M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M10 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
};
const groups={
 Relationships:['Leads','Prospects','Clients','Network','Investors'],
 Communication:['Inbox','Workflows','Campaigns','Email templates','Email settings'],
 Import:['Import records','ListCleaner','Lost & Found'],
 Essentials:['Partners','Events','Timeline'],
 Workspace:['Settings','Glossar','Team','Feature Requests']
};
function Icon({title}){
 return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[title]}/></svg>;
}
export default function WorkspaceNav({page,go,canManage,mobile=false}){
 const active=Object.keys(groups).find(k=>groups[k].includes(page));
 const [expanded,expand]=useState(active);
 useEffect(()=>{expand(active)},[page,active]);
 const link=(s,icon=false)=><button type="button" className={s===page?'active':''} aria-current={page===s?'page':undefined} key={s} data-section={s} onClick={()=>go(s)}>{icon&&<Icon title={s}/>}{s==='Email settings'?'Settings':s==='Email templates'?'Templates':s}</button>;
 return <nav className={mobile?'workspace-nav mobile-more-links':'workspace-nav'} aria-label={mobile?'More workspace pages':'Workspace pages'}>
 {!mobile&&<>{link('Overview',true)}{link('Contacts',true)}</>}
 {Object.entries(groups).map(([title,links])=>{
 const open=expanded===title,id=(mobile?'more-':'sidebar-')+title;
 return <div key={title}>
 <button type="button" aria-expanded={open} aria-controls={id} className={'nav-heading'+(active===title?' current-group':'')} onClick={()=>expand(open?null:title)}>
 <Icon title={title}/>{title}<svg className="nav-arrow" aria-hidden="true" width="15" height="15" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.7"/></svg>
 </button>
 <div id={id} className="nav-children" hidden={!open}>
 {links.filter(s=>(canManage||s!=='Feature Requests')).map(s=>link(s))}
 </div></div>
 })}
 </nav>;
}

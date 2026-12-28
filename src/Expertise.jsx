import React,{useEffect,useState} from 'react';
import './expertise.css';

const catalogs={
 expertise:{table:'partner_expertise',heading:'Partner expertise',label:'Expertise',example:'Distribution'},
 industry:{table:'partner_industry',heading:'Partner industries',label:'Industry',example:'Spirits'}
};
export function usePartnerOptions(db,org,kind){
 const [items,set]=useState(null),[error,fail]=useState(''),[revision,reload]=useState(0);
 useEffect(()=>{
  let current=true;
  async function load(){
   const rows=[];
   for(;;){
    const {data,error}=await db.from(catalogs[kind].table).select('id,name,active').eq('organization_id',org).order('name').range(rows.length,rows.length+499);
    if(error)throw error;
    rows.push(...data);
    if(data.length<500)break;
   }
   if(current){set(rows);fail('')}
  }
  const refresh=()=>load().catch(e=>{if(current)fail(['PGRST205','42P01'].includes(e.code)?'Run the partner '+kind+' SQL in Supabase to enable this list.':e.message)});
  if(org)refresh();
  window.addEventListener('focus',refresh);
  return()=>{current=false;window.removeEventListener('focus',refresh)};
 },[db,org,kind,revision]);
 return {items,error,refresh:()=>reload(v=>v+1)};
}

export function PartnerOptionList({db,org,kind}){
 const {items,error,refresh}=usePartnerOptions(db,org,kind);
 const [busy,lock]=useState(false),[warning,warn]=useState(''),[editing,edit]=useState(null),[name,type]=useState('');
 function start(item){edit(item);type(item?.name||'');warn('')}
 async function save(item,patch){
  lock(true);warn('');
  try{
   const table=db.from(catalogs[kind].table);
   const q=item?table.update(patch).eq('organization_id',org).eq('id',item.id):table.insert({organization_id:org,...patch});
   const {error}=await q.select('id').single();
   if(error)throw error;
   start(null);refresh();
  }catch(e){warn(e.code==='23505'?'This option already exists. Check archived entries too.':e.message)}
  finally{lock(false)}
 }
 const row=item=><li key={item.id}><strong>{item.name}</strong><div>
 {item.active&&<button className="secondary" type="button" onClick={()=>start(item)}>Rename</button>}
 <button type="button" className="secondary" onClick={()=>save(item,{active:!item.active})}>{item.active?'Archive':'Restore'}</button></div></li>;
 return <section className="panel expertise-list">
 <h3>{catalogs[kind].heading}</h3>
 <p>These choices appear in Work → Partners. Renaming updates linked partners. Archiving keeps their current selection.</p>
 {(error||warning)&&<p role="alert">{error||warning}</p>}
 {items&&<fieldset disabled={busy}>
 <form onSubmit={e=>{e.preventDefault();if(name.trim())save(editing,{name:name.trim()})}}>
 <label>{catalogs[kind].label}<input required placeholder={'e.g. '+catalogs[kind].example} value={name} onChange={e=>type(e.target.value)}/></label>
 {editing&&<button className="secondary" type="button" onClick={()=>start(null)}>Cancel</button>}
 <button disabled={!name.trim()}>{editing?'Save name':'Add option'}</button></form>
 <ul>{items.filter(i=>i.active).map(row)}</ul>
 {items.some(i=>!i.active)&&<details><summary>Archived options</summary><ul>{items.filter(i=>!i.active).map(row)}</ul></details>}
 </fieldset>}
 </section>
}

export function PartnerOptionsAdmin({db,kind}){
 const [org,set]=useState(''),[workspaces,list]=useState(null),[error,warn]=useState('');
 useEffect(()=>{
  let current=true;
  (async()=>{
   const {data:{session}}=await db.auth.getSession();
   if(!session)return;
   const {data,error}=await db.from('organization_members').select('organization_id,role,organizations(name)').eq('user_id',session.user.id).in('role',['owner','admin']);
   if(error)throw error;
   if(current){list(data);set(data[0]?.organization_id||'')}
  })().catch(e=>{if(current)warn(e.message)});
  return()=>{current=false};
 },[db]);
 return <><p className="site-kicker">LISTMAKER</p><h1>{catalogs[kind].heading}</h1>
 {error&&<p role="alert">{error}</p>}
 {workspaces?.length===0&&<p>Workspace owner or administrator access is required.</p>}
 {org&&<><label>Workspace<select value={org} onChange={e=>set(e.target.value)}>{workspaces.map(w=><option key={w.organization_id} value={w.organization_id}>{w.organizations?.name||w.organization_id}</option>)}</select></label>
 <PartnerOptionList kind={kind} db={db} org={org} key={org+kind}/></>}</>
}

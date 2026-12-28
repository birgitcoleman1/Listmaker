import {usePartnerOptions} from './Expertise.jsx';
import React, {useState} from 'react';
import './partners.css';

const kinds={contact_id:'Contact',company_id:'Company',deal_id:'Historical record',brand:'Brand'};
const title=r=>r?.name||r?.title||[r?.first_name,r?.last_name].filter(Boolean).join(' ')||r?.email||'Unavailable record';
const date=value=>new Date(value).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
const sorted=list=>[...list].sort((a,b)=>title(a).localeCompare(title(b)));
const fields=[
 ['first_name','First name','text','First name'],
 ['last_name','Last name','text','Last name'],
 ['email','Email','email','name@company.com'],
 ['expertise','Expertise','text','e.g. Distribution'],
 ['industry','Industry','text','e.g. Spirits'],

];

function OptionField({field,label,current,items,error}){
 const active=items?.filter(x=>x.active)||[];
 return <label>{label}
   <select key={items?'ready':'loading'} name={field} disabled={!items} defaultValue={current||''}>
    <option value="">Select {field}…</option>
    {current&&!active.some(x=>x.name===current)&&<option value={current}>{current}{items?' (archived)':''}</option>}
    {active.map(x=><option key={x.id} value={x.name}>{x.name}</option>)}
   </select>
   {error?<small>{error}</small>:items&&!active.length&&<small>Ask a workspace admin to add options in Settings.</small>}
 </label>
}

function Profile({partner,commit,cancel,options}){
 return <form className="pd-form" onSubmit={e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(e.currentTarget));
   for(const k in data)data[k]=data[k].trim();
   for(const field of ['expertise','industry'])if(field in data&&!data[field])data[field]=null;
   if(!data.email){
     if(partner.email)data.email=null;
     else delete data.email;
   }
   data.name=[data.first_name,data.last_name].filter(Boolean).join(' ');
   data.first_name=data.first_name||null;
   commit(data);
 }}>
 <h3>{partner.id?'Edit partner':'New partner'}</h3>
 <div className="pd-fields">{fields.map(([k,label,type,placeholder])=>options[k]?
   <OptionField key={k} field={k} label={label} current={partner[k]} {...options[k]}/>:
   <label key={k}>{label}<input name={k} type={type} required={k==='last_name'} pattern={k==='last_name'?'.*\\S.*':undefined}
    placeholder={placeholder} autoFocus={k==='first_name'} defaultValue={k==='last_name'?(partner.last_name??partner.name??''):(partner[k]||'')}/></label>)}</div>
 <div className="pd-actions"><button type="button" className="secondary" onClick={cancel}>Cancel</button><button>Save partner</button></div>
 </form>
}

function Assignment({records,commit,cancel}){
 const [target,choose]=useState('contact_id');
 return <form className="pd-form" onSubmit={e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(e.currentTarget));
   data.responsibility=data.responsibility.trim();
   if(data.brand)data.brand=data.brand.trim();
   data.name=[data.first_name,data.last_name].filter(Boolean).join(' ');
   data.first_name=data.first_name||null;
   commit(data);
 }}>
 <h4>New assignment</h4>
 <div className="pd-fields">
 <label>Assign to<select value={target} onChange={e=>choose(e.target.value)}>{Object.entries(kinds).filter(([k])=>k!=="deal_id").map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
 <label>{kinds[target]}{target==='brand'?<input name="brand" required pattern={'.*\\S.*'}/>:<select key={target} name={target} required>
 <option value="">Choose {kinds[target].toLowerCase()}…</option>
 {sorted(records[target]).map(r=><option key={r.id} value={r.id}>{title(r)}{target==='contact_id'&&r.email&&r.email!==title(r)?' · '+r.email:''}</option>)}
 </select>}</label>
 <label>Responsibility<input name="responsibility" placeholder="e.g. Arrange a tasting" required pattern={'.*\\S.*'}/></label>
 </div><div className="pd-actions"><button className="secondary" type="button" onClick={cancel}>Cancel</button><button>Save assignment</button></div>
 </form>
}

export default function PartnerDirectory({db,org,partners,partner_links,contacts,companies,deals,save,add,update,busy}){
 const expertise=usePartnerOptions(db,org,'expertise');
 const industry=usePartnerOptions(db,org,'industry');
 const options={expertise,industry};
 const [query,search]=useState(''),[filter,show]=useState('all'),[panel,set]=useState(null),[notice,say]=useState('');
 const records={contact_id:contacts,company_id:companies,deal_id:deals};
 const groups=new Map();
 for(const link of partner_links){
   if(!groups.has(link.partner_id))groups.set(link.partner_id,[]);
   groups.get(link.partner_id).push(link);
 }
 const cards=sorted(partners).map(p=>{
   const links=(groups.get(p.id)||[]).sort((a,b)=>b.created_at.localeCompare(a.created_at));
   return {p,current:links.filter(l=>!l.ended_at),past:links.filter(l=>l.ended_at)};
 });
 const visible=cards.filter(({p,current})=>(filter==='all'||(filter==='active')===!!current.length)&&[p.name,...fields.map(([k])=>p[k])].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())));
 const cancel=()=>set(null);
 function open(mode,id){say('');set({mode,id})}
 async function commit(action,message){
   say('');
   if(await save(action)){cancel();say(message)}
 }
 function assignment(l){
   const key=Object.keys(kinds).find(k=>l[k]);
   const linked=l.brand||title(records[key]?.find(r=>r.id===l[key]));
   return <li key={l.id}><div><small>{kinds[key]} · {date(l.created_at)}{l.ended_at?' – '+date(l.ended_at):''}</small>
   <strong>{linked}</strong><span>{l.responsibility}</span></div>
   {!l.ended_at&&<button type="button" className="text-button" onClick={()=>{
     if(window.confirm('End the assignment for '+linked+'? It will remain in history.'))commit(()=>update('partner_links',l.id,{ended_at:new Date().toISOString()}),'Assignment ended.');
   }}>End assignment</button>}</li>
 }
 return <section className="pd"><fieldset disabled={busy}>
 <div className="pd-head"><div><h3>Partner directory</h3><small>{partners.length} partners · {partner_links.filter(l=>!l.ended_at).length} active assignments</small></div>
 <button type="button" onClick={()=>open('new')}>＋ Add partner</button></div>
 {notice&&<p role="status">{notice}</p>}
 {panel?.mode==='new'&&<Profile options={options} partner={{}} cancel={cancel} commit={v=>commit(async()=>{
   const r=await add('partners',v);if(!r.error){search('');show('all')}return r;
 },'Partner added.')}/>}
 {partners.length>0&&<div className="pd-tools">
 <input type="search" aria-label="Search partners" placeholder="Search name, email, expertise or industry" value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Filter by assignment" value={filter} onChange={e=>show(e.target.value)}><option value="all">All partners</option><option value="active">With assignments</option><option value="free">Unassigned</option></select></div>}
 {!visible.length&&panel?.mode!=='new'&&<div className="panel">{partners.length?'No matching partners.':'Add your first partner to assign contacts, companies or brands.'}</div>}
 <div className="pd-cards">{visible.map(({p,current,past})=>{
   const mode=panel?.id===p.id?panel.mode:null;
   return <article key={p.id} className="pd-card">
    {mode==='edit'?<Profile options={options} partner={p} cancel={cancel} commit={v=>commit(()=>update('partners',p.id,v),'Partner saved.')}/>:<>
    <header><div><h4>{p.first_name&&<span style={{fontWeight:300}}>{p.first_name} </span>}<strong>{p.last_name??p.name}</strong></h4>{p.email?<a href={'mailto:'+encodeURIComponent(p.email).replace('%40','@')}>{p.email}</a>:<small>Email not added</small>}</div>
    <button className="secondary" type="button" onClick={()=>open('edit',p.id)}>Edit</button></header>
    <dl>{fields.slice(3).map(([k,label])=>p[k]&&<div key={k}><dt>{label}</dt><dd>{p[k]}</dd></div>)}</dl>
    <div className="pd-foot"><span>{current.length} active</span><button type="button" className="secondary" onClick={()=>open('assign',p.id)}>＋ Assign</button></div>
    {mode==='assign'&&<Assignment records={records} cancel={cancel} commit={v=>commit(()=>add('partner_links',{...v,partner_id:p.id}),'Responsibility assigned.')}/>}
    {current.length>0&&<details><summary>Active assignments ({current.length})</summary><ul>{current.map(assignment)}</ul></details>}
    {past.length>0&&<details><summary>History ({past.length})</summary><ul>{past.map(assignment)}</ul></details>}
    </>}
   </article>
 })}</div>
 </fieldset></section>
}

import React,{useState,useEffect,createContext,useContext} from 'react';
const Context=createContext(null);
const name=c=>[c?.first_name,c?.last_name].filter(Boolean).join(' ')||c?.email||c?.name||c?.title||'Unknown';
const date=d=>d?new Date(d).toLocaleDateString():'—';
const stages=['long_term','warm','hot','dormant'];
const choices=list=>list.map(x=><option key={x.id||x} value={x.id||x}>{x.id?name(x):x.replaceAll('_',' ')}</option>);
const active=x=>!x.ended_at;
const assigned=(link,lead,contact)=>link.contact_id===lead.contact_id||
 (link.company_id&&link.company_id===contact?.company_id)||
 (link.brand&&link.brand.trim().toLowerCase()===lead.brand?.trim().toLowerCase());
const tables={
 Overview:'relationships lead_schedule partner_links partners tasks deals',
 Partners:'partners partner_links deals',
 Leads:'partners partner_links lead_schedule tasks deals workflow_enrollments workflows lifecycle_defaults',
 Workflows:'partners workflows lifecycle_rules',
 ListCleaner:'relationships partners activities contact_events partner_links'
};
export default function Operations(props){
 const {page,org,db,children}=props;
 const [data,set]=useState(null),[error,fail]=useState(''),[busy,lock]=useState(false),[revision,refresh]=useState(0);
 useEffect(()=>{
 let current=true;
 async function read(table){
 const rows=[];
 for(let i=0;;i+=500){
 let q=db.from(table).select('*').eq('organization_id',org);
 if(table==='workflow_enrollments')q=q.eq('status','active');
 const {data,error}=await q.order(table==='lifecycle_defaults'?'organization_id':'id').range(i,i+499);
 if(error)throw error;
 rows.push(...data);
 if(data.length<500)return [table,rows];
 }
 }
 Promise.all(tables[page].split(' ').map(read)).then(entries=>{if(current)set(Object.fromEntries(entries))}).catch(e=>{if(current&&e.code!=='PGRST205'&&e.code!=='42P01')fail(e.message)});
 return ()=>{current=false};
 },[revision,page,org,db,props.contacts]);
 async function save(action){
 if(busy)return;
 lock(true);fail('');
 try{const {error}=await action();if(error)throw error;refresh(x=>x+1)}
 catch(e){fail(e.message)}finally{lock(false)}
 }
 const add=(table,row)=>db.from(table).insert({...row,organization_id:org});
 const update=(table,id,row)=>db.from(table).update(row).eq('organization_id',org).eq('id',id).select('id').single();
 const value=data&&{...props,...data,add,update,save,busy,refresh};
 return <Context.Provider value={value}>{error&&<p role="alert">{error}</p>}{data?page==='Overview'?<Priorities/>:page==='Partners'?<Directory/>:page==='Workflows'?<Rules/>:page==='ListCleaner'?<Review/>:<Defaults/>:page==='Partners'&&<p>Loading partner directory. Requires the operations migration.</p>}{children}</Context.Provider>
}
function submit(fn){return e=>{e.preventDefault();fn(Object.fromEntries(new FormData(e.currentTarget)))}}
function Defaults(){
 const {org,db,save,lifecycle_defaults:[d]}=useContext(Context);
 return <details className="panel"><summary>Workspace maturation defaults</summary>
 <form onSubmit={submit(row=>save(()=>db.from('lifecycle_defaults').upsert({...row,organization_id:org})))}>
 {['long','warm'].map(k=><label key={k}>{k==='long'?'Long-term':'Warm'} months<input required name={k+'_months'} type="number" min="1" max="120" defaultValue={d?.[k+'_months']??(k==='long'?6:3)}/></label>)}<button>Save defaults</button></form></details>
}
function Directory(){
 const {partners,partner_links,contacts,companies,deals,save,add,update,busy}=useContext(Context);
 const [target,choose]=useState('contact_id');
 const groups={contact_id:contacts,company_id:companies,deal_id:deals,brand:[]};
 return <section className="panel"><h3>Operational partners</h3>
 <form onSubmit={submit(row=>save(()=>add('partners',row)))}>{['name','expertise','geography','industry'].map(k=><label key={k}>{k}<input name={k} required={k==='name'}/></label>)}<button disabled={busy}>Add partner</button></form>
 <h4>Assign responsibility</h4>
 <form onSubmit={submit(row=>save(()=>add('partner_links',row)))}>
 <select name="partner_id" required><option value="">Partner</option>{choices(partners)}</select>
 <select value={target} onChange={e=>choose(e.target.value)}>{Object.keys(groups).map(k=><option key={k} value={k}>{k.split('_')[0]}</option>)}</select>
 {target==='brand'?<input name="brand" placeholder="Brand" required/>:<select key={target} name={target} required><option value="">Select record</option>{choices(groups[target])}</select>}
 <input required name="responsibility" placeholder="Responsibility"/><button disabled={busy}>Assign</button></form>
 {partners.map(p=><article key={p.id}><h4>{p.name}</h4>{[p.expertise,p.geography,p.industry].filter(Boolean).join(' · ')}
 {partner_links.filter(l=>l.partner_id===p.id).map(l=><p key={l.id}>{l.brand||name(Object.entries(groups).flatMap(([k,rows])=>rows.filter(x=>x.id===l[k]))[0])} · {l.responsibility} · {date(l.created_at)} {active(l)?<button onClick={()=>save(()=>update('partner_links',l.id,{ended_at:new Date().toISOString()}))}>End assignment</button>:' – '+date(l.ended_at)}</p>)}</article>)}</section>
}
function Rules(){
 const {partners,workflows,lifecycle_rules,save,add,update,busy}=useContext(Context);
 const [action,set]=useState('task'),[condition,when]=useState('always'),[advanced,enable]=useState(false);
 const {db,org}=useContext(Context);
 useEffect(()=>{let active=true;db.from('lifecycle_rules').select('decision,task_title').eq('organization_id',org).limit(1).then(({error})=>{if(active)enable(!error)});return ()=>{active=false}},[db,org]);
 return <details className="panel"><summary>Lifecycle workflows · {lifecycle_rules.filter(r=>r.enabled).length} enabled</summary>
 <p>Rules start disabled and apply to stage entries after enabling. Disabling a rule stops its pending workflow. Add separate rules for each branch. Conditions are checked every five minutes after the delay. Reply means any inbound message since entry. Exit pauses the lead. Email runs the selected workflow including all steps.</p>
 <form onSubmit={submit(row=>save(()=>add('lifecycle_rules',row)))}>
 <label>On entry<select name="stage" defaultValue="warm">{choices(stages.slice(0,3))}</select></label>
 <label>Delay in days<input name="delay_days" type="number" min="0" max="3650" required defaultValue="0"/></label>
 <label>When<select name="condition" value={condition} onChange={e=>when(e.target.value)}>{choices(['always','reply','no reply','task done','task open'])}</select></label>
 {advanced&&condition!=='always'&&<label>Decision name (optional)<input name="decision" maxLength="120" placeholder="Warm qualification"/><small>Use the same name on alternative branches. The first condition to complete an action wins for this stage entry.</small></label>}
 {advanced&&condition.startsWith('task')&&<label>Match task title<input name="task_title" maxLength="500" placeholder="Any task since entry"/></label>}
 <label>Action or destination<select name="action" value={action} onChange={e=>set(e.target.value)}>{choices(['task','reminder','assign','email workflow','exit',...stages])}</select></label>
 {action==='assign'&&<select required name="partner_id">{choices(partners)}</select>}
 {action==='email workflow'&&<select required name="workflow_id"><option value="">Select enabled workflow</option>{choices(workflows.filter(w=>w.enabled))}</select>}
 <input required name="label" placeholder="Rule, task or responsibility"/><button disabled={busy}>Create disabled rule</button></form>
 {lifecycle_rules.map(r=><p key={r.id}>{r.stage} + {r.delay_days} days · {r.decision} {r.condition} {r.task_title} → {r.action} {workflows.find(w=>w.id===r.workflow_id)?.name} {partners.find(p=>p.id===r.partner_id)?.name} · {r.label} <button onClick={()=>save(()=>update('lifecycle_rules',r.id,{enabled:!r.enabled}))}>{r.enabled?'Disable':'Enable '+r.action}</button></p>)}</details>
}
export function Credentials({row,reload}){
 const ctx=useContext(Context);
 const [history,set]=useState([]),[expanded,expand]=useState(false),[historyError,report]=useState('');
 if(!ctx)return null;
 const {add,lead_schedule,contacts,companies,workflow_enrollments,workflows,partner_links,partners,tasks,deals,db,save,update,busy}=ctx;
 const l=lead_schedule.find(x=>x.id===row.id);
 if(!l)return null;
 const linked=x=>x.contact_id===l.contact_id;
 const company=companies.find(x=>x.id===contacts.find(c=>c.id===l.contact_id)?.company_id);
 const change=values=>save(async()=>{const res=await update('relationships',l.id,values);if(!res.error)await reload();return res});
 return <><p>{company?.name} {row.brand} · {l.deal_id?'Converted':l.paused?'Paused':'Next transition '+date(l.next_at)} {!l.deal_id&&<button disabled={busy} onClick={()=>change({paused:!l.paused})}>{l.paused?'Resume automation':'Pause automation'}</button>}</p>
 <details key={l.cycle} onToggle={async e=>{expand(e.currentTarget.open);if(e.currentTarget.open){const result=await db.from('lead_stage_history').select('*').eq('relationship_id',l.id).order('created_at');report(result.error?.message||'');set(result.data||[])}}}><summary>History, assignments, tasks and deals</summary>
 {expanded&&<>
 {!l.deal_id&&<>
 {'brand' in row&&<form onSubmit={submit(v=>change({brand:v.brand.trim()||null}))}>
 <label>Brand<input maxLength="200" name="brand" defaultValue={row.brand||''} list={'brands-'+l.id}/></label>
 <datalist id={'brands-'+l.id}>{[...new Set(partner_links.map(x=>x.brand).filter(Boolean))].map(value=><option key={value} value={value}/>)}</datalist>
 <button disabled={busy}>Save brand</button></form>}
 <form onSubmit={submit(v=>save(()=>add('partner_links',{...v,contact_id:l.contact_id})))}>
 <label>Operational partner<select name="partner_id" required><option value="">Choose partner</option>{choices(partners.filter(p=>!partner_links.some(x=>linked(x)&&active(x)&&x.partner_id===p.id)))}</select></label>
 <input required name="responsibility" placeholder="Responsibility"/><button disabled={busy}>Assign to lead</button></form>
 </>}
 {historyError&&<p role="alert">{historyError}</p>}
 {history.map(h=><span key={h.id}>{date(h.created_at)} · {h.new_stage}　</span>)}
 {partner_links.filter(x=>assigned(x,row,contacts.find(c=>c.id===l.contact_id))).map(x=><p key={x.id}>{partners.find(p=>p.id===x.partner_id)?.name} · {x.brand|| (x.company_id?company?.name:'Direct')} · {x.responsibility} {x.ended_at&&' (ended)'}</p>)}
 {workflow_enrollments.filter(linked).map(x=><p key={x.id}>Active · {workflows.find(w=>w.id===x.workflow_id)?.name}</p>)}
 {tasks.filter(linked).map(t=><article key={t.id}><strong>{t.title}</strong> · {t.status} · {date(t.due_at)}
 {t.lead_cycle&&<form onSubmit={submit(row=>save(()=>update('tasks',t.id,{...row,due_at:row.due_at?new Date(row.due_at+'T17:00').toISOString():null})))}>
 <input name="notes" placeholder="Opportunity evaluation" defaultValue={t.notes}/><input name="responsible_person" placeholder="Responsible person" defaultValue={t.responsible_person}/><input name="next_action" placeholder="Next action" defaultValue={t.next_action}/><input type="date" name="due_at" defaultValue={t.due_at?.slice(0,10)}/><button>Save plan</button></form>}
 {t.status!=='done'&&<button onClick={()=>save(()=>update('tasks',t.id,{status:'done'}))}>Complete</button>}</article>)}
 {!l.deal_id&&!deals.some(linked)&&<p>To convert, first create a deal in Deals with this contact and its company.</p>}
 {deals.filter(linked).map(d=><p key={d.id}>{d.title} · {d.stage} {!l.deal_id&&<button disabled={busy} onClick={()=>change({deal_id:d.id})}>Convert to this deal</button>}</p>)}
 </>}
 </details></>
}
export function useRefresh(){return useContext(Context)?.refresh}
function Priorities(){
 const {lead_schedule,relationships,contacts,partner_links,partners,tasks,go,deals,companies}=useContext(Context);
 const people=new Map(contacts.map(c=>[c.id,c]));
 const byId=new Map(relationships.map(r=>[r.id,r]));
 const all=lead_schedule.filter(l=>!l.deal_id&&people.has(l.contact_id)).map(l=>({...l,brand:byId.get(l.id)?.brand}));
 const leads=all.filter(l=>!l.paused);
 const hot=leads.filter(l=>l.stage==='hot');
 const unclassified=contacts.filter(c=>!relationships.some(r=>r.contact_id===c.id));
 const activeLinks=partner_links.filter(active);
 const direct=new Set(activeLinks.map(x=>x.contact_id).filter(Boolean));
 const managedCompanies=new Set(activeLinks.map(x=>x.company_id).filter(Boolean));
 const brands=new Set(activeLinks.map(x=>x.brand?.trim().toLowerCase()).filter(Boolean));
 const assignedIds=new Set(contacts.filter(c=>direct.has(c.id)||managedCompanies.has(c.company_id)).map(c=>c.id));
 for(const l of all)if(brands.has(l.brand?.trim().toLowerCase()))assignedIds.add(l.contact_id);
 const pending=tasks.filter(t=>t.status!=='done'&&assignedIds.has(t.contact_id));
 const groups=[
 ['Hot · needs action',hot.filter(l=>!tasks.some(t=>t.lead_cycle===l.cycle&&t.status==='done')),'Leads'],
 ['Hot · no partner',hot.filter(l=>!assignedIds.has(l.contact_id)),'Partners'],
 ['Overdue',tasks.filter(t=>t.status!=='done'&&t.due_at&&Date.parse(t.due_at)<Date.now()),'Tasks'],
 ['Transitions within 30 days',leads.filter(l=>l.next_at&&Date.parse(l.next_at)<=Date.now()+30*86400000),'Leads'],
 ['Warm · qualification',leads.filter(l=>l.stage==='warm'),'Leads'],
 ['Active deals',deals.filter(d=>!['won','lost'].includes(d.stage)),'Deals'],
 ['Paused leads',all.filter(l=>l.paused),'Leads'],
 ['Dormant',all.filter(l=>l.stage==='dormant'),'Leads'],
 ['Open tasks for assigned contacts',pending,'Tasks'],
 ['Partner responsibilities',partner_links.filter(active),'Partners'],
 ['Unclassified',unclassified,'ListCleaner']];
 return <section className="panel"><h3>Relationship priorities</h3>
 <p>{['lead','client','partnership','investor'].map(k=>k+' · '+relationships.filter(x=>x.kind===k&&!x.deal_id&&people.has(x.contact_id)).length).join('　')}</p>
 {groups.map(([title,list,page])=><details key={title}><summary>{title} ({list.length})</summary>
 {list.slice(0,10).map(x=><p key={x.id}>{x.partner_id?name(partners.find(p=>p.id===x.partner_id))+' · '+(x.brand||name(people.get(x.contact_id)||companies.find(c=>c.id===x.company_id)||deals.find(d=>d.id===x.deal_id)))+' · '+x.responsibility:name(people.get(x.contact_id)||x)} {x.contact_id&&x.title} {x.due_at&&date(x.due_at)} {x.next_at&&date(x.next_at)}</p>)}
 <button onClick={()=>go(page)}>Open {page}</button></details>)}</section>
}
function Review(){
 const {contacts,companies,events,relationships,partners,activities,contact_events,partner_links,save,add,busy}=useContext(Context);
 const [id,pick]=useState('');
 const available=contacts.filter(c=>!relationships.some(r=>r.contact_id===c.id));
 const c=available.find(x=>x.id===id);
 const company=companies.find(x=>x.id===c?.company_id);
 const log=activities.filter(x=>x.contact_id===id).sort((a,b)=>b.created_at.localeCompare(a.created_at));
 const notes=[c?.notes,company?.notes,...log.map(x=>x.description)].join(' ').toLowerCase();
 const kind=/\b(client|customer|paid invoice)\b/.test(notes)?'client':/\binvestor\b/.test(notes)?'investor':/\bpartnership\b/.test(notes)?'partnership':'lead';
 const stage=/\b(dormant|no response)\b/.test(notes)?'dormant':/\b(proposal|quote requested)\b/.test(notes)?'hot':/\b(interested|meeting|follow up)\b/.test(notes)?'warm':'long_term';
 const match=partners.find(p=>!partner_links.some(l=>l.partner_id===p.id&&l.contact_id===id&&active(l))&&p.industry&&company?.industry&&p.industry.toLowerCase()===company.industry.toLowerCase());
 const event=events.find(e=>e.name&&notes.includes(e.name.toLowerCase())&&!contact_events.some(x=>x.contact_id===id&&x.event_id===e.id));
 return <details className="panel"><summary>Review matched CRM contacts ({available.length} unclassified)</summary>
 <p>Suggestions use saved notes and activity. Imported leads stay paused until resumed in Leads.</p>
 <button onClick={()=>save(async()=>({}))}>Refresh suggestions</button><select value={id} onChange={e=>pick(e.target.value)}><option value="">Choose contact</option>{choices(available)}</select>
 {c&&<div key={id}><p>{company?.name} · {c.email} · Suggested {kind}</p>
 {log.slice(0,5).map(x=><p key={x.id}>{date(x.created_at)} · {x.description}</p>)}
 {match&&<button disabled={busy} onClick={()=>save(()=>add('partner_links',{partner_id:match.id,contact_id:id,responsibility:'Industry follow-up'}))}>Approve industry match · {match.name}</button>}
 {event&&<button disabled={busy} onClick={()=>save(()=>add('contact_events',{contact_id:id,event_id:event.id}))}>Approve event · {event.name}</button>}
 <form onSubmit={submit(row=>save(()=>add('relationships',{contact_id:id,kind:row.kind,...(row.kind==='lead'?{stage:row.stage,paused:true,long_months:row.long||null,warm_months:row.warm||null}:{})})))}>
 <select name="kind" defaultValue={kind}>{choices(['lead','client','partnership','investor'])}</select>
 <label>Lead stage<select name="stage" defaultValue={stage}>{choices(stages)}</select></label>
 {['long','warm'].map(k=><label key={k}>{k} months<input name={k} type="number" min="1" max="120" placeholder="Workspace default" defaultValue={notes.match(new RegExp(k+'(?:-term)?\\\\s+(\\\\d+) months'))?.[1]}/></label>)}
 <button disabled={busy}>Approve classification</button></form></div>}</details>
}

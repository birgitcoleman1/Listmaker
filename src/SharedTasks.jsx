import React,{useEffect,useState} from 'react';
import './shared-tasks.css';
const defaults=[['follow','Follow up'],['six','Six-month check-in'],['waiting','Awaiting response'],['review','Review next action']].map(([id,name])=>({id,code:id,name}));
function classify(s){
 if(/no action|do not|don.t contact|unsubscribe|opt.out|not interested|stop contact/i.test(s))return 'review';
 if(/(^|[^0-9])(6|six)[ -]*(mo|mth)/i.test(s))return 'six';
 if(/waiting|await|pending reply|pending response|wait for/i.test(s))return 'waiting';
 return /follow[ -]?up|reach out|call back|reconnect|check[ -]?in|send email|schedule call/i.test(s)?'follow':'review';
}
const label=c=>c?[c.first_name,c.last_name].filter(Boolean).join(' ')||c.email||'Contact':'No linked contact';
const overdue=t=>t.status!=='done'&&Date.parse(t.due_at)<Date.now();
async function check(q){const {data,error}=await q;if(error)throw error;return data}
async function read(db,org,table,contact){
 const all=[];
 for(;;){
 let q=db.from(table).select('*').eq('organization_id',org).order('id');
 if(contact)q=q.eq('contact_id',contact.id);
 const batch=await check(q.range(all.length,all.length+499));
 all.push(...batch);if(batch.length<500)return all;
 }
}
function Assignment({group,options,submit}){
 const [choice,choose]=useState(group?.id||'');
 return <form className="st-line" onSubmit={e=>{e.preventDefault();submit(choice,group?.id)}}>
 <label>{group?'Assigned task':'Assign an existing task'}<select required value={choice} onChange={e=>choose(e.target.value)}>
 <option disabled value="">Choose a task…</option>{options.map(x=><option value={x.id} key={x.id}>{x.name}</option>)}
 </select></label><button disabled={!choice||choice===group?.id}>{group?'Save assignment':'Assign'}</button></form>
}
function Record({record:t,update,contact,open}){
 const [editing,edit]=useState(false);
 const date=t.due_at?new Date(t.due_at):null;
 return <div className="st-record">
 <div className="st-line">{contact?<button type="button" className="text-button" onClick={open}>{label(contact)}</button>:<b>No linked contact</b>}
 <small className={overdue(t)?'st-late':''}>{t.status==='done'?'Completed':overdue(t)?'Overdue':t.status==='in_progress'?'In progress':'Open'} · {date?date.toLocaleDateString():'No due date'}</small></div>
 <div>{t.title}</div>{t.next_action&&<small>{t.next_action}</small>}{t.notes&&<details><summary>Notes</summary>{t.notes}</details>}
 {editing?<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);update({notes:f.get('notes'),status:f.get('status'),due_at:f.get('due')?new Date(f.get('due')).toISOString():null})}}>
 <label>Due date<input type="datetime-local" name="due" defaultValue={date?new Date(date-date.getTimezoneOffset()*60000).toISOString().slice(0,16):''}/></label>
 <label>Status<select name="status" defaultValue={t.status||'open'}><option value="open">Open</option><option value="in_progress">In progress</option><option value="done">Done</option></select></label>
 <label>Notes<textarea name="notes" defaultValue={t.notes||''}/></label><button>Save details</button> <button type="button" className="secondary" onClick={()=>edit(false)}>Cancel</button></form>:
 <div className="st-line"><button className="secondary" onClick={()=>edit(true)}>Edit details</button><button onClick={()=>update({status:t.status==='done'?'open':'done'})}>{t.status==='done'?'Reopen':'Complete'}</button></div>}
 </div>
}
export default function SharedTasks({db,org,contact,contacts=[],go,onNavigate,compact=false,changed}){
 const [data,set]=useState(null),[busy,lock]=useState(false),[error,warn]=useState(''),[notice,say]=useState(''),[revision,reload]=useState(0),[selected,select]=useState(''),[editor,edit]=useState(null),[query,search]=useState(''),[filter,show]=useState('active'),[limit,more]=useState(30);
 useEffect(()=>{
 let valid=true;
 Promise.all([read(db,org,'tasks',contact),read(db,org,'shared_tasks').catch(e=>{if(['PGRST205','42P01'].includes(e.code))return [];throw e})]).then(([records,options])=>{
 if(!valid)return;
 const groups=options.length?options:defaults;
 groups.sort((a,b)=>a.name.localeCompare(b.name));
 set({records,groups,installed:options.length>0});
 }).catch(e=>{if(valid)warn(e.message)});
 return()=>{valid=false};
 },[org,contact?.id,revision]);
 async function run(q,message){
 lock(true);warn('');say('');
 try{await check(q);edit(null);reload(x=>x+1);changed?.();say(message)}
 catch(e){warn(e.code==='23505'?'This task already exists.':e.message)}
 finally{lock(false)}
 }
 if(!data)return error?<p role="alert">{error}</p>:null;
 const people=new Map(contacts.map(c=>[c.id,c]));
 const groups=data.groups.map(g=>{
 const all=data.records.filter(t=>(t.shared_task_id||classify(t.title))===g.id&&(contact||!t.contact_id||people.has(t.contact_id))).sort((a,b)=>(a.due_at||'z').localeCompare(b.due_at||'z'));
 const pending=all.filter(t=>t.status!=='done');
 return {...g,all,pending,count:new Set(pending.map(t=>t.contact_id||t.id)).size,late:pending.filter(overdue).length};
 });
 const current=groups.find(g=>g.id===selected);
 const available=groups.filter(g=>!g.pending.length);
 const active=groups.filter(g=>g.pending.length);
 const assign=(person,id,previous)=>run(db.rpc('assign_contact_task',{p_org:org,p_contact:person,p_task:id,p_previous:previous||null}),'Assignment saved.');
 const status=<>{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{!data.installed&&<p>Shared task preview. Run the shared tasks SQL to enable assignments and new tasks.</p>}</>;
 if(compact)return <section className="panel st"><h3>Your next moves</h3>{active.map(g=><button key={g.id} className="secondary st-summary" onClick={()=>go('Tasks')}>{g.name} · {g.count} active{g.late?' · '+g.late+' overdue':''}</button>)}{!active.length&&<p>No open tasks.</p>}</section>;
 if(contact)return <section className="panel st"><h3>Tasks</h3>{status}
 <fieldset disabled={busy||!data.installed}>
 {active.map(g=><div key={g.id}><Assignment group={g} options={groups} submit={(id,previous)=>assign(contact.id,id,previous)}/>
 {g.pending.length>1&&<small>Changing this assignment moves all {g.pending.length} open entries together.</small>}
 {g.pending.map(t=><small key={t.id}>{t.title}{t.due_at?' · '+new Date(t.due_at).toLocaleDateString():''}</small>)}</div>)}
 {available.length>0&&<Assignment key={revision} options={available} submit={id=>assign(contact.id,id)}/>}
 </fieldset><a href="/lm/tasks" onClick={e=>{if(e.metaKey||e.ctrlKey)return;e.preventDefault();go('Tasks')}}>Manage tasks in Work → Tasks</a></section>;
 const visible=(current?.all||[]).filter(t=>(filter==='all'||(filter==='active'?t.status!=='done':filter==='late'?overdue(t):t.status==='done'))&&[label(people.get(t.contact_id)),people.get(t.contact_id)?.email,t.title,t.notes].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 return <section className="panel st"><div className="st-line"><h3>Shared tasks</h3><button disabled={!data.installed||busy} onClick={()=>edit({})}>+ New task</button></div>
 <p>Choose a task to see its contacts. Each contact keeps its own notes, deadline and progress.</p>{status}
 <fieldset disabled={busy}>
 {editor&&<form key={editor.id||'new'} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const v={name:f.get('name').trim(),instructions:f.get('instructions').trim()};run(editor.id?db.from('shared_tasks').update(v).eq('organization_id',org).eq('id',editor.id).select('id').single():db.from('shared_tasks').insert({...v,organization_id:org}),'Task saved.')}}>
 <label>Task name<input name="name" maxLength="120" required defaultValue={editor.name||''}/></label><label>Shared instructions<textarea name="instructions" defaultValue={editor.instructions||''}/></label>
 <button>Save task</button> <button className="secondary" type="button" onClick={()=>edit(null)}>Cancel</button></form>}
 <div className="st-grid">{groups.map(g=><button key={g.id} aria-pressed={g.id===selected} onClick={()=>{select(g.id===selected?'':g.id);show('active');search('');more(30);edit(null);say('')}}><b>{g.name}</b><strong>{g.count}</strong><span>active · {g.late} overdue · {g.all.length-g.pending.length} done</span></button>)}</div>
 {current&&<><div className="st-line"><h3>{current.name}</h3>{data.installed&&<button className="secondary" onClick={()=>edit(current)}>Edit task</button>}</div><p>{current.instructions}</p>
 {data.installed&&<form className="st-line" key={revision} onSubmit={e=>{e.preventDefault();assign(new FormData(e.currentTarget).get('person'),current.id)}}>
 <select name="person" required aria-label="Assign contact"><option value="">Select a contact…</option>{contacts.filter(c=>!current.pending.some(t=>t.contact_id===c.id)).map(c=><option key={c.id} value={c.id}>{label(c)} · {c.email}</option>)}</select><button>Assign contact</button></form>}
 <div className="st-line"><input type="search" placeholder="Find contact or instruction" value={query} onChange={e=>search(e.target.value)}/><select value={filter} aria-label="Progress" onChange={e=>show(e.target.value)}><option value="active">Open</option><option value="late">Overdue</option><option value="done">Completed</option><option value="all">All entries</option></select></div>
 {visible.slice(0,limit).map(t=><Record key={t.id+revision} record={t} contact={people.get(t.contact_id)} open={()=>onNavigate?.('Contacts',t.contact_id)} update={v=>run(db.from('tasks').update(v).eq('id',t.id).eq('organization_id',org).select('id').single(),'Updated.')}/>)}
 {!visible.length&&<p>No matching entries.</p>}{visible.length>limit&&<button onClick={()=>more(limit+30)}>Show more</button>}</>}
 </fieldset></section>;
}

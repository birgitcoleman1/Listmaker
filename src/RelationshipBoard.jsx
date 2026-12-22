import {Credentials,useRefresh} from './Operations.jsx';
import React,{useState,useEffect} from 'react';
const kinds={Leads:'lead',Clients:'client',Partnerships:'partnership',Investors:'investor'};
const stages={long_term:'Long-term',warm:'Warm',hot:'Hot',dormant:'Dormant'};
export default function RelationshipBoard({db,org,page,contacts}){
 const [query,search]=useState(''),[limit,show]=useState(25);
 const refresh=useRefresh();
 const kind=kinds[page], [rows,R]=useState([]),[error,E]=useState(''),[ready,Q]=useState(false),[busy,B]=useState(false),[contact,C]=useState(''),[stage,S]=useState('long_term');
 const name=c=>[c.first_name,c.last_name].filter(Boolean).join(' ')||c.email||c.id;
 async function load(){
 const result=[];
 for(;;){
 const {data,error}=await db.from('relationships').select('*').eq('organization_id',org).eq('kind',kind).order('id').range(result.length,result.length+499);
 if(error){E(error.message);Q(false);return}
 result.push(...data);
 if(data.length<500)break;
 }
 R(result);Q(true)
 }
 useEffect(()=>{load()},[org,kind]);
 async function save(action){B(true);E('');try{const {error}=await action();if(error)throw error;await load();refresh?.(x=>x+1)}catch(e){E(e.message)}finally{B(false)}}
 const people=new Map(contacts.map(c=>[c.id,c]));
 const visible=rows.filter(r=>{
 const person=people.get(r.contact_id);
 return person&&[name(person),person.email,r.brand].join(' ').toLowerCase().includes(query.trim().toLowerCase());
 });
 const group=s=>visible.filter(r=>s==='all'||(r.deal_id?'converted':r.stage)===s);
 return <section className="panel"><h3>{page}</h3>{error&&<p role="alert">{error}</p>}{!ready?<p>Relationship migration required or loading. Existing CRM sections remain available.</p>:<><form onSubmit={e=>{e.preventDefault();save(()=>db.from('relationships').insert({organization_id:org,contact_id:contact,kind,stage:kind==='lead'?stage:null}))}}><label>Existing contact<select required value={contact} onChange={e=>C(e.target.value)}><option value="">Select contact</option>{contacts.filter(c=>!rows.some(r=>r.contact_id===c.id)).map(c=><option key={c.id} value={c.id}>{name(c)}</option>)}</select></label>{kind==='lead'&&<label>Initial stage<select value={stage} onChange={e=>S(e.target.value)}>{Object.entries(stages).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}<button disabled={busy||!contact}>Add relationship</button></form>
 <label>Find by name, email or brand<input type="search" value={query} onChange={e=>{search(e.target.value);show(25)}}/></label>
 {(kind==='lead'?[...Object.keys(stages),'converted']:['all']).map(s=><section key={s}><h4>{s==='converted'?'Converted to deals':stages[s]||page} ({group(s).length})</h4>
 {group(s).slice(0,limit).map(r=><div className="panel" key={r.id}><strong>{name(people.get(r.contact_id))}</strong>{kind==='lead'&&!r.deal_id&&<form key={r.id+':'+r.stage+':'+r.long_months+':'+r.warm_months} onSubmit={e=>{e.preventDefault();const f=new FormData(e.target);save(()=>db.from('relationships').update({stage:f.get('stage'),long_months:f.get('long')?Number(f.get('long')):null,warm_months:f.get('warm')?Number(f.get('warm')):null}).eq('organization_id',org).eq('id',r.id))}}><label>Stage<select name="stage" defaultValue={r.stage}>{Object.entries(stages).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><small>Entered {new Date(r.stage_entered_at).toLocaleDateString()}</small><label>Long-term months<input name="long" type="number" min="1" max="120" placeholder="Workspace default" defaultValue={r.long_months??''}/></label><label>Warm months<input name="warm" type="number" min="1" max="120" placeholder="Workspace default" defaultValue={r.warm_months??''}/></label><button disabled={busy}>Save credentials</button></form>}{kind==='lead'&&<Credentials row={r} reload={load}/>}</div>)}{group(s).length>limit&&<button onClick={()=>show(limit+25)}>Show more</button>}</section>)}</>}</section>
}
import React,{useState,useEffect,useMemo} from 'react';
import {searchIndex,findLeads} from './lead-search.js';
import {labels} from './classification.js';

const date=value=>new Date(value).toLocaleString();
function source(row){
 return [row.file,row.sheet,row.row!=null?'row '+row.row:''].filter(Boolean).join(' · ');
}
async function pages(make){
 const rows=[];
 for(;;){
  const {data,error}=await make().range(rows.length,rows.length+499);
  if(error)throw error;
  if(!data.length)return rows;
  rows.push(...data);
 }
}
function History({db,id}){
 const [log,set]=useState(null),[error,fail]=useState('');
 useEffect(()=>{
  let current=true;
  pages(()=>db.from('tree_history').select('id,happened,description').eq('contact_id',id)
   .order('happened',{ascending:false}).order('id')).then(rows=>{if(current)set(rows)}).catch(e=>{if(current)fail(e.message)});
  return ()=>{current=false};
 },[db,id]);
 if(error)return <p role="alert">{error}</p>;
 if(!log)return <p>Loading stage history…</p>;
 return log.length?<ol>{log.map(h=><li key={h.id}>{date(h.happened)} · {h.description?.replace(/partnerships?/gi,"Network").replace(/\bdeals?\b/gi,"Stage")}</li>)}</ol>:<p>No stage changes recorded.</p>;
}
function Result({item,db,onNavigate,openParked,locked}){
 const [expanded,toggle]=useState(false);
 const {person:c,batch,company,lead,roles,status,sources}=item;
 const name=[c.first_name,c.last_name].filter(Boolean).join(' ')||c.email||company||c.type||'Unnamed row';
 const stages=roles.map(r=>r.pipeline+' · '+r.label+(r.paused?' · Paused':'')).join(' / ');
 return <article>
  <strong>{name}</strong> {company&&company!==name&&' · '+company}
  <div>{[c.email,c.phone].filter(Boolean).join(' · ')}</div>
  <p>{batch?'Parked · ':''}{status}{!batch&&' · '+(c.lead_status==='cleaned'?'Reviewed':c.lead_status==='imported'?'Needs review':'Cleaning status unknown')}</p>
  {batch?<><p>{source(c)} · {date(batch.created)}</p><p>{c.why||c.warning}</p>
    <button type="button" disabled={locked} onClick={()=>openParked(batch,c)}>Show parked row</button></>:
   <><p>{stages||'No relationship classification'} {lead?.brand}</p>
    {lead&&<p>Entered {lead.label} on {date(lead.stage_entered_at)}</p>}
    {sources.map(s=><p key={s.fingerprint}>Transferred {date(s.created_at)} · {source(s)} {s.status&&' · Original status '+s.status}</p>)}
    <button type="button" className="secondary" onClick={()=>onNavigate('Contacts',c.id)}>Open contact</button>
    {lead&&<button type="button" aria-expanded={expanded} onClick={()=>toggle(!expanded)}>{expanded?'Hide stage history':'Show stage history'}</button>}
    {expanded&&lead&&<History key={lead.id} db={db} id={c.id}/>}
   </>}
 </article>;
}
export default function LeadSearch({db,org,contacts,companies,receipts,parked,openParked,locked,onNavigate,refresh,loading}){
 const [query,search]=useState(''),[filter,select]=useState(''),[limit,show]=useState(20);
 const [roles,set]=useState(null),[error,fail]=useState('');
 const active=!!query.trim();
 useEffect(()=>{
  if(!active)return;
  let current=true;
  set(null);fail('');
  pages(()=>db.from('tree_schedule').select('*').eq('organization_id',org).order('id'))
   .then(data=>{if(current)set(data.map(r=>({...r,kind:r.pipeline==='Leads'?'lead':r.pipeline,stage:r.label,paused:!!r.paused_at,stage_entered_at:r.entered})))}).catch(e=>{if(current)fail(e.message)});
  return ()=>{current=false};
 },[active,org,db,contacts,receipts]);
 const index=useMemo(()=>active&&roles?searchIndex(contacts.filter(c=>!c.organization_id||c.organization_id===org),companies.filter(c=>!c.organization_id||c.organization_id===org),receipts,parked(),roles):[],[active,org,contacts,companies,receipts,parked,roles]);
 const results=findLeads(index,query,filter);
 return <section className="panel lead-search"><h3>Find a lead</h3>
 <div className="form-grid"><label>Search across ListCleaner and Contacts<input type="search" placeholder="Name, email, company, phone or workbook" value={query} onChange={e=>{search(e.target.value);show(20)}}/></label>
 <label>Location or status<select value={filter} onChange={e=>{select(e.target.value);show(20)}}><option value="">All locations</option>
 {['Parked','Needs review','Ready','Transferred','CRM only'].map(x=><option key={x}>{x}</option>)}</select></label></div>
 <small>Parked rows are local to this browser. A person may have both a parked row and a saved contact.</small>
 {active&&<><button type="button" className="secondary" disabled={loading} onClick={refresh}>Refresh results</button>
 {error?<p role="alert">{error}</p>:!roles||loading?<p role="status">Searching…</p>:<>
 <p role="status">{results.length} results · {results.filter(x=>x.batch).length} parked rows · {results.filter(x=>!x.batch).length} contacts</p>
 <div className="batch-list">{results.slice(0,limit).map(item=><Result key={item.key} {...{item,db,onNavigate,openParked,locked}}/>)}
 {results.length>limit&&<button type="button" onClick={()=>show(limit+20)}>Show more results</button>}</div></>}
 </>}
 </section>;
}

import React,{useEffect,useState} from 'react';
export default function LostAndFound({db,org,onRefresh}){
 const [records,setRecords]=useState([]),[quarantined,setQuarantined]=useState([]),[settings,setSettings]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[search,setSearch]=useState(''),[notes,setNotes]=useState(''),[reason,setReason]=useState('Unclear contact information');
 async function call(action,fields={}){
  const {data,error:sessionError}=await db.auth.getSession();
  if(sessionError||!data?.session?.access_token)throw Error('Sign in again');
  const res=await fetch('/.netlify/functions/lost-found',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({organization_id:org,action,...fields})});
  const result=await res.json();if(!res.ok)throw Error(result.error||'Request failed');return result;
 }
 async function reload(){const result=await call('list');setRecords(result.records||[]);setQuarantined(result.quarantined||[]);setSettings(result.settings||null)}
 useEffect(()=>{let current=true;setBusy(true);setError('');call('list').then(r=>{if(current){setRecords(r.records||[]);setQuarantined(r.quarantined||[]);setSettings(r.settings||null)}}).catch(e=>{if(current)setError(e.message)}).finally(()=>{if(current)setBusy(false)});return()=>{current=false}},[db,org]);
 async function action(name,payload={}){
  setBusy(true);setError('');
  try{await call(name,payload);await reload();await onRefresh?.();return true}
  catch(e){setError(e.message);return false}
  finally{setBusy(false)}
 }
 const matches=value=>JSON.stringify(value).toLowerCase().includes(search.toLowerCase());
 return <section className="panel lost-found">
  <h3>Lost &amp; Found</h3><p>Uncertain records stay out of your active CRM. Original notes are preserved. AI only suggests interpretations; it never creates contacts.</p>
  <label>Search<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search names, notes or source data"/></label>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="contact-controls"><span>AI analysis: {settings?.enabled?'enabled':'disabled'} · Budget {'$'+Number(settings?.monthly_budget_usd||0).toFixed(2)} / workspace / month</span>
   {settings&&!settings.enabled&&<button className="secondary" disabled={busy} onClick={()=>action('enable_ai')}>Enable AI for this workspace</button>}
  </div>
  <details><summary>Add an unstructured record</summary>
   <form onSubmit={async e=>{e.preventDefault();if(await action('create',{original_notes:notes,reason})){setNotes('');setReason('Unclear contact information')}}}>
    <label>Original notes<textarea required maxLength={20000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
    <label>Reason<input maxLength={350} value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <button disabled={busy||!notes.trim()}>Save to Lost &amp; Found</button>
   </form>
  </details>
  <h4>Quarantined contacts ({quarantined.length})</h4>
  {quarantined.filter(matches).map(c=><article className="record" key={c.id}>
   <strong>{[c.first_name,c.last_name].filter(Boolean).join(' ')||c.email||'Unknown contact'}</strong>
   {c.email&&<p>{c.email}</p>}{c.notes&&<p style={{whiteSpace:'pre-wrap'}}>{c.notes}</p>}
   <button className="secondary" disabled={busy} onClick={()=>action('restore',{contact_id:c.id})}>Restore as unreviewed contact</button>
  </article>)}
  <h4>Original records ({records.length})</h4>
  {records.filter(matches).map(r=><article className="record" key={r.id}>
   <p><strong>{r.reason}</strong> · {r.status}</p>
   {r.original_notes&&<p style={{whiteSpace:'pre-wrap'}}>{r.original_notes}</p>}
   {r.source_file&&<p>{r.source_file}{r.source_row?' · row '+r.source_row:''}</p>}
   {Object.keys(r.original_data||{}).length>0&&<details><summary>Original fields</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(r.original_data,null,2)}</pre></details>}
   {r.ai_analysis&&<details open><summary>AI interpretation — suggestions only</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(r.ai_analysis,null,2)}</pre></details>}
   <div className="contact-controls">
    <button className="secondary" disabled={busy||!settings?.enabled} onClick={()=>action('analyze',{record_id:r.id})}>Analyze messy notes</button>
    {r.status!=='in_review'&&<button className="secondary" disabled={busy} onClick={()=>action('status',{record_id:r.id,status:'in_review'})}>Mark in review</button>}
    {r.status!=='archived'&&<button className="secondary" disabled={busy} onClick={()=>action('status',{record_id:r.id,status:'archived'})}>Archive</button>}
   </div>
  </article>)}
  {!records.length&&!quarantined.length&&!busy&&<p>Nothing lost yet. Add messy notes or quarantine a contact from its profile.</p>}
  {busy&&<p role="status">Working…</p>}
 </section>;
}

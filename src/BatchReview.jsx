import React,{useState,useEffect} from 'react';

export function Replay({db,org,b}){
 const [ready,stage]=useState(false),[busy,lock]=useState(false),[message,tell]=useState('');
 async function move(){
  if(busy)return;
  lock(true);tell('');
  try{
   const {data,error}=await db.rpc('replay_cleaner_transfer',{p_org:org,p_batch:b.batch,p_file:b.file,p_expected:b.total});
   if(error)throw error;
   if(data?.imported!==0||data?.skipped!==b.total)throw Error('Unexpected replay result. Check transfer history.');
   tell(data.skipped+' already saved · 0 new contacts · replay complete');
   stage(false);
  }catch(e){tell(e.code==='PGRST202'?'Run the safe transfer replay migration in Supabase first.':e.message)}
  finally{lock(false)}
 }
 return <div className="batch-actions">
 {ready?<><strong>Ready for replay ({b.total})</strong>
 <p>Runs the import again against saved receipts. Any new records will roll back. Parked rows stay untouched.</p>
 <button disabled={busy} onClick={move}>{busy?'Checking transfer…':'Move to Listmaker ('+b.total+')'}</button>
 <button className="secondary" disabled={busy} onClick={()=>stage(false)}>Cancel replay</button></>:
 <button className="secondary" onClick={()=>{tell('');stage(true)}}>Prepare safe replay ({b.total})</button>}
 {message&&<p role="status">{message}</p>}
 </div>
}

const labels={long_term:'Long-term',warm:'Warm',hot:'Hot',dormant:'Dormant',client:'Client',investor:'Investor',partnership:'Partnership'};
const options=Object.entries(labels).map(([key,label])=><option key={key} value={key}>{label}</option>);
function suggest(c){
 const text=[c.outreach_status,c.notes,c.partner_referrals,c.history,c.relationship,c.status].filter(Boolean).join(' ');
 for(const [key,pattern] of [
 ['client',/\b(existing client|current client|paid invoice|active customer)\b/i],
 ['investor',/\binvestor\b/i],['partnership',/\bpartnership\b/i],
 ['dormant',/\b(dormant|do not contact|unsubscribed)\b/i],
 ['hot',/\b(proposal sent|quote requested|hot lead)\b/i],
 ['warm',/\b(interested|meeting scheduled|warm lead|follow[ -]up)\b/i]
 ]){
 const hit=text.match(pattern);
 if(hit)return [key,hit[0]];
 }
 return ['long_term','No clear stage in saved notes'];
}
function describe(rows){
 return Object.keys(labels).map(k=>[labels[k],rows.filter(x=>x.choice===k).length]).filter(x=>x[1]).map(x=>x.join(' · ')).join(' / ');
}
function payload(org,row){
 const lead=['hot','warm','long_term','dormant'].includes(row.choice);
 return {organization_id:org,contact_id:row.id,kind:lead?'lead':row.choice,stage:lead?row.choice:null,paused:lead,
 long_months:lead&&row.long?Number(row.long):null,warm_months:lead&&row.warm?Number(row.warm):null};
}
export default function BatchReview({db,org,b,available,onSaved}){
 const [existing,set]=useState(null),[draft,edit]=useState({}),[selected,pick]=useState(new Set());
 const [query,search]=useState(''),[filter,choose]=useState(''),[limit,show]=useState(25);
 const [preview,review]=useState(null),[message,tell]=useState(''),[busy,lock]=useState(false),[version,refresh]=useState(0);
 useEffect(()=>{
 let current=true;
 async function read(){
 const ids=new Set();
 for(let i=0;;i+=500){
 const {data,error}=await db.from('relationships').select('id,contact_id').eq('organization_id',org).order('id').range(i,i+499);
 if(error)throw error;
 data.forEach(x=>ids.add(x.contact_id));
 if(data.length<500)break;
 }
 if(current)set(ids);
 }
 read().catch(e=>{if(current)tell(e.message)});
 return ()=>{current=false};
 },[db,org,version]);
 function reload(){set(null);refresh(x=>x+1);review(null);pick(new Set())}
 if(!existing)return message?<p role="status">{message} <button onClick={reload}>Refresh</button></p>:<p>Checking existing relationships…</p>;
 const rows=available.filter(c=>!existing.has(c.id)).map(c=>{
 const evidence=b.evidence.get(c.id)||{};
 const [choice,reason]=suggest({...c,...evidence});
 return {id:c.id,name:[c.first_name,c.last_name,c.email,evidence.company].filter(Boolean).join(' · '),notes:[evidence.history,evidence.status,evidence.relationship,c.notes].filter(Boolean).join(' · '),choice,reason,...draft[c.id]};
 });
 const matches=rows.filter(r=>(!filter||filter===r.choice)&&[r.name,r.notes].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const chosen=rows.filter(r=>selected.has(r.id));
 function patch(list,values){edit(old=>{
 const next={...old};
 for(const r of list)next[r.id]={...next[r.id],...values};
 return next;
 })}
 function toggle(list,checked){
 const next=new Set(selected);
 for(const r of list)checked?next.add(r.id):next.delete(r.id);
 pick(next);
 }
 async function approve(){
 if(busy||!preview?.length)return;
 lock(true);tell('');
 try{
 const {data,error}=await db.from('relationships').insert(preview.map(r=>payload(org,r))).select('contact_id');
 if(error)throw error;
 if(data?.length!==preview.length)throw Error('Check the saved classifications before retrying.');
 tell('Approved '+data.length+' classifications. New leads are paused.');
 set(new Set([...existing,...data.map(r=>r.contact_id)]));pick(new Set());review(null);edit({});
 Promise.resolve(onSaved?.()).catch(()=>tell('Classifications saved. Refresh to see updated totals.'));
 }catch(e){tell(e.code==='23505'?'An existing relationship was found. Refresh before reviewing again.':e.message)}
 finally{lock(false)}
 }
 const invalid=chosen.some(r=>[r.long,r.warm].some(x=>x&&(!Number.isInteger(+x)||+x<1||+x>120)));
 return <section className="bulk-review">
 <h4>Review classifications · {rows.length} available · {available.length-rows.length} already classified</h4>
 <p>Suggestions use saved notes and status. Approving adds relationships to existing contacts. New leads stay paused with no automatic outreach or tasks. Blank months use workspace defaults.</p>
 {message&&<p role="status">{message}</p>}
 {preview?<><strong>Review {preview.length} classifications</strong>
 <p>{describe(preview)}</p>
 <button disabled={busy} onClick={approve}>{busy?'Saving…':'Approve '+preview.length+' classifications'}</button>
 <button className="secondary" disabled={busy} onClick={()=>review(null)}>Back to edits</button>
 <div className="batch-list">{preview.map(r=><p key={r.id}>{r.name} → {labels[r.choice]} {payload(org,r).paused&&' · paused · months '+(r.long||'default')+' / '+(r.warm||'default')}</p>)}</div>
 </>:rows.length>0&&<>
 <div className="form-grid"><label>Search saved contacts<input type="search" value={query} onChange={e=>{search(e.target.value);show(25)}}/></label>
 <label>Classification<select value={filter} onChange={e=>{choose(e.target.value);show(25)}}><option value="">All classifications</option>{options}</select></label></div>
 <p>{describe(matches)}</p>
 <button onClick={()=>toggle(matches,true)}>Select all {matches.length} matches</button>
 <button className="secondary" onClick={()=>pick(new Set())}>Clear selection</button>
 <p>{chosen.length} selected across all filters · {describe(chosen)}</p>
 <form onSubmit={e=>{e.preventDefault();const values=Object.fromEntries([...new FormData(e.currentTarget)].filter(([,v])=>v));patch(chosen,values);e.currentTarget.reset()}}>
 <div className="form-grid"><label>Set selected to<select name="choice"><option value="">Keep individual choices</option>{options}</select></label>
 {['long','warm'].map(k=><label key={k}>{k==='long'?'Long-term':'Warm'} months<input type="number" name={k} min="1" max="120" placeholder="Keep individual settings"/></label>)}</div>
 <button type="submit" disabled={!chosen.length}>Apply to selection</button></form>
 <button disabled={!chosen.length||invalid} onClick={()=>{tell('');review(chosen)}}>Preview {chosen.length} classifications</button>
 {invalid&&<p role="alert">Enter whole months from 1 to 120.</p>}
 <div className="batch-list">{matches.slice(0,limit).map(r=><article key={r.id}>
 <label><input type="checkbox" checked={selected.has(r.id)} onChange={e=>toggle([r],e.target.checked)}/> {r.name}</label>
 <small>{draft[r.id]?.choice?'Edited · original evidence':'Suggested from'} · {r.reason}</small>
 {r.notes&&<details><summary>Saved context</summary>{r.notes}</details>}
 <div className="form-grid"><select aria-label={'Classification for '+r.name} value={r.choice} onChange={e=>patch([r],{choice:e.target.value})}>{options}</select>
 {payload(org,r).paused&&['long','warm'].map(k=><label key={k}>{k==='long'?'Long-term':'Warm'} months<input type="number" min="1" max="120" placeholder="Default" value={r[k]||''} onChange={e=>patch([r],{[k]:e.target.value})}/></label>)}</div>
 </article>)}
 {matches.length>limit&&<button onClick={()=>show(limit+25)}>Show more matches</button>}</div>
 </>}
 <button className="secondary" disabled={busy} onClick={reload}>Refresh classifications</button>
 </section>
}

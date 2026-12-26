import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {capturePage} from './report-capture.js';
import ReviewOption from './ReviewOption.jsx';

const Reports=createContext(null);
const statusOptions=['New','Fixed','Ignored'];
const displayStatus=s=>({Open:'New',Investigating:'New',Resolved:'Fixed'}[s]||s);
const explain=e=>['PGRST205','42P01'].includes(e.code)?'The bug reports migration needs to be installed in Supabase.':e.message;
export function BugProvider({children,db,org,user,page,canManage}){
 const storageKey='listmaker:bug-report:'+user+':'+org;
 const [prefs,set]=useState(()=>{
  try{return JSON.parse(localStorage.getItem(storageKey))||{enabled:true,capture:false}}
  catch{return {enabled:true,capture:false}}
 });
 const [notice,tell]=useState(''),[draft,start]=useState(null),[revision,bump]=useState(0);
 function configure(patch){
  const next={...prefs,...patch};
  set(next);
  try{localStorage.setItem(storageKey,JSON.stringify(next));tell('Settings saved in this browser.')}
  catch{tell('Setting changed for this session only.')}
 }
 function open(){
  if(!org||draft)return;
  const viewport=window.innerWidth+' × '+window.innerHeight;
  const image=prefs.capture?capturePage().catch(()=>null):null;
  start({page,viewport,image});
 }
 const value={prefs,configure,notice,open,db,org,canManage,revision};
 return <Reports.Provider value={value}>{children}
 {draft&&<Composer draft={draft} db={db} org={org} saved={()=>bump(v=>v+1)} close={()=>start(null)}/>}
 </Reports.Provider>;
}
export function ReportButton({floating=false}){
 const ctx=useContext(Reports);
 if(!ctx?.org||!ctx.prefs.enabled)return null;
 return <button data-report-ui="" type="button" aria-label="Report a bug" title="Report a bug"
  className={floating?'bug-icon bug-float':'bug-icon'} onClick={ctx.open}>
  <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
   <path d="M9 5 7 2m8 3 2-3M8 9V8a4 4 0 0 1 8 0v1M6 12a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v3a6 6 0 0 1-12 0zM12 13v8"/>
   <path d="M6 11 3 9V7m3 7H2m5 4-4 2v1m15-10 3-2V7m-3 7h4m-5 4 4 2v1"/>
  </svg>
 </button>;
}
function Composer({draft,db,org,close,saved}){
 const dialog=useRef(null);
 const [waiting,wait]=useState(!!draft.image),[image,attach]=useState(null),[error,fail]=useState(''),[busy,lock]=useState(false),[receipt,done]=useState('');
 useEffect(()=>{
  const el=dialog.current;
  el.showModal();
  let current=true;
  draft.image?.then(url=>{
   if(!current)return;
   wait(false);attach(url);
   if(!url)fail('Screenshot unavailable. You can still send a description.');
  });
  return ()=>{current=false;el.close()};
 },[draft]);
 async function submit(e){
  e.preventDefault();
  if(waiting||busy)return;
  const description=e.currentTarget.elements.description.value.trim();
  if(!description){fail('Describe the problem first.');return}
  lock(true);fail('');
  try{
   const {data,error}=await db.from('bug_reports').insert({organization_id:org,page:draft.page,viewport:draft.viewport,description,screenshot:image}).select('id').single();
   if(error)throw error;
   done(data.id);saved();
  }catch(e){fail(explain(e))}finally{lock(false)}
 }
 return <dialog data-report-ui="" ref={dialog} className="bug-dialog" aria-label="Report a bug" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
 {receipt?<><h3>Report saved</h3><p role="status">Reference {receipt.slice(0,8)} · Track progress in Communication → Inbox → Bug reports.</p><button onClick={close}>Done</button></>:
 <form onSubmit={submit}>
 <h3>Report a bug</h3><p>{draft.page} · {draft.viewport} · Visible to you and this workspace’s admins.</p>
 <label>What went wrong?<textarea required autoFocus maxLength={3000} name="description" rows={4} placeholder="What did you do, and what did you expect to happen?"/></label>
 {waiting&&<p role="status">Capturing this page…</p>}
 {image&&<><img src={image} alt="Screenshot attached to this report"/><p>Check the preview for private contact details before submitting.</p><button type="button" className="secondary" disabled={busy} onClick={()=>attach(null)}>Remove screenshot</button></>}
 {!draft.image&&<p>Automatic screenshots are off. Change this in Workspace → Settings.</p>}
 {error&&<p role="alert">{error}</p>}
 <div className="contact-controls"><button disabled={waiting||busy}>{busy?'Submitting…':'Submit report'}</button><button type="button" disabled={busy} className="secondary" onClick={close}>Cancel</button></div>
 </form>}
 </dialog>;
}
export default function BugSettings(){
 const {prefs,configure,notice}=useContext(Reports);
 return <section className="panel bug-settings"><h3>Bug reporting</h3>
 <ReviewOption title="Show Report a bug" hint="Show a report button on Listmaker pages in this browser." checked={prefs.enabled} onChange={e=>configure({enabled:e.target.checked})}/>
 <ReviewOption title="Attach screenshots automatically" hint="Capture the visible Listmaker page when you open a report. Form text is hidden. Other visible details may appear in the preview." disabled={!prefs.enabled} checked={prefs.capture} onChange={e=>configure({capture:e.target.checked})}/>
 {notice&&<p role="status">{notice}</p>}
 <a href="/lm/inbox?tab=bugs">Open bug reports in Inbox</a></section>;
}
export function InboxTabs({children}) {
 const [bugs,set]=useState(()=>new URLSearchParams(window.location.search).get('tab')==='bugs');
 const [mailOpened,keepMail]=useState(!bugs);
 return <><div className="contact-controls">
 <button type="button" aria-pressed={!bugs} className={bugs?'secondary':''} onClick={()=>{keepMail(true);set(false)}}>Mail</button>
 <button type="button" aria-pressed={bugs} className={bugs?'':'secondary'} onClick={()=>set(true)}>Bug reports</button>
 </div>{bugs&&<BugInbox/>}{mailOpened&&<div hidden={bugs}>{children}</div>}</>;
}
function BugInbox(){
 const {db,org,canManage,revision}=useContext(Reports);
 const [rows,list]=useState([]),[error,fail]=useState(''),[filter,choose]=useState(''),[refresh,reload]=useState(0);
 useEffect(()=>{
  let current=true;
  async function read(){
   const out=[];
   for(;;){
    const {data,error}=await db.from('bug_reports').select('id,created_at,page,viewport,status,description,has_screenshot,resolution').eq('organization_id',org).order('created_at',{ascending:false}).order('id').range(out.length,out.length+99);
    if(error)throw error;
    out.push(...data.map(r=>({...r,original:r.status,status:displayStatus(r.status)})));
    if(data.length<100)break;
   }
   if(current){list(out);fail('')}
  }
  read().catch(e=>{if(current)fail(explain(e))});
  return ()=>{current=false};
 },[db,org,revision,refresh]);
 return <section className="panel bug-settings">
 <h3>{canManage?'Workspace bug reports':'My bug reports'}</h3>
 <div className="contact-controls"><select aria-label="Report status" value={filter} onChange={e=>choose(e.target.value)}><option value="">All statuses</option>{statusOptions.map(s=><option key={s}>{s}</option>)}</select><button className="secondary" onClick={()=>reload(x=>x+1)}>Refresh reports</button></div>
 {error?<p role="alert">{error}</p>:!rows.some(r=>!filter||filter===r.status)&&<p>No matching reports.</p>}
 {rows.filter(r=>!filter||filter===r.status).map(r=><Report key={r.id} row={r} reload={()=>reload(x=>x+1)}/>)}
 </section>;
}
function Report({row,reload}){
 const {db,org,canManage}=useContext(Reports);
 const [image,show]=useState(''),[error,fail]=useState(''),[busy,lock]=useState(false);
 const query=()=>db.from('bug_reports');
 async function run(q,success){
  lock(true);fail('');
  try{
   const {data,error}=await q.eq('organization_id',org).eq('id',row.id).single();
   if(error)throw error;
   success(data);
  }catch(e){fail(explain(e))}finally{lock(false)}
 }
 return <details><summary>{row.status} · {row.page} · {new Date(row.created_at).toLocaleString()} · {row.description.slice(0,85)} · {row.id.slice(0,8)}</summary>
 <p>{row.description}</p><small>Window size {row.viewport}</small>
 {row.has_screenshot&&<div><button className="secondary" disabled={busy} onClick={()=>image?show(''):run(query().select('screenshot'),data=>show(data.screenshot))}>{image?'Hide screenshot':'View screenshot'}</button>{image&&<img src={image} alt="Attached screenshot"/>}</div>}
 {canManage?<form key={row.status+row.resolution} onSubmit={e=>{
  e.preventDefault();
  const {status,resolution}=e.currentTarget.elements;
  const legacy=['Open','Resolved','Investigating'].includes(row.original);
  if(legacy&&status.value==='Ignored'){fail('Run the bug inbox migration to enable Ignored.');return}
  const value=legacy?(status.value==='Fixed'?'Resolved':'Open'):status.value;
  run(query().update({status:value,resolution:resolution.value}).select('id'),reload);
 }}>
 <label>Status<select name="status" defaultValue={row.status}>{statusOptions.map(s=><option key={s}>{s}</option>)}</select></label>
 <label>Update for the reporter<textarea name="resolution" maxLength={1500} defaultValue={row.resolution}/></label>
 <div className="contact-controls"><button disabled={busy}>Save update</button>
 <button className="contact-delete" type="button" disabled={busy} onClick={async()=>{
  if(!window.confirm('Permanently delete this bug report and its screenshot?'))return;
  lock(true);fail('');
  try{
   const {error}=await query().delete().eq('organization_id',org).eq('id',row.id).select('id').single();
   if(error)throw error;
   reload();
  }catch(e){fail(explain(e))}finally{lock(false)}
 }}>Delete</button></div></form>:row.resolution&&<p>{row.resolution}</p>}
 {error&&<p role="alert">{error}</p>}
 </details>;
}

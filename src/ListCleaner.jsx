import WorkbookReview from './WorkbookReview.jsx';
import React,{useState} from 'react';
import {readSpreadsheet,withHeader,importFields,validateImportRow} from './import-model.js';
const fields=Object.keys(importFields);
const str=x=>typeof x==='string'?x:'';
const norm=x=>str(x).trim().toLowerCase();
function candidate(p){return {first_name:str(p.first_name),last_name:str(p.last_name),email:str(p.email),phone:str(p.phone),company:str(p.company),job_title:str(p.role),notes:str(p.notes)}}
export default function ListCleaner({renderHistory,owner,workspace,companies,events,db,org,contacts=[],onImported}){
 const [book,B]=useState([]),[sheet,S]=useState(0),[file,F]=useState(''),[items,I]=useState([]),[busy,W]=useState(false),[error,E]=useState(''),[notice,N]=useState(''),[paste,P]=useState('');
 const current=book[sheet];
 const parking=React.useRef(null);
 async function api(action,fields={}){
  const {data}=await db.auth.getSession();if(!data?.session)throw Error('Sign in again');
  const res=await fetch('/.netlify/functions/lost-found',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({organization_id:org,action,...fields})});
  const result=await res.json();if(!res.ok)throw Error(result.error||'Request failed');return result;
 }
 function prepare(s){I(s.rows.map(r=>({id:crypto.randomUUID(),row:r.rowNumber,source:{columns:s.headers.map((h,i)=>({heading:h,value:String(r.cells[i]??'')}))},status:'pending',people:[]})))}
 async function upload(f){if(!f)return;W(true);E('');try{const b=await readSpreadsheet(await f.arrayBuffer(),f.name);if(!b.length)throw Error('No data found');B(b);S(0);F(f.name);prepare(b[0])}catch(e){E(e.message)}finally{W(false)}}
 function update(id,patch){I(old=>old.map(r=>r.id===id?{...r,...patch}:r))}
 async function analyze(rows){W(true);E('');N('');try{for(const r of rows){update(r.id,{status:'analyzing'});try{const result=await api('preview',{original_data:r.source});const a=result.analysis;update(r.id,{analysis:a,status:'review',people:a.people.filter(p=>p.contact_type!=='mention').map(p=>({data:candidate(p),type:p.contact_type||'uncertain',approved:false,id:crypto.randomUUID()}))})}catch(e){update(r.id,{status:'pending'});throw e}}}catch(e){E(e.message)}finally{W(false)}}
 function edit(r,p,key,value){update(r.id,{people:r.people.map(x=>x.id===p.id?{...x,approved:false,data:{...x.data,[key]:value}}:x)})}
 function matches(p){const d=p.data;return contacts.filter(c=>(norm(d.email)&&norm(d.email)===norm(c.email))||(norm(d.first_name)&&norm(d.first_name)===norm(c.first_name)&&norm(d.last_name)===norm(c.last_name)))}
 const approved=items.filter(r=>r.status==='review').flatMap(r=>r.people.filter(p=>p.approved).map(p=>({r,p})));
 function issues(p){return validateImportRow(p.data).concat(matches(p).length?['Possible existing contact — review in CRM instead of creating']:[],/[+&;]|\band\b/i.test(p.data.first_name+' '+p.data.last_name)?['Combined name requires correction']:[])}
 function approvedRows(){const seen=new Set();return approved.map(({r,p})=>{const errors=issues(p);const key=norm(p.data.email)||[norm(p.data.first_name),norm(p.data.last_name),norm(p.data.company)].join('|');if(seen.has(key))errors.push('Duplicate in approved list');seen.add(key);if(errors.length)throw Error('Row '+r.row+': '+errors.join('; '));return {...p.data,notes:[p.data.notes,'Original source: '+JSON.stringify(r.source)].filter(Boolean).join('\n\n')}})}
 async function exportFile(){E('');try{const rows=approvedRows();const XLSX=await import('xlsx');const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),'Clean contacts');XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(items.map(r=>({row:r.row,status:r.status,original:JSON.stringify(r.source),analysis:JSON.stringify(r.analysis||{})}))),'Original review');XLSX.writeFile(wb,'ListCleaner.xlsx')}catch(e){E(e.message)}}
 async function parkApproved(){W(true);E('');try{const rows=approvedRows();if(!rows.length)return;for(const d of rows){const errors=validateImportRow(d);if(errors.length)throw Error(errors.join('; '))}await parking.current.parkAI(rows,file||'Pasted notes');N('Saved in the ListCleaner parking lot.');I(old=>old.map(r=>({...r,people:r.people.map(p=>({...p,approved:false}))})))}catch(e){E(e.message)}finally{W(false)}}
 async function lost(r){W(true);E('');try{await parking.current.parkLost(r,file||'Pasted notes');update(r.id,{status:'lost',people:[]})}catch(e){E(e.message)}finally{W(false)}}
 const pending=items.filter(r=>r.status==='pending');
 return <><WorkbookReview {...{renderHistory,owner,parking,db,org,workspace,companies,events,contacts,onImported,api}}/><details className="panel"><summary>AI review · single sheet or pasted notes</summary><section><h3>ListCleaner — clean before importing</h3><p>Upload raw data, analyze complete rows including messy notes, review individual people, and keep uncertain records out of your CRM. Nothing is imported automatically. Review is held in this browser tab; export before leaving.</p>
 <button className="secondary" disabled={busy} onClick={async()=>{try{await api('enable_ai');N('AI enabled for this workspace')}catch(e){E(e.message)}}}>Enable AI for this workspace</button>
 <label>Excel or CSV<input type="file" accept=".xls,.xlsx,.csv" disabled={busy} onChange={e=>upload(e.target.files[0])}/></label>
 {current&&<><label>Sheet<select disabled={busy} value={sheet} onChange={e=>{const i=Number(e.target.value);S(i);prepare(book[i])}}>{book.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select></label><label>Header row<select disabled={busy} value={current.headerIndex} onChange={e=>{const s=withHeader(current,Number(e.target.value));B(old=>old.map((x,i)=>i===sheet?s:x));prepare(s)}}>{current.matrix.slice(0,20).map((r,i)=><option key={i} value={i}>{i+1}: {r.join(' · ').slice(0,100)}</option>)}</select></label></>}
 <details><summary>Or paste raw notes</summary><textarea value={paste} disabled={busy} onChange={e=>P(e.target.value)}/><button disabled={busy||!paste.trim()} onClick={()=>{B([]);F('Pasted notes');I([{id:crypto.randomUUID(),row:1,source:{notes:paste},status:'pending',people:[]}])}}>Prepare pasted notes</button></details>
 {error&&<p role="alert" className="error">{error}</p>}{notice&&<p role="status">{notice}</p>}
 <p>{items.length} source rows · {pending.length} pending · {approved.length} approved people</p>
 <div className="contact-controls"><button disabled={busy||!pending.length} onClick={()=>analyze(pending.slice(0,10))}>Analyze next 10 rows</button><button disabled={busy||!approved.length} onClick={exportFile}>Export approved Excel</button><button disabled={busy||!approved.length} onClick={()=>{parkApproved()}}>Park approved contacts</button></div>
 {items.map(r=><article className="record" key={r.id}><h4>Source row {r.row} · {r.status}</h4><details open={r.status==='review'}><summary>Original source</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(r.source,null,2)}</pre></details>
 {r.analysis&&<><p>{r.analysis.summary}</p><p>Recommendation: {r.analysis.recommendation}</p><details><summary>Relationships, uncertainties and follow-ups</summary><pre style={{whiteSpace:'pre-wrap'}}>{JSON.stringify(r.analysis,null,2)}</pre></details></>}
 {r.status==='review'&&r.people.map(p=><fieldset key={p.id}><legend>{p.type} — {p.approved?'Approved':'Needs review'}</legend><div className="form-grid">{fields.filter(k=>k in p.data).map(k=><label key={k}>{importFields[k]}{k==='notes'?<textarea disabled={busy} value={p.data[k]} onChange={e=>edit(r,p,k,e.target.value)}/>:<input disabled={busy} value={p.data[k]} onChange={e=>edit(r,p,k,e.target.value)}/>}</label>)}</div>{issues(p).map(x=><p key={x} role="status">{x}</p>)}<label className="review-option"><input type="checkbox" checked={p.approved} disabled={busy||issues(p).length>0} onChange={e=>update(r.id,{people:r.people.map(x=>x.id===p.id?{...x,approved:e.target.checked}:x)})}/>Approve this person</label></fieldset>)}
 {r.status!=='lost'&&<div className="contact-controls"><button disabled={busy} className="secondary" onClick={()=>analyze([r])}>Analyze row</button><button disabled={busy} className="secondary" onClick={()=>{if(window.confirm('Park original row for later transfer to Lost & Found?'))lost(r)}}>Park for Lost &amp; Found</button></div>}</article>)}
 </section></details></>
}

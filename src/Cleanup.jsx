import React,{useMemo,useState} from 'react';
import {cleanupPlan,applyCleanup,splitNotes} from './cleanup.js';

export function RecordNotes({notes}){
 const {summary,original}=splitNotes(notes);
 return <>{summary&&<p className="clean-text">{summary}</p>}{original&&<details className="import-detail"><summary>Original import notes</summary><p className="clean-text">{original}</p></details>}</>;
}

export default function Cleanup({db,org,companies,contacts,table,reload,edit,busy}){
 const [open,show]=useState(false),[mode,view]=useState('sample'),[skip,exclude]=useState([]),[progress,setProgress]=useState(''),[result,report]=useState(''),[confirm,ask]=useState(false);
 const [limit,more]=useState(10);
 const plan=useMemo(()=>cleanupPlan(companies,contacts)[table],[companies,contacts,table]);
 const ready=plan.filter(i=>!i.flags.length),manual=plan.filter(i=>i.flags.length);
 const list=mode==='manual'?manual:mode==='sample'?ready.slice(0,5):ready;
 const selected=list.filter(i=>!skip.includes(i.row.id));
 const changeMode=next=>{view(next);more(10);ask(false)};
 function display(field,value){
  if(field==='company_id')return companies.find(c=>c.id===value)?.name||'Unlinked';
  return value||'Empty';
 }
 async function apply(){
  if(progress||!selected.length)return;
  ask(false);
  const failed=[];
  let done=0;
  for(let i=0;i<selected.length;i+=4){
   setProgress('Saving '+(i+1)+' of '+selected.length+'…');
   await Promise.all(selected.slice(i,i+4).map(async item=>{
    try{await applyCleanup(db,org,table,item);done++}
    catch(e){failed.push(item.title+' — '+e.message)}
   }));
  }
  try{await reload()}catch{failed.push('Refresh the page to see the latest records.')}
  report('Updated '+done+' of '+selected.length+' records. '+failed.slice(0,3).join(' '));
  setProgress('');exclude([]);changeMode('sample');
 }
 return <section className="panel cleanup" aria-label="Data cleanup">
  <div className="clean-bar"><div><h3>{table==='companies'?'Company':'Contact'} cleanup</h3>
   <small>{ready.length} ready to update · {manual.length} need review</small></div>
   <button className="secondary" disabled={!!progress||busy} aria-expanded={open} onClick={()=>{show(!open);ask(false)}}>{open?'Close cleanup':'Preview cleanup'}</button>
  </div>
  {result&&<p role="status">{result}</p>}
  {open&&<>
   <p>{table==='companies'?'Move descriptions into notes and fill missing websites or industries. Similar names stay separate.':'Fill blank fields from import notes and split clear full names into first and last names. Existing contact details stay in place.'} Original import notes are preserved.</p>
   <div className="clean-bar">{[['sample','Sample of 5'],['all','All ready'],['manual','Needs review']].map(([key,name])=><button key={key} disabled={!!progress} aria-pressed={mode===key} className={mode===key?'':'secondary'} onClick={()=>changeMode(key)}>{name}</button>)}</div>
   {mode!=='manual'&&list.length>0&&<div className="clean-action">
    {progress?<strong role="status">{progress}</strong>:confirm?<><strong>Save changes to {selected.length} {table} in this workspace?</strong>
     <button disabled={busy||!selected.length} onClick={apply}>Confirm updates</button>
     <button className="secondary" onClick={()=>ask(false)}>Cancel</button></>:<>
     <span>{selected.length} selected{mode==='all'?' across all pages':''}</span>
     <button disabled={!selected.length||busy} onClick={()=>ask(true)}>Apply to {selected.length} {table}</button></>}
   </div>}
   {!list.length&&<p>No suggestions in this group.</p>}
   {list.slice(0,limit).map(({row,changes,flags,title,detail,extra})=><article className="clean-row" key={row.id}>
    <div className="clean-bar">
     {flags.length?<strong>{title}</strong>:<label><input type="checkbox" checked={!skip.includes(row.id)} disabled={!!progress} onChange={e=>{ask(false);exclude(e.target.checked?skip.filter(id=>id!==row.id):[...skip,row.id])}}/>{title}</label>}
     {!!flags.length&&<button className="secondary" disabled={busy} onClick={()=>edit(row)}>Review record</button>}
    </div>
    {flags.map(f=><p key={f}>{f}</p>)}
    {!flags.length&&Object.entries(changes).map(([field,value])=><div className="clean-diff" key={field}>
     <small>{field==='company_id'?'Company':field.replaceAll('_',' ')}</small>
     <span>{field==='notes'?'Keep original notes':display(field,row[field])}</span>
     <strong>→ {field==='notes'?'Add “'+detail+'”':display(field,value)}</strong>
    </div>)}
    {(row.notes||extra)&&<details className="import-detail"><summary>Source notes</summary><p className="clean-text">{[row.notes,extra].filter(Boolean).join('\n\n')}</p></details>}
   </article>)}
   {list.length>limit&&<button className="secondary" onClick={()=>more(limit+20)}>Show more suggestions</button>}
  </>}
 </section>;
}

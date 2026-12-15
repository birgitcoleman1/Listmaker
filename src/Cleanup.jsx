import React,{useState} from 'react';
import {cleanupPlan,applyCleanup,splitNotes} from './cleanup.js';

export function RecordNotes({notes}){
 const {summary,original}=splitNotes(notes);
 return <>{summary&&<p className="clean-text">{summary}</p>}{original&&<details className="import-detail"><summary>Original import notes</summary><p className="clean-text">{original}</p></details>}</>;
}

export default function Cleanup({db,org,companies,row,table,reload}){
 const [preview,set]=useState(null),[busy,wait]=useState(false),[message,notify]=useState('');
 function run(){
  notify('');
  const isCompany=table==='companies';
  const result=cleanupPlan(companies,isCompany?[]:[row],isCompany?row.id:'');
  set(result[table][0]||{changes:{},flags:['No clear changes found for this record.']});
 }
 async function save(){
  wait(true);
  try{
   await applyCleanup(db,org,table,preview);
   set(null);notify('Changes saved.');
   await reload();
  }catch(e){notify(e.code==='23505'?'A matching record already exists. No changes saved.':e.message)}
  finally{wait(false)}
 }
 return <div className="single-cleanup">
  <button type="button" className="secondary" disabled={busy} aria-expanded={!!preview} onClick={()=>{if(preview){set(null);notify('')}else run()}}>{preview?'Close cleanup':'Run cleanup'}</button>
  {message&&<p role="status">{message}</p>}
  {preview&&<section aria-label="Cleanup preview">
   {preview.flags.length?preview.flags.map(f=><p key={f}>{f}</p>):<>
    <h4>Suggested changes</h4>
    {Object.entries(preview.changes).map(([field,value])=><div className="clean-diff" key={field}>
     <small>{field==='company_id'?'Company':field.replaceAll('_',' ')}</small>
     <span>{field==='notes'?'Keep original notes':row[field]||'Empty'}</span>
     <strong>→ {field==='notes'?'Add “'+preview.detail+'”':field==='company_id'?companies.find(c=>c.id===value)?.name:value}</strong>
    </div>)}
    <button type="button" disabled={busy} onClick={save}>Apply cleanup</button>
   </>}
   {(row.notes||preview.extra)&&<details className="import-detail"><summary>Source notes</summary><p className="clean-text">{[row.notes,preview.extra].filter(Boolean).join('\n\n')}</p></details>}
  </section>}
 </div>;
}

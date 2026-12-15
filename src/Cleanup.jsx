import {companyContact,findCompanyContact,saveCompanyContact} from './company-contact.js';
import React,{useState} from 'react';
import {cleanupPlan,applyCleanup,splitNotes} from './cleanup.js';

export function RecordNotes({notes}){
 const {summary,original}=splitNotes(notes);
 return <>{summary&&<p className="clean-text">{summary}</p>}{original&&<details className="import-detail"><summary>Original import notes</summary><p className="clean-text">{original}</p></details>}</>;
}

export default function Cleanup({db,org,companies,row,table,reload}){
 const [preview,set]=useState(null),[busy,wait]=useState(false),[message,notify]=useState('');
 const [match,found]=useState(null);
 async function run(){
  found(null);
  notify('');
  const isCompany=table==='companies';
  const result=cleanupPlan(companies,isCompany?[]:[row],isCompany?row.id:'');
  const candidate=isCompany&&companyContact(row.notes);
  if(candidate){
   wait(true);
   try{found({candidate,...await findCompanyContact(db,row,candidate)})}
   catch{notify('Could not check existing contacts. Close and run cleanup again.')}
   finally{wait(false)}
  }
  set(result[table][0]||{changes:{},flags:candidate?[]:['No clear changes found for this record.']});
 }
 async function link(){
  wait(true);notify('');
  try{
   const contact=await saveCompanyContact(db,row,match.candidate,match);
   found({...match,contact,action:'linked'});
   await reload();
  }catch(e){notify(e.code==='23505'?'This contact already exists. Run cleanup again.':e.message)}
  finally{wait(false)}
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
   {match&&<div className="company-match">
    <strong>{match.candidate.first_name} {match.candidate.last_name}</strong>
    <p>{match.candidate.email}</p>
    {match.action==='linked'?<p>Already linked to {row.name}. <a href={'/lm/contacts/'+match.contact.id}>Open contact</a></p>:
     match.action==='deleted'?<p>Found in Deleted contacts. Restore the card before linking.</p>:
     match.action==='review'?<p>Check the existing contact. The name, email or company conflicts with another record.</p>:
     <button type="button" disabled={busy} onClick={link}>{match.action==='create'?'Create and link contact':'Link existing contact'}</button>}
   </div>}
   {preview.flags.length?preview.flags.map(f=><p key={f}>{f}</p>):Object.keys(preview.changes).length>0&&<>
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

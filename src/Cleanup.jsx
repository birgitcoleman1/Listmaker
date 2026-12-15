import {SplitCards,splitPeople} from './ContactLinks.jsx';
import {detectValues,destinations,remainingNotes,web} from './note-values.js';
import {companyContact,findCompanyContact,saveCompanyContact} from './company-contact.js';
import React,{useState} from 'react';
import {cleanupPlan,applyCleanup,splitNotes} from './cleanup.js';

export function CompanyFields({row}){
 const url=web(row.website);
 return <>{row.industry&&<p>{row.industry}</p>}{row.website&&<p>{url?<a target="_blank" rel="noopener noreferrer" href={url}>{row.website}</a>:row.website}</p>}{row.address&&<p>Address: {row.address}</p>}</>;
}

export function RecordNotes({notes}){
 const {summary,original}=splitNotes(notes);
 return <>{summary&&<p className="clean-text">{summary}</p>}{original&&<details className="import-detail"><summary>Import notes</summary><p className="clean-text">{original}</p></details>}</>;
}

export default function Cleanup({db,org,companies,row,table,reload}){
 const [preview,set]=useState(null),[busy,wait]=useState(false),[message,notify]=useState('');
 const [match,found]=useState(null);
 async function run(){
  found(null);
  notify('');
  const isCompany=table==='companies';
  const people=!isCompany&&splitPeople(row);
  if(people){set({people,flags:[],changes:{}});return}
  const result=cleanupPlan(companies,isCompany?[]:[row],isCompany?row.id:'');
  const item=result[table][0]||{row,changes:{},flags:[]};
  const {urls,addresses}=detectValues(row.notes);
  const location=isCompany?'address':'location';
  if(!row[location]&&addresses.length===1){
   if(!isCompany||'address' in row)item.changes[location]=addresses[0];
   else item.addressHint=addresses[0];
  }
  if(isCompany&&urls.length===1){
   const url=new URL(urls[0]);
   const matches=destinations(url.href,companies);
   const target=matches[0];
   const brand=target?.name.toLowerCase().replace(/[^a-z0-9]/g,'');
   const host=url.hostname.replace(/^www\./,'').split('.');
   if(matches.length===1&&target.id!==row.id&&brand.length>=4&&host.length===2&&host[0]===brand&&url.pathname==='/'&&!url.search&&!url.hash&&(!target.website||web(target.website)===url.href)){
    await assignWebsite(target,url.href);return;
   }
  }
  if(isCompany&&!row.website&&urls.length){
   delete item.changes.website;
   if(urls.length===1&&destinations(urls[0],companies).every(c=>c.id===row.id))item.changes.website=urls[0];
   else item.urls=urls;
  }
  const candidate=isCompany&&companyContact(row.notes);
  if(candidate&&[candidate.first_name,candidate.last_name].join(' ').toLowerCase()===row.name.toLowerCase()){
   set({...item,flags:[...item.flags,'Check the contact name before linking.']});return;
  }
  let linked;
  if(candidate){
   wait(true);
   try{
    const match=await findCompanyContact(db,row,candidate);
    if(match.action==='linked')linked=candidate;
    found({candidate,...match});
   }
   catch{notify('Could not check existing contacts. Close and run cleanup again.')}
   finally{wait(false)}
  }
  const remaining=remainingNotes({...row,...item.changes},linked);
  if(remaining!==(row.notes||''))item.changes.notes=remaining;
  if(!item.flags.length&&!Object.keys(item.changes).length&&!candidate&&!item.urls&&!item.addressHint)item.flags.push('No clear changes found for this record.');
  set(item);
 }
 async function assignWebsite(target,url){
  wait(true);notify('');
  try{
   if(!target.website)await applyCleanup(db,org,'companies',{row:target,changes:target.id===row.id?{website:url,notes:remainingNotes({...row,website:url})}:{website:url},flags:[]});
   if(target.id!==row.id){
    const notes=remainingNotes(row,null,url);
    if(notes!==row.notes)await applyCleanup(db,org,'companies',{row,changes:{notes},flags:[]});
   }
   notify('Website saved for '+target.name+'.');set(null);await reload();
  }catch(e){notify(e.message)}
  finally{wait(false)}
 }
 async function link(){
  wait(true);notify('');
  try{
   const contact=await saveCompanyContact(db,row,match.candidate,match);
   found({...match,contact,action:'linked'});
   const notes=remainingNotes(row,match.candidate);
   if(notes!==(row.notes||''))await applyCleanup(db,org,table,{row,changes:{notes},flags:[]});
   set(null);notify('Contact linked to '+row.name+'.');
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
   {preview.people&&<SplitCards people={preview.people} db={db} org={org} row={row} reload={reload}/>}
   {preview.addressHint&&<p>Address found: {preview.addressHint}. Run the company address SQL and refresh to save it.</p>}
   {preview.urls?.map(url=><div key={url}><p>Which company owns <a href={url} target="_blank" rel="noopener noreferrer">{url}</a>?</p>
    {[...destinations(url,companies).filter(c=>c.id!==row.id&&(!c.website||web(c.website)===url)),row].map(c=><button type="button" className="secondary" disabled={busy} key={c.id} onClick={()=>assignWebsite(c,url)}>Use for {c.name}</button>)}
   </div>)}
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
     <span>{field==='notes'?'Remove resolved entries':row[field]||'Empty'}</span>
     <strong>→ {field==='notes'?(value||'No notes remaining'):field==='company_id'?companies.find(c=>c.id===value)?.name:value}</strong>
    </div>)}
    <button type="button" disabled={busy} onClick={save}>Apply cleanup</button>
   </>}
   {(row.notes||preview.extra)&&<details className="import-detail"><summary>Source notes</summary><p className="clean-text">{[row.notes,preview.extra].filter(Boolean).join('\n\n')}</p></details>}
  </section>}
 </div>;
}

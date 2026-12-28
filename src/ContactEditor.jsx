import {RecordNotes} from './Cleanup.jsx';
import {changeVisibility} from './contact-history.js';
import React,{useState} from 'react';

const fields = {
 first_name:'First name', last_name:'Last name', email:'Email', phone:'Phone',
 job_title:'Job title', additional_emails:'Additional emails', location:'Location',
 source:'Source', outreach_status:'Outreach status', relationship_status:'Original relationship notes',
 partner_referrals:'Original referral notes', scope_of_work:'Scope of work', notes:'Notes'
};

export default function ContactEditor({contact,companies,db,org,onDone,busy,stop,embedded=false,compact=false,deleteOnly=false}){
 const [mode,setMode]=useState('view');
 const [pending,setPending]=useState(false);
 const [error,setError]=useState('');
 const disabled=pending||busy;
 function change(next){setError('');setMode(next)}
 async function commit(changes){
  setPending(true);setError('');
  try{
   if(!changes){
    await changeVisibility(db,org,contact,!contact.deleted,stop);
    onDone(contact.deleted?'Contact restored.':'Moved to Deleted contacts. History preserved.');
    return;
   }
   const query=db.from('contacts').update(changes);
   const result=await query.eq('organization_id',org).eq('id',contact.id).select('id').maybeSingle();
   if(result.error)throw result.error;
   if(!result.data)throw Error('Contact unavailable or you do not have permission to make this change.');
   if(embedded){setPending(false);change('view')}
   await onDone('Contact saved.');
  }catch(e){
   setError(e.code==='23505'?'Another contact already uses that email address.':e.message);
   setPending(false);
  }
 }
 function save(e){
  e.preventDefault();
  const changes={};
  for(const el of e.currentTarget.elements){
   if(!el.name)continue;
   const key=el.name,value=el.value.trim();
   if(key==='first_name'&&!value){setError('Enter a first name.');el.focus();return}
   if(key==='additional_emails'){
    const emails=value.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);
    if(emails.some(x=>!/^\S+@[^@\s]+$/.test(x))){setError('Check the additional email addresses.');el.focus();return}
    if(JSON.stringify(emails)!==JSON.stringify(contact[key]||[]))changes[key]=emails;
   }else if(value!==(contact[key]??''))changes[key]=value||null;
  }
  if(Object.keys(changes).length)commit(changes);else change('view');
 }
 const cancel=<button type="button" className="secondary" disabled={pending} onClick={()=>change('view')}>Cancel</button>;
 const alert=error&&<p role="alert" className="error">{error}</p>;
 if(deleteOnly&&mode!=='delete')return <div className="contact-controls"><button type="button" className="contact-delete" disabled={disabled} onClick={()=>change('delete')}>Delete contact</button></div>
 if(mode==='delete')return <div>
  <p>Move <strong>{[contact.first_name,contact.last_name].filter(Boolean).join(' ')||contact.email||'this contact'}</strong> to Deleted contacts? Emails, notes and linked records will stay available. Active follow-ups will stop. You can restore this contact later.</p>
  {alert}<div className="contact-controls">{cancel}<button disabled={disabled} className="contact-delete" onClick={()=>commit(null)}>Confirm deletion</button></div>
 </div>;
 if(mode==='edit')return <form onSubmit={save}>
  <div className="form-grid">
   {Object.entries(fields).filter(([name])=>!compact||!['relationship_status','outreach_status','partner_referrals'].includes(name)).map(([name,label])=>{
    const value=name==='additional_emails'?(contact[name]||[]).join(', '):contact[name]??'';
    return <label key={name}>{label}
     {['notes','scope_of_work','partner_referrals','additional_emails'].includes(name)?
      <textarea name={name} defaultValue={value} placeholder={name==='additional_emails'?'Separate addresses with commas':undefined}/>:
      <input name={name} type={name==='email'?'email':name==='phone'?'tel':'text'} required={name==='first_name'} defaultValue={value}/>}
    </label>
   })}
   <label>Company<select name="company_id" defaultValue={contact.company_id||''}><option value="">None</option>
    {contact.company_id&&!companies.some(c=>c.id===contact.company_id)&&<option value={contact.company_id}>Current company</option>}
    {companies.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
  </div>
  {alert}<div className="contact-controls contact-save-actions"><button type="submit" disabled={disabled}>{pending?"Saving…":"Save changes"}</button>{cancel}</div>
 </form>;
 return <>
  {compact&&!contact.deleted&&<><div className="contact-identity">{[contact.job_title,companies.find(c=>c.id===contact.company_id)?.name].filter(Boolean).join(' · ')}<div>{[contact.email,contact.phone].filter(Boolean).join(' · ')}</div></div><button aria-label="Edit contact" disabled={disabled} onClick={()=>change('edit')}>Edit</button></>}
  {compact&&!contact.deleted?<details className="card-extra"><summary>Contact details</summary>{Object.entries(fields).slice(5).map(([k,label])=>contact[k]&&<p key={k}><strong>{label}</strong> {Array.isArray(contact[k])?contact[k].join(', '):String(contact[k])}</p>)}</details>:<>
  {contact.deleted?<><p>Deleted contact. Restoring will not restart workflows.</p>{alert}<button disabled={disabled} onClick={()=>commit(null)}>Restore contact</button></>:<div className="contact-controls"><button disabled={disabled} onClick={()=>change('edit')}>Edit contact</button>{!embedded&&<button className="contact-delete" disabled={disabled} onClick={()=>change('delete')}>Delete contact</button>}</div>}
  <p>{[contact.job_title,companies.find(c=>c.id===contact.company_id)?.name].filter(Boolean).join(' · ')}</p>
  {Object.entries(fields).slice(2).map(([key,label])=>{
   const value=key==='additional_emails'?contact[key]?.join(', '):contact[key];
   if(key==='notes')return <RecordNotes key={key} notes={value}/>;
   return value?<p key={key}><strong>{label}</strong> {value}</p>:null;
  })}
 </>}
 </>;
}

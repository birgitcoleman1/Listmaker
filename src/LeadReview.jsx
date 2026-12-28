import React,{useState} from 'react';

export const isClean=c=>c?.lead_status==='cleaned';
export function LeadBadge({contact}){
 return <span className={'lead-status '+(isClean(contact)?'cleaned':'')}>{isClean(contact)?'Reviewed':'Needs review'}</span>;
}
export function LeadReview({db,org,contact,onSaved}){
 const [confirm,set]=useState(false),[busy,wait]=useState(false),[error,warn]=useState('');
 const clean=isClean(contact);
 async function save(){
  wait(true);warn('');
  try{
   const {data:current,error:readError}=await db.from('contacts').select('*').eq('organization_id',org).eq('id',contact.id).single();
   if(readError)throw readError;
   if(!current||Object.keys(current).some(k=>JSON.stringify(current[k])!==JSON.stringify(contact[k])))throw Error('This card changed. Reopen it and review the latest details.');
   let query=db.from('contacts').update({lead_status:clean?'imported':'cleaned'}).eq('organization_id',org).eq('id',contact.id).eq('lead_status',contact.lead_status);
   for(const field of ['first_name','last_name','email','company_id','category']){
    query=current[field]==null?query.is(field,null):query.eq(field,current[field]);
   }
   const {data,error}=await query.select('*').single();
   if(error)throw error;
   if(!data||isClean(data)===clean)throw Error('Status was not changed. Refresh and review this contact.');
   await onSaved(data);set(false);
  }catch(e){warn(e.message)}finally{wait(false)}
 }
 return <section className="lead-review">
  <LeadBadge contact={contact}/>
  {!contact.lead_status?<p>Workflow access is locked until the lead review SQL is installed.</p>:<>
   <p>{clean?'Eligible for workflows. Editing this card resets approval and stops pending follow-ups.':'Workflows are locked until you review and approve this contact.'}</p>
   {confirm?<><p>{clean?'Stop pending workflow steps and return this lead to Needs review?':'Confirm the name, company and email are correct. Approval does not start a workflow.'}</p>
    <button disabled={busy} onClick={save}>{clean?'Confirm return':'Confirm Reviewed'}</button>{' '}
    <button disabled={busy} className="secondary" onClick={()=>set(false)}>Cancel</button></>:<button className="secondary" onClick={()=>set(true)}>{clean?'Return to Needs review':'Mark as Reviewed'}</button>}
  </>}
  {error&&<p role="alert">{error}</p>}
 </section>;
}

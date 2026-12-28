import {normalizeContact} from './import-case.js';
async function resolveCompany(db,org,name){
 if(!name)return null;
 const key=value=>value.trim().replace(/\s+/g,' ').toLowerCase();
 async function find(){
  for(let offset=0;;){
   const {data,error}=await db.from('companies').select('id,name')
    .eq('organization_id',org).order('id').range(offset,offset+499);
   if(error)throw error;
   const match=data.find(c=>key(c.name)===key(name));
   if(match||data.length<500)return match;
   offset+=data.length;
  }
 }
 const existing=await find();
 if(existing)return existing;
 const {data,error}=await db.from('companies').insert({organization_id:org,name}).select('id,name').single();
 if(error?.code==='23505'){
  const match=await find();
  if(match)return match;
 }
 if(error)throw error;
 return data;
}
export function capturePayload(org,values) {
 const payload={p_organization_id:org};
 for(const key of ['first_name','last_name','email','phone','job_title','category','event_id','notes']) payload['p_'+key]=values[key]?.trim()||null;
 return payload;
}
export async function saveCapturedContact(db,org,values,image) {
 values=normalizeContact(values);
 const company=await resolveCompany(db,org,values.company?.trim());
 const {data:id,error}=await db.rpc('capture_contact',capturePayload(org,values));
 if(error)throw error;
 let warning='';
 if(company){
  try{
   const result=await db.from('contacts').update({company_id:company.id}).eq('organization_id',org).eq('id',id).select('id').single();
   if(result.error||!result.data)throw Error('Link failed');
  }catch{
   warning='Contact saved. Open Edit contact and select '+company.name+' to finish linking the company.';
  }
 }
 if(image){
  try{const {error:uploadError}=await db.storage.from('business-cards').upload(`${org}/${id}/${crypto.randomUUID()}.${image.type.split('/')[1]}`,image);if(uploadError)warning+=' Contact saved, but the card photo could not be uploaded.';}
  catch{warning+=' Contact saved, but the card photo could not be uploaded.';}
 }
 return {id,warning:warning.trim(),values};
}

// Inbox drafts are reviewed manually. Return success only for a readable contact.
export async function saveInboxContact(db,org,input){
 const values=normalizeContact(input)
 const fields=capturePayload(org,values)
 const email=fields.p_email?.toLowerCase()
 if(!fields.p_first_name||!email)throw Error('Enter the contact’s first name and email.')
 const company=await resolveCompany(db,org,values.company?.trim())
 const row={organization_id:org,first_name:fields.p_first_name,last_name:fields.p_last_name,
  email,phone:fields.p_phone,job_title:fields.p_job_title,category:fields.p_category,
  notes:fields.p_notes,source:'Inbox',company_id:company?.id||null}
 const inserted=await db.from('contacts').insert(row).select('id').single()
 if(inserted.error?.code==='23505')throw Error('This email already exists. Check Contacts, Deleted contacts and Lost & Found.')
 if(inserted.error)throw inserted.error
 const id=inserted.data?.id
 if(!id)throw Error('No contact ID returned. Check Contacts before retrying.')
 const check=await db.from('contacts').select('id,email,quarantined_at').eq('organization_id',org).eq('id',id).single()
 if(check.error||!check.data||check.data.quarantined_at||check.data.email?.toLowerCase()!==email)
  throw Error('Could not verify the saved contact. Check Contacts before retrying. '+(check.error?.message||''))
 let warning=''
 if(fields.p_event_id){
  try{
   const link=await db.from('contact_events').insert({organization_id:org,contact_id:id,event_id:fields.p_event_id})
   if(link.error)throw link.error
  }catch{warning='Contact saved. The event could not be linked.'}
 }
 return {id,values:{...values,email},warning}
}

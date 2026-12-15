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

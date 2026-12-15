// Keep the original contact ID and every foreign key. The newest lifecycle
// event determines visibility, independently of ordinary timeline notes.
const kinds=['contact_deleted','contact_restored'];
function events(db,org){
 return db.from('activities').select('id,contact_id,kind,created_at')
  .eq('organization_id',org).in('kind',kinds)
  .order('created_at',{ascending:false}).order('id',{ascending:false});
}
export async function isDeleted(db,org,id){
 const {data,error}=await events(db,org).eq('contact_id',id).limit(1);
 if(error)throw error;
 return data[0]?.kind==='contact_deleted';
}
export async function deletedContacts(db,org){
 const seen=new Set(),deleted=new Set();
 for(let offset=0;;){
  const {data,error}=await events(db,org).range(offset,offset+499);
  if(error)throw error;
  if(!data.length)return deleted;
  for(const row of data){
   if(seen.has(row.contact_id))continue;
   seen.add(row.contact_id);
   if(row.kind==='contact_deleted')deleted.add(row.contact_id);
  }
  offset+=data.length;
 }
}
export async function changeVisibility(db,org,contact,remove,stop){
 if(remove&&contact.enrolled)await stop();
 const {data,error}=await db.from('activities').insert({
  organization_id:org,contact_id:contact.id,
  kind:remove?'contact_deleted':'contact_restored',
  description:remove?'Moved to Deleted contacts.':'Restored to active contacts.'
 }).select('id').single();
 if(error)throw error;
 if(!data)throw Error('Could not change contact visibility.');
}

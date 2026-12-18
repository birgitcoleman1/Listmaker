import {isDeleted} from '../../src/contact-history.js';
import{authorize,data,response}from'../lib/shared.mjs';
export async function handler(event){try{const{db,body,user}=await authorize(event);if(!body.stop){
 const contact=await data(db.from('contacts').select('*').eq('organization_id',body.organization_id).eq('id',body.contact_id).maybeSingle());
 if(contact?.quarantined_at)throw Error('Restore this contact from Lost & Found before starting a workflow.');
 if(contact?.lead_status!=='cleaned')throw Error('Mark this contact as Cleaned before starting a workflow.');
}
if(!body.stop&&await isDeleted(db,body.organization_id,body.contact_id))throw Error('Restore this contact before starting a workflow.');const id=await data(db.rpc('manage_enrollment',{p_org:body.organization_id,p_contact:body.contact_id,p_user:user.id,p_stop:!!body.stop}));return response(200,{id})}catch(e){return response(400,{error:e.message})}}

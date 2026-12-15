import {data} from './shared.mjs';

// Same designated account as docs/website-masteradmin.sql. Never use its
// sender for a workspace merely because the visitor has a Listmaker login.
const adminId='6942d7aa-445a-4fc3-93b9-3725646ad4b9';
const adminEmail='birgit@birgitcoleman.com';
export async function workflowSender(db,org){
 const owner=await data(db.from('organization_members').select('user_id')
  .eq('organization_id',org).eq('user_id',adminId).eq('role','owner').maybeSingle());
 const local=await data(db.from('sending_identities').select('from_email,verified,sending_enabled').eq('organization_id',org));
 const enabled=row=>row.verified&&row.sending_enabled;
 if(!owner){
  const allowed=local.filter(enabled);
  if(allowed.length!==1)throw Error('This workspace needs one verified, enabled workflow sender.');
  return allowed[0].from_email;
 }
 const configured=local.filter(row=>row.from_email.toLowerCase()===adminEmail);
 if(configured.length){
  if(!configured.some(enabled))throw Error('The administrator sender is disabled or unverified in this workspace.');
  return adminEmail;
 }
 // A new company can share the verified sender from the same owner's workspaces.
 const memberships=await data(db.from('organization_members').select('organization_id').eq('user_id',adminId).eq('role','owner'));
 const verified=await data(db.from('sending_identities').select('from_email')
  .in('organization_id',memberships.map(m=>m.organization_id)).eq('from_email',adminEmail)
  .eq('verified',true).eq('sending_enabled',true).limit(1));
 if(!verified.length)throw Error('The administrator email needs a verified, enabled Postmark sender.');
 return adminEmail;
}

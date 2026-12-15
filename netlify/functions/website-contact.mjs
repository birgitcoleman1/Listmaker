import {notifySubmission} from '../lib/website-notification.mjs';
import {admin,data,response} from '../lib/shared.mjs';
import {issueChallenge,checkChallenge,validateContact,allowedContactOrigin,addressHash} from '../lib/contact-form.mjs';
export async function handler(event){try{const ip=event.headers?.['x-nf-client-connection-ip']||event.requestContext?.identity?.sourceIp||'unknown';if(event.httpMethod==='GET')return response(200,{token:issueChallenge(ip)});if(event.httpMethod!=='POST')return response(405,{error:'Method not allowed'});if(!allowedContactOrigin(event.headers?.origin))return response(403,{error:'Please submit the form from this website'});if((event.body||'').length>20000)return response(413,{error:'Message is too large'});let body;try{body=JSON.parse(event.body||'{}')}catch{return response(400,{error:'Invalid form data'})}if(body.website)return response(200,{ok:true});const challenge=checkChallenge(body.token,ip),fields=validateContact(body);const db=admin();await data(db.rpc('submit_website_contact',{p_nonce:challenge.nonce,p_ip_hash:addressHash(ip),p_name:fields.name,p_email:fields.email,p_organization:fields.organization,p_subject:fields.subject,p_message:fields.message}));
 // A saved submission stays successful even if the notification fails.
 try{
  const status=await notifySubmission(db,challenge.nonce);
  if(status&&status!=='accepted')console.error('Website email notification:',status);
 }catch{console.error('Website notification tracking unavailable')}
 return response(200,{ok:true})}catch(e){const known=/required|valid email|too long|reload|wait a few|Too many messages|temporarily unavailable/.test(e.message);return response(400,{error:known?e.message:'Message could not be saved. Please try again later.'})}}

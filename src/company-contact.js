import {readNotes} from './cleanup.js';
import {normalizeContact} from './import-case.js';
import {isDeleted} from './contact-history.js';

const address=/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const person=/^([\p{L}’'-]+)\s+([\p{L}’'-]+)$/u;
const lower=s=>(s||'').trim().toLowerCase();
export function companyContact(notes=''){
 const pairs=new Map();
 function add(name,email){
  const match=name.trim().match(person);
  if(!match||!email)return;
  const suggestion=normalizeContact({first_name:match[1],last_name:match[2],email});
  pairs.set(JSON.stringify(suggestion),suggestion);
 }
 for(const line of (notes||'').split(/\r?\n/)){
  const text=line.replace(/^(?:[A-Z]{1,2}|contact|name|person):\s*/i,'').trim();
  const emails=text.match(address)||[];
  if(emails.length!==1)continue;
  const [before,after]=text.split(emails[0]);
  if(!after.trim().replace(/^>$/,''))add(before.replace(/[\s<,;|:]+$/,''),emails[0]);
 }
 const fields=readNotes(notes);
 const emails=[...new Set((fields.info||[]).join(' ').match(address)||[])];
 if(fields.person?.length===1&&emails.length===1)add(fields.person[0].replace(/,\s*(CEO|Founder|President)$/i,''),emails[0]);
 if(!pairs.size){
  const lines=(notes||'').split(/\r?\n/).map(line=>line.replace(/^(?:[A-Z]{1,2}|contact|name|email|e-mail):\s*/i,'').trim());
  const exact=lines.filter(line=>line.match(address)?.[0]===line);
  if(exact.length===1){
   const i=lines.indexOf(exact[0]);
   if(i>0&&person.test(lines[i-1])&&!/^(?:company|organization):/i.test((notes||'').split(/\r?\n/)[i-1]))add(lines[i-1],exact[0]);
  }
 }
 return pairs.size===1?[...pairs.values()][0]:null;
}

export function decideContact(candidate,company,matches){
 const emailMatches=matches.filter(r=>[r.email,...(r.additional_emails||[])].some(e=>lower(e)===candidate.email));
 const full=lower(candidate.first_name+' '+candidate.last_name);
 const sameName=r=>lower([r.first_name,r.last_name].filter(Boolean).join(' '))===full;
 const options=emailMatches.length?emailMatches:matches.filter(sameName);
 if(!options.length)return {action:'create'};
 const contact=options[0];
 if(options.length!==1||!sameName(contact)||(!emailMatches.length&&contact.email)||
    (contact.company_id&&contact.company_id!==company.id))return {action:'review'};
 if(contact.company_id===company.id&&emailMatches.length)return {action:'linked',contact};
 return {action:'link',contact};
}

export async function findCompanyContact(db,company,candidate){
 const base=()=>db.from('contacts').select('id,first_name,last_name,email,additional_emails,company_id')
  .eq('organization_id',company.organization_id);
 const email=candidate.email.replace(/[_%]/g,'\\$&');
 const results=await Promise.all([
  base().ilike('email',email),
  base().contains('additional_emails',[candidate.email]),
  base().ilike('first_name',candidate.first_name).ilike('last_name',candidate.last_name),
  base().ilike('first_name',candidate.first_name+' '+candidate.last_name)
 ]);
 const found=new Map();
 for(const {data,error} of results){
  if(error)throw error;
  for(const item of data)found.set(item.id,item);
 }
 const result=decideContact(candidate,company,[...found.values()]);
 if(result.contact&&await isDeleted(db,company.organization_id,result.contact.id))return {action:'deleted'};
 return result;
}

export async function saveCompanyContact(db,company,candidate,previous){
 const next=await findCompanyContact(db,company,candidate);
 if(next.action!==previous.action||next.contact?.id!==previous.contact?.id)throw Error('The match has changed. Run cleanup again.');
 const table=db.from('contacts');
 let query;
 if(next.action==='create'){
  query=table.insert({...candidate,organization_id:company.organization_id,company_id:company.id});
 }else if(next.action==='link'){
  const existing=next.contact;
  query=table.update({company_id:company.id,...(!existing.email?{email:candidate.email}:{})})
   .eq('organization_id',company.organization_id).eq('id',existing.id);
  query=existing.company_id?query.eq('company_id',company.id):query.is('company_id',null);
  if(!existing.email)query=existing.email===null?query.is('email',null):query.eq('email','');
 }else throw Error('Check the existing contact before linking.');
 const {data,error}=await query.select('id').single();
 if(error)throw error;
 return data;
}

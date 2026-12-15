import {normalizeContact} from './import-case.js';

const clean=s=>String(s??'').replace(/[\u200b\ufeff]/g,'').trim().replace(/[ \t]+/g,' ');
const key=s=>clean(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const empty=s=>!clean(s);
const wide={B:'company',C:'person',D:'info',E:'outreach_status',F:'relationship_status',G:'location',H:'source',I:'partner_referrals',J:'scope_of_work'};
const layouts={
 Newtopia26:wide,MiscPipe:wide,'Wendy+Kenn':{A:'company',B:'person',C:'partner_referrals',D:'scope_of_work',E:'source'},
 BeyondCPG:{A:'company',B:'person',C:'info'},Partners:{A:'company',B:'person',C:'source',D:'scope_of_work'},
 HOT:{A:'company',B:'person',C:'source'},Fashion:{A:'company',B:'person',D:'source'},JD:{A:'company',B:'person',C:'scope_of_work'}
};
const labels={company:'company',employer:'company',organization:'company',contact:'person',name:'person','full name':'person',email:'info','e-mail':'info','contact info':'info',phone:'info',mobile:'info',tel:'info','job title':'job_title',title:'job_title',role:'job_title',location:'location',city:'location',source:'source',industry:'industry',website:'website','outreach status':'outreach_status','relationship status':'relationship_status',partner:'partner_referrals',sow:'scope_of_work'};
const role=/^(?:(?:co[- ]?)?founder|president|chairman|director|head of|vice president|vp|ceo|cmo|coo|cto|cfo|sales|marketing|partner|owner|manager)\b/i;
const mail=/[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const phone=/(?:\+?\d[\d ().-]{7,}\d)/g;
const unique=arr=>[...new Set(arr.filter(Boolean))];
export function splitNotes(notes=''){
 const text=notes||'';
 const at=text.search(/^Imported from .+? \/ .+? \/ row \d+/m);
 return at<0?{summary:text,original:''}:{summary:text.slice(0,at).trim(),original:text.slice(at)};
}
export function readNotes(notes){
 const found={};
 let columns={};
 for(const raw of (notes||'').split(/\r?\n/)){
  const line=clean(raw),header=line.match(/^Imported from .+? \/ (.+?) \/ row \d+/);
  if(header){columns=layouts[header[1]]||{};continue}
  const pair=line.match(/^([^:]{1,28}):\s*(.+)$/);
  if(!pair)continue;
  const field=columns[pair[1]]||labels[pair[1].toLowerCase()];
  if(!field||/^(?:n\/a|none|null|unknown|[-?]+)$/i.test(pair[2]))continue;
  (found[field]??=[]).push(pair[2]);
 }
 return found;
}
function companyParts(value){
 const name=clean(value);
 const match=name.match(/^(.+?)\s+[-–—]\s+(.+)$/)||name.match(/^([^,]+),\s+(an?\s+.+)$/i)||name.match(/^([^()]+?)\s+\(([^()]+)\)$/);
 if(!match)return {name};
 return {name:clean(match[1]),detail:clean(match[2])};
}
function site(value){
 if(!value||! /^(?:https?:\/\/)?[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?$/i.test(value))return '';
 try{return new URL(/^https?:/i.test(value)?value:'https://'+value).href}catch{return ''}
}
function indexBy(list,get){
 const index=new Map();
 for(const row of list){
  const k=get(row);
  if(!k)continue;
  if(!index.has(k))index.set(k,[]);
  index.get(k).push(row);
 }
 return index;
}
export function cleanupPlan(companies,contacts,target){
 const index=indexBy(companies,r=>key(companyParts(r.name).name));
 const emails=new Set(contacts.flatMap(r=>[r.email,...(r.additional_emails||[])]).filter(Boolean).map(e=>clean(e).toLowerCase()));
 const byId=new Map(companies.map(c=>[c.id,c]));
 const companyRows=[],contactRows=[];
 for(const row of (target!==undefined?companies.filter(c=>c.id===target):companies)){
  const {name,detail}=companyParts(row.name),notes=readNotes(row.notes);
  const changes={},flags=[];
  const matches=index.get(key(name))||[];
  if(matches.length>1)flags.push('Possible duplicate: '+matches.filter(c=>c.id!==row.id).map(c=>c.name).join(' · '));
  if(detail&&(/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(detail)||/[,/]/.test(name)||/brand name not|\s\/\s/i.test(detail)))flags.push('Check whether this identifies one company.');
  if(name!==row.name&&!flags.length){
   changes.name=name;
   if(detail)changes.notes=[detail,row.notes].filter(Boolean).join('\n\n');
  }
  const websites=unique([...(notes.website||[]),detail].map(site));
  if(empty(row.website)&&websites.length===1)changes.website=websites[0];
  if(empty(row.industry)&&unique(notes.industry||[]).length===1)changes.industry=notes.industry[0];
  if(Object.keys(changes).length||flags.length)companyRows.push({row,changes,flags,title:row.name,detail});
 }
 for(const row of contacts){
  const notes=readNotes(row.notes),changes={},flags=[];
  const title=clean([row.first_name,row.last_name].filter(Boolean).join(' '));
  const companyNotes=byId.get(row.company_id)?.notes;
  const source=readNotes(companyNotes);
  let extra='';
  if(companyNotes&&companyNotes!==row.notes&&source.person?.length===1&&
    key(source.person[0].split(',')[0])===key(title)&&title.split(' ').length>=2){
   for(const [field,values] of Object.entries(source))if(!notes[field])notes[field]=values;
   extra=companyNotes;
  }
  const people=unique(notes.person||[]);
  const person=people[0]||title;
  if(people.length&&key(title)!==key(person)&&!key(person).startsWith(key(title)))flags.push('The imported name differs from the current contact.');
  const [full,...suffix]=person.split(/,\s*|\s+[-–—]\s+/);
  const job=suffix.join(', ');
  const ambiguous=people.length>1||suffix.length>1||(/\b(?:and|or|via|from|for|at|team|contact|owner|founder|unknown|ceo)\b/i.test(full))||/[+&/;]|\band\b/i.test(full)||(job&&!role.test(job))||/\s[+&]\s+[A-Z][a-z]+ [A-Z][a-z]+/.test(job);
  if(ambiguous)flags.push('Check the names and roles before assigning details.');
  if(!ambiguous){
   const names=full.trim().split(/\s+/);
   const same=key(title)===key(person)||key(title)===key(full);
   const simple=names.length===2&&(!job||empty(row.job_title)||key(job)===key(row.job_title))&&names.every(n=>/^[\p{L}’'-]+$/u.test(n));
   if(simple&&empty(row.last_name)&&(same||key(row.first_name)===key(names[0]))){
    if(same&&clean(row.first_name)!==names[0])changes.first_name=names[0];
    changes.last_name=names[1];
   }else if(!row.last_name&&names.length>2)flags.push('Check how to divide this full name.');
   const titles=unique([...(notes.job_title||[]),same&&job&&role.test(job)?job:null]);
   if(empty(row.job_title)&&titles.length===1)changes.job_title=titles[0];
   const info=(notes.info||[]).join(' ');
   if(!info&&row.notes&&!splitNotes(row.notes).original){
    const lines=row.notes.split(/\r?\n/).map(clean);
    for(const line of lines){
     if(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(line)||/^\+?[\d ().-]{10,22}$/.test(line)) (notes.info??=[]).push(line);
    }
   }
   const details=(notes.info||[]).join(' ');
   const addresses=unique((details.match(mail)||[]).map(e=>e.toLowerCase()));
   if(empty(row.email)&&addresses.length){
    if(addresses.length===1&&!emails.has(addresses[0]))changes.email=addresses[0];
    else flags.push('Multiple addresses or an email already in use.');
   }
   const numbers=unique((details.replace(mail,'').match(phone)||[]).filter(n=>/^\d{10,15}$/.test(n.replace(/\D/g,''))));
   if(empty(row.phone)&&numbers.length===1)changes.phone=numbers[0];
   if(numbers.length>1&&empty(row.phone))flags.push('Multiple phone numbers found.');
   for(const field of ['location','source','outreach_status','relationship_status','partner_referrals','scope_of_work']){
    const values=unique(notes[field]||[]);
    if(empty(row[field])&&values.length===1)changes[field]=values[0];
   }
   if(!row.company_id&&notes.company){
    const matches=index.get(key(companyParts(notes.company[0]).name))||[];
    if(matches.length===1&&unique(notes.company).length===1)changes.company_id=matches[0].id;
    else flags.push('No unique company match.');
   }
  }
  if(Object.keys(changes).length||flags.length)contactRows.push({row,changes:normalizeContact(changes),flags,title,extra});
 }
 const proposed=indexBy(contactRows,r=>r.changes.email);
 for(const list of proposed.values())if(list.length>1)for(const item of list){
  delete item.changes.email;item.flags.push('This email appears on multiple cards.');
 }
 return {companies:companyRows,contacts:contactRows};
}

// Only update the reviewed version. Never overwrite a field changed in another tab.
export async function applyCleanup(db,org,table,item){
 const {row,changes}=item;
 if(!['companies','contacts'].includes(table)||row.organization_id!==org||item.flags.length||!Object.keys(changes).length)throw Error('Review this record individually.');
 let query=db.from(table).update(changes).eq('organization_id',org).eq('id',row.id);
 for(const field of new Set([...Object.keys(changes),table==='companies'?'name':'first_name','notes'])){
  if(field==='notes'&&row.updated_at){query=query.eq('updated_at',row.updated_at);continue}
  query=row[field]==null?query.is(field,null):query.eq(field,row[field]);
 }
 const {data,error}=await query.select('id').maybeSingle();
 if(error)throw error;
 if(!data)throw Error('The record changed or is no longer available. Refresh and review it again.');
}

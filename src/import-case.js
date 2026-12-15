const abbreviations=new Set('CEO CFO COO CTO CMO CIO CSO CCO VP SVP EVP AVP HR PR IT AI R&D CPA MBA MD LLC LLP PLC USA UK EU IBM BMW USDA FDA B2B B2C'.split(' '));
const textFields=new Set(['first_name','last_name','company','job_title','location','notes','source','outreach_status','relationship_status','partner_referrals','scope_of_work']);
function normalLine(line,field){
 const person=field==='first_name'||field==='last_name';
 const prose=['notes','scope_of_work','partner_referrals'].includes(field);
 const allCaps=line===line.toUpperCase();
 return line.replace(/https?:\/\/\S+|www\.\S+|\S+@\S+|[\p{L}\p{M}\d]+(?:&[\p{L}\d]+)*/giu,(word,index)=>{
  if(word.includes('@'))return word.toLowerCase();
  if(word.includes('/')||word.includes('.')||word!==word.toUpperCase())return word;
  if(!person&&abbreviations.has(word)&&!(prose&&word==='IT'))return word;
  if(!person&&word==='GMBH')return 'GmbH';
  if(prose&&!allCaps)return word;
  const lower=word.toLowerCase();
  if(prose&&index&&!/[.!?]\s+$/.test(line.slice(0,index)))return lower;
  if(!person&&index&&/^(and|of|the|for|in|at|to)$/.test(lower))return lower;
  return lower.charAt(0).toUpperCase()+lower.slice(1);
 });
}
export function normalizeContact(values){
 return Object.fromEntries(Object.entries(values).map(([field,value])=>{
  if(typeof value!=='string')return [field,value];
  if(field==='email')return [field,value.toLowerCase()];
  if(!textFields.has(field))return [field,value];
  return [field,value.split('\n').map(line=>normalLine(line,field)).join('\n')];
 }));
}

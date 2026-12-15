const tidy=v=>String(v??'').replace(/[\u200b\ufeff]/g,'').trim();
const flat=v=>tidy(v).replace(/\s+/g,' ').toLowerCase();
const compact=v=>flat(v).replace(/[^\p{L}\d]/gu,'');
const header=/^Imported from .+? \/ .+? \/ row \d+/;
const field=line=>tidy(line.replace(/^(?:[A-Z]{1,2}|website|url|web|address|office address|street address|location|phone|email|e-mail|contact|name|company|title|job title|source|industry|person|city):\s*/i,''));
function links(line){
 if(!line.startsWith('_hyperlinks:'))return;
 try{
  const value=JSON.parse(line.slice(line.indexOf(':')+1));
  if(value&&typeof value==='object'&&!Array.isArray(value))return value;
 }catch{}
}
export function web(value){
 const text=tidy(value).replace(/[.,;]+$/,'');
 if(!/^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}(?:[/?#][^\s<>]*)?$/i.test(text)||/\.(xlsx?|csv|png|jpe?g|pdf)$/i.test(text))return '';
 try{
  const url=new URL(/^https?:/i.test(text)?text:'https://'+text);
  if(url.username||url.password||/(^|\.)(linkedin|instagram|facebook|twitter|gmail|youtube|x|outlook)\.com$/i.test(url.hostname))return '';
  return url.href;
 }catch{return ''}
}
function webKey(v){return web(v).replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,'')}
const street=/^(?:\d{1,6}[a-z]?\s+.{1,65}?\s+(?:street|st|road|rd|avenue|ave|boulevard|blvd|lane|ln|drive|dr|way|place|pl|court|ct|parkway|pkwy|highway|hwy|terrace|trail|circle|broadway)\b|P\.?\s*O\.? Box \d+\b|[\p{L} -]+(?:straße|strasse|str\.|weg|platz)\s*\d+)/iu;
export function detectValues(notes){
 const websites=new Map(),addresses=new Set();
 for(const raw of (notes||'').split(/\r?\n/)){
  const line=tidy(raw);
  if(header.test(line))continue;
  const values=links(line);
  for(const v of values?Object.values(values):[field(line)]){
   const url=web(v);
   if(url)websites.set(webKey(url),url);
   else if(!values&&/https?:\/\/|www\./i.test(v)){
    for(const found of v.match(/(?:https?:\/\/|www\.)[^\s<>"()]+/gi)||[]){
     const embedded=web(found);
     if(embedded)websites.set(webKey(embedded),embedded);
    }
   }
   else if(!values&&(street.test(v)||(/^(?:office |street )?address:/i.test(line)&&/\d/.test(v))))addresses.add(v);
  }
 }
 return {urls:[...websites.values()],addresses:[...addresses]};
}
export function destinations(url,companies){
 const host=new URL(url).hostname.replace(/^www\./,'').split('.')[0];
 return companies.filter(c=>compact(c.name)===compact(host)||webKey(c.website)===webKey(url));
}
export function remainingNotes(record,linked,otherWebsite){
 const values=['name','industry','address','location','email','phone','job_title','source','outreach_status','relationship_status','partner_referrals','scope_of_work'].map(k=>record[k]);
 const full=linked?[linked.first_name,linked.last_name].filter(Boolean).join(' '):[record.first_name,record.last_name].filter(Boolean).join(' ');
 const email=linked?.email||record.email;
 if(full)values.push(full,record.job_title&&full+', '+record.job_title);
 if(email)values.push(email,'mailto:'+email);
 const known=new Set(values.filter(Boolean).map(flat));
 const websites=[record.website,otherWebsite].map(webKey).filter(Boolean);
 function resolved(v){
  if(known.has(flat(v))||websites.includes(webKey(v)))return true;
  if(!full||!email)return false;
  return flat(v).replace(/\s*<\s*/,' ').replace(/>$/,'')===flat(full+' '+email);
 }
 const kept=[];
 for(const raw of (record.notes||'').split(/\r?\n/)){
  const line=tidy(raw),map=links(line);
  if(map){
   const rest=Object.entries(map).filter(([,v])=>!resolved(v));
   if(rest.length===Object.keys(map).length)kept.push(raw);
   else if(rest.length)kept.push('_hyperlinks: '+JSON.stringify(Object.fromEntries(rest)));
  }else if(header.test(line)||!line)kept.push(raw);
  else if(!resolved(field(line))){
   const value=field(line);
   if(record.name&&flat(value).startsWith(flat(record.name)+' - ')&&flat(record.notes).includes(flat(value.slice(record.name.length+3))+' imported from '))continue;
   const rest=value.replace(/(?:https?:\/\/|www\.)[^\s<>"()]+/gi,url=>websites.includes(webKey(url))?'':url).trim();
   if(rest)kept.push(rest===value?raw:raw.replace(value,rest));
  }
 }
 return kept.some(l=>tidy(l)&&!header.test(tidy(l)))?kept.join('\n').trim():'';
}

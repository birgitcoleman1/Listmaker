import {normalizeContact} from './import-case.js';
export function parseCard(text) {
 const cleaned=text.replace(/[ \t]*@[ \t]*/g,'@').replace(/([\w])[ \t]+\.[ \t]*(?=[a-z]{2,}\b)/gi,'$1.');
 const lines=cleaned.split('\n').map(s=>s.trim()).filter(Boolean);
 const email=cleaned.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]||'';
 const phone=cleaned.match(/\+?\d[\d ().-]{7,}\d/)?.[0]||'';
 const role=/\b(founder|co-founder|president|director|manager|consultant|partner|engineer|designer|chief|ceo|cfo|coo|cto|sales|marketing)\b/i;
 const company=/\b(inc|llc|llp|ltd|corp|corporation|company|studio|agency|solutions|group|gmbh|plc|partners|brands|foods|beverages|enterprises|industries|consulting|technologies|foundation|associates)\b/i;
 const domain=(email.split('@')[1]||cleaned.match(/www\.([\w.-]+)/i)?.[1]||'').split('.')[0].toLowerCase();
 const matchesDomain=line=>domain.length>=3&&!/^(gmail|yahoo|outlook|hotmail|icloud|aol|protonmail)$/.test(domain)&&line.toLowerCase().replace(/[^a-z0-9]/g,'')===domain;
 const label=/^(?:company|employer|organization)\s*[:–-]\s*/i;
 const eligible=lines.filter(line=>!/@|www\.|https?:|\b(street|avenue|road|suite|boulevard|fax|tel|mobile)\b|\d{5}/i.test(line));
 const business=(eligible.find(l=>label.test(l))||eligible.find(matchesDomain)||eligible.find(l=>company.test(l)&&!role.test(l))||'').replace(label,'').trim();
 const candidates=lines.map((line,index)=>({name:line.split(/[,|]/)[0].trim(),index})).filter(({name})=>!/[\d@:/]/.test(name)&&!role.test(name)&&!company.test(name)&&!matchesDomain(name)&&!/\b(www|street|avenue|road)\b/i.test(name)&&/^[\p{L} .’'-]+$/u.test(name)&&name.split(/\s+/).length>=2&&name.split(/\s+/).length<=4);
 const local=email.split('@')[0].toLowerCase();
 const score=({name,index})=>name.toLowerCase().split(/[ .'-]+/).filter(t=>t.length>1&&local.includes(t)).length*10+(/^[A-ZÀ-Ý][a-zà-ÿ]/.test(name)?2:0)-index*.01;
 const name=candidates.sort((a,b)=>score(b)-score(a))[0]?.name||'';
 const [first_name='',...rest]=name.split(/\s+/);
 return normalizeContact({first_name,last_name:rest.join(' '),email,phone,...(business?{company:business}:{}),job_title:lines.find(line=>role.test(line)&&!line.includes('@')&&line!==business)||'',notes:text});
}
export function renderTemplate(text,contact) {
 return text.replace(/\{\{\s*(first_name|last_name)\s*\}\}/g,(_,key)=>contact[key]||'');
}
export const fields={companies:['name','website','industry','notes'],events:['name','location','starts_at','ends_at','notes'],deals:['title','value','currency','stage','contact_id','company_id','notes'],tasks:['title','due_at','status','contact_id','notes'],email_templates:['name','subject','body'],workflows:['name','category_code','enabled'],categories:['code','name','reminder_days']};

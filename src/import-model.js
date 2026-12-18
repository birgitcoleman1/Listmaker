import {normalizeContact} from './import-case.js';
export const importFields={first_name:'First name (required)',last_name:'Last name',email:'Email',phone:'Phone',job_title:'Job title',company:'Company name',notes:'Notes',source:'Source',location:'Location',outreach_status:'Outreach status',relationship_status:'Relationship status',partner_referrals:'Partner referrals',scope_of_work:'Scope of work'};
const aliases={first_name:['first name','firstname','given name','name','full name','contact name','contact','person'],last_name:['last name','lastname','surname','family name'],email:['email','e mail','email address','work email'],phone:['phone','telephone','tel','mobile','phone number','cell'],company:['company','company name','organization','organisation','business','employer'],job_title:['job title','title','position','role'],notes:['notes','note','comments','comment','description'],location:['location','city','address'],source:['source','lead source'],outreach_status:['outreach status'],relationship_status:['relationship status'],partner_referrals:['partner referrals','referrals'],scope_of_work:['scope of work','scope']};
export const normalizeHeader=s=>String(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const fullNames=['name','fullname','contactname','contact','person','displayname','contactfullname','personname','namefirstlast','namelastfirst','lastfirst','vollername'];
const extra={
 first_name:['first','forename','contact first name','vorname','prénom','nombre',...fullNames],
 last_name:['last','contact last name','nachname','nom de famille','apellido'],
 email:['business email','business email address','work email address','primary email','email 1 value','email 1','email id','mail','email adresse','contact email','correo electrónico','courriel'],
 phone:['business phone','office phone','work phone','cell phone','mobile number','mobile phone','mobile phone number','phone 1 value','direct dial','telefon','telefonnummer','handy','téléphone'],
 company:['company organization','organization name','organisation name','organization 1 name','business name','account name','firma','unternehmen','société','empresa'],
 job_title:['job','designation','professional title','organization 1 title','funktion','poste'],
 location:['business address','mailing address','street address','business city','address 1 formatted','stadt','adresse'],
 notes:['remarks','memo','contact notes','notizen'],source:['origin','referral source'],scope_of_work:['sow']
};
for(const [field,words] of Object.entries(extra))aliases[field].push(...words);
function similar(a,b){
 if(a.length<6||b.length<6||Math.abs(a.length-b.length)>1)return false;
 if(a.length>b.length)return similar(b,a);
 let i=0;while(i<a.length&&a[i]===b[i])i++;
 return a.length===b.length?a.slice(i+1)===b.slice(i+1)||a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2):a.slice(i)===b.slice(i+1);
}
export function suggestMapping(headers,rows=[]){
 const output=headers.map(()=>''),used=new Set(),choices=[];
 headers.forEach((h,i)=>{
  const key=normalizeHeader(h);
  const matches=Object.entries(aliases).filter(([,words])=>words.some(w=>normalizeHeader(w)===key));
  if(matches.length){
   const field=matches[0][0];
   const score=key===normalizeHeader(field)?100:fullNames.includes(key)?65:90;
   choices.push({i,field,score});return;
  }
  const near=Object.entries(aliases).filter(([,words])=>words.some(w=>similar(key,normalizeHeader(w))));
  if(near.length===1){choices.push({i,field:near[0][0],score:55});return}
  const sample=rows.slice(0,30).map(r=>String(r.cells[i]??'').trim()).filter(Boolean);
  if(sample.length<2||/fax|postal|zip|code|id$|secondary|assistant/.test(key))return;
  if(sample.every(v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)))choices.push({i,field:'email',score:40});
  if(sample.every(v=>/^\+?[\d ().-]+$/.test(v)&&/[+() -]/.test(v)&&/^\d{10,15}$/.test(v.replace(/\D/g,''))))choices.push({i,field:'phone',score:40});
 });
 for(const {i,field} of choices.sort((a,b)=>b.score-a.score)){
  if(!used.has(field)){output[i]=field;used.add(field)}
 }
 return output;
}
export function withHeader(sheet,index){
 const headers=(sheet.matrix[index]||[]).map((v,i)=>String(v).trim()||'Column '+(i+1));
 const rows=sheet.matrix.slice(index+1).map((cells,i)=>({cells,rowNumber:index+i+2})).filter(r=>r.cells.some(c=>String(c).trim()));
 return {...sheet,headerIndex:index,headers,rows};
}
export function validateImportRow(row){const errors=[];if(!String(row.first_name||'').trim())errors.push('First name is required');if(row.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email))errors.push('Invalid email address');for(const [k,v]of Object.entries(row)){if(!Object.hasOwn(importFields,k))errors.push('Unsupported field: '+k);if(typeof v!=='string'||v.length>10000)errors.push('Invalid or oversized value: '+k)}return errors}
export function mapImportRows(sheet,mapping){return sheet.rows.map(({cells,rowNumber})=>{const data={};mapping.forEach((f,i)=>{if(f)data[f]=String(cells[i]??'').trim()});if(!mapping.includes('last_name')){const i=mapping.indexOf('first_name');if(i>=0&&fullNames.includes(normalizeHeader(sheet.headers[i]))){const name=data.first_name||'';
 if(!/(?:[+&;]|\band\b)/i.test(name)){
  const reversed=name.match(/^([^,]+),\s*([^,]+)$/);
  if(reversed&&!/\b(ceo|founder|president|director|manager|vp)\b/i.test(reversed[2])&&!reversed[1].trim().includes(' ')){
   data.first_name=reversed[2].trim();data.last_name=reversed[1].trim();
  }else if(!name.includes(',')){
   const words=name.split(/\s+/);
   if(words.length>1)data.last_name=words.pop();
   data.first_name=words.join(' ');
  }
 }}}return {rowNumber,data:normalizeContact(data),errors:validateImportRow(data)}})}
export async function readSpreadsheet(buffer,filename,{emailLinks=false}={}){if(!/\.(xlsx?|csv)$/i.test(filename))throw Error('Choose an .xls, .xlsx or .csv file');if(buffer.byteLength>10*1024*1024)throw Error('File must be under 10 MB');const XLSX=await import('xlsx');const workbook=XLSX.read(buffer,{type:'array',cellDates:false,sheetRows:5021});return workbook.SheetNames.map(name=>{const matrix=XLSX.utils.sheet_to_json(workbook.Sheets[name],{header:1,defval:'',raw:false,blankrows:true});let best=0,score=0;
 matrix.slice(0,20).forEach((cells,i)=>{
  const count=suggestMapping(cells).filter(Boolean).length;
  if(count>score&&(count>=2||!matrix[best]?.some(v=>String(v).trim()))){score=count;best=i}
 });
 const links={}
 if(emailLinks){
  const sheet=workbook.Sheets[name]
  const origin=XLSX.utils.decode_range(sheet['!ref']||'A1').s
  for(const [address,cell] of Object.entries(sheet)){
   if(address.startsWith('!'))continue
   const target=cell?.l?.Target||cell?.f?.match(/^HYPERLINK\("([^"]+)"/i)?.[1]
   if(!/^mailto:/i.test(target))continue
   const {r,c}=XLSX.utils.decode_cell(address)
   let to=target.slice(7).split('?')[0]
   try{to=decodeURIComponent(to)}catch{}
   ;(links[r-origin.r]??={})[c-origin.c]=to
  }
 }
 return withHeader({name,matrix,...(emailLinks?{links}:{})},best);
 }).filter(s=>s.headers.length)}

const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
const text=r=>[r.first_name,r.last_name,r.email,...(r.additional_emails||[]),...(r.emailCandidates||[]),r.company,r.phone,r.file,r.sheet,r.status,r.events,r.source,r.notes,r.history,r.relationship,r.outreach_status,r.lead_status,r.brand].join(' ');
export function searchIndex(contacts,companies,receipts,parked,relationships){
 const firms=new Map(companies.map(c=>[c.id,c.name]));
 const people=new Map(contacts.map(c=>[c.id,{key:'c'+c.id,person:c,company:firms.get(c.company_id),sources:[],roles:[]}]));
 for(const row of receipts)people.get(row.contact_id)?.sources.push(row);
 for(const role of relationships)people.get(role.contact_id)?.roles.push(role);
 const results=[];
 function add(item,fields){
  const words=normalize(fields.join(' '));
  results.push({...item,words,phone:fields.slice(0,1).join('').replace(/\D/g,'')});
 }
 for(const item of people.values()){
  const {person,company,sources,roles}=item;
  const lead=roles.find(r=>r.kind==='lead');
  const status=sources.length?'Transferred':'CRM only';
  add({...item,status,lead},[person.phone,text(person),company,status,...sources.map(text),...roles.map(r=>[r.kind,r.stage?.replace('_',' '),r.brand,r.paused?'paused':'',r.deal_id?'converted':''].join(' '))]);
 }
 for(const {row,batch,status} of parked){
  add({key:JSON.stringify([batch.id,row.id]),person:row,company:row.company,batch,status,roles:[],sources:[]},
    [row.phone,text(row),status,'parked',row.why,row.warning,...(row.original||[])]);
 }
 return results;
}
export function findLeads(index,query,filter){
 const input=normalize(query);
 if(!input)return [];
 const digits=/^[+() .\d-]+$/.test(input)?input.replace(/\D/g,''):'';
 const parts=input.split(/\s+/);
 return index.filter(x=>(!filter||x.status===filter||(filter==='Parked'&&x.batch))&&
  ((digits.length>=4&&x.phone.includes(digits))||parts.every(p=>x.words.includes(p))));
}

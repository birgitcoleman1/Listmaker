import ReviewOption from './ReviewOption.jsx';
import React from 'react';
import {suggest,labels,months} from './classification.js';

export default function WorkbookClassification({row,change,partners,companies,events}){
 const [choice,why]=suggest(row);
 const text=[row.history,row.notes,row.status,row.relationship].join(' ');
 const industry=companies.find(c=>c.name?.toLowerCase()===row.company?.toLowerCase())?.industry;
 const match=partners.find(p=>p.name&&text.toLowerCase().includes(p.name.toLowerCase()))||
  partners.find(p=>industry&&p.industry?.toLowerCase()===industry.toLowerCase());
 const event=events.find(e=>e.name&&text.toLowerCase().includes(e.name.toLowerCase())&&!row.events?.toLowerCase().includes(e.name.toLowerCase()));
 const isLead=k=>!['client','partnership','investor'].includes(k);
 const value=row.classification||{kind:isLead(choice)?'lead':choice,stage:isLead(choice)?choice:'long_term',long:months(text,'long'),warm:months(text,'warm'),partner:'',approved:false};
 const update=patch=>change(row,{classification:{...value,approved:false,...patch}});
 return <details className="classification-options">
 <summary>{value.approved?'Classification approved':'Suggested classification'} · {labels[value.approved?(value.kind==='lead'?value.stage:value.kind):choice]}</summary>
 <p>{why}. Existing relationships keep their settings. New leads stay paused. Changes need approval before batch transfer.</p>
 <label>Relationship<select value={value.kind==='lead'?value.stage:value.kind} onChange={e=>{
 const key=e.target.value;
 update(isLead(key)?{kind:'lead',stage:key}:{kind:key});
 }}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{isLead(k)?'Lead · ':''}{v}</option>)}</select></label>
 {value.kind==='lead'&&['long','warm'].map(k=><label key={k}>{k==='long'?'Long-term':'Warm'} months<input type="number" min="1" max="120" placeholder="Workspace default" value={value[k]} onChange={e=>update({[k]:e.target.value})}/></label>)}
 <label>Partner for follow-up<select value={value.partner} onChange={e=>update({partner:e.target.value})}><option value="">No assignment</option>{partners.map(p=><option value={p.id} key={p.id}>{p.name}{p.id===match?.id?' · suggested':''}</option>)}</select></label>
 {match&&<p>Suggested partner · {match.name}</p>}
 {event&&<button type="button" onClick={()=>change(row,{events:[row.events,event.name].filter(Boolean).join('; ')})}>Add event · {event.name}</button>}
 <ReviewOption title="Apply classification" hint={"Save "+labels[value.kind==='lead'?value.stage:value.kind]+(value.partner?' and assign '+(partners.find(p=>p.id===value.partner)?.name||'the selected partner'):' without a partner assignment')+'.'} checked={value.approved} onChange={e=>update({approved:e.target.checked})}/>
 </details>
}

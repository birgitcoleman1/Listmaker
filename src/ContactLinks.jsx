import React,{useState,useEffect} from 'react';
import {remainingNotes} from './note-values.js';

const full=c=>[c.first_name,c.last_name].filter(Boolean).join(' ').trim();
const fold=s=>s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim();
const setup='Run the contact links SQL in Supabase, then refresh Listmaker.';
export function ContactLinks({db,org,row,contacts,companies,open}){
 const [ids,setIds]=useState([]),[term,search]=useState(''),[error,warn]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  db.from('contact_links').select('a,b').eq('organization_id',org).or('a.eq.'+row.id+',b.eq.'+row.id).then(({data,error})=>{
   if(!active)return;
   if(error)warn(error.code==='PGRST205'?setup:error.message);
   else setIds(data.map(l=>l.a===row.id?l.b:l.a));
  });
  return ()=>{active=false};
 },[org,row.id,db]);
 async function change(id,link){
  setBusy(true);warn('');
  try{
   const {error}=await db.rpc('set_contact_link',{p_org:org,p_left:row.id,p_right:id,p_link:link});
   if(error)throw error;
   setIds(link?[...ids,id]:ids.filter(i=>i!==id));search('');
  }catch(e){warn(e.code==='PGRST202'?setup:e.message==='Check each name'?'Run the optional surnames SQL or enter the missing last names.':e.message)}finally{setBusy(false)}
 }
 const q=fold(term),ready=q.replace(/\s/g,'').length>=4;
 const results=ready?contacts.filter(c=>c.id!==row.id&&!ids.includes(c.id)&&fold(full(c)).includes(q)):[];
 return <section className="linked-cards"><h4>Linked to · {ids.length}/3</h4>
  {ids.map(id=>{
   const card=contacts.find(c=>c.id===id);
   return <div className="linked-row" key={id}>{card?<button className="text-button" onClick={()=>open(card)}>{full(card)}</button>:<span>Unavailable contact</span>}
    <button className="secondary" disabled={busy} onClick={()=>change(id,false)}>Remove link</button></div>
  })}
  {ids.length<3&&<label>Link a contact<input type="search" placeholder="Type at least 4 letters" value={term} onChange={e=>search(e.target.value)}/></label>}
  {error&&<p role="alert">{error}</p>}
  {ready&&<div className="link-results">{!results.length&&<p>No matching contacts.</p>}{results.map(c=><button disabled={busy} key={c.id} onClick={()=>change(c.id,true)}>{full(c)}<small>{[companies.find(x=>x.id===c.company_id)?.name,c.email].filter(Boolean).join(' · ')}</small></button>)}</div>}
 </section>;
}
export function splitPeople(row){
 const text=full(row).replace(/[\u200b\ufeff]/g,'').replace(/,\s*and\s+/gi,' and ');
 const shortAllowed=/\s+(?:and|&|\+)\s+/i.test(text);
 const names=text.split(/\s*(?:[+&;\/]|\band\b|,)\s*/i);
 if(names.length<2||names.length>4||new Set(names.map(fold)).size!==names.length)return null;
 if(names.some(n=>(!shortAllowed&&!/\s/.test(n))||!/^\p{L}[\p{L}’'-]+(?:\s+\p{L}[\p{L}’'-]+){0,3}$/u.test(n)||/\b(founder|manager|director|ceo|president|sales|chief|partner|chairman|head|consultant|vp|marketing|owner|operations|business|development|finance|inc|llc|ltd|company|group|co|advisory|associates|partners|foods|design|strategy)\b/i.test(n)))return null;
 return names.map(n=>{const words=n.split(/\s+/);return {last_name:words.length>1?words.pop():'',first_name:words.join(' ')}});
}
export function SplitCards({row,db,org,people,reload}){
 const [cards,update]=useState(people);
 const [keeper,set]=useState(0),[error,warn]=useState(''),[busy,wait]=useState(false);
 async function save(){
  wait(true);
  try{
   const ordered=[cards[keeper],...cards.filter((_,i)=>i!==keeper)];
   const {error}=await db.rpc('split_contact_cards',{p_org:org,p_id:row.id,p_original:full(row),p_people:ordered,p_notes:row.notes??null,p_remaining:remainingNotes(row)});
   if(error)throw error;
   await reload();
  }catch(e){warn(e.code==='PGRST202'?setup:e.message==='Check each name'?'Run the optional surnames SQL or enter the missing last names.':e.message)}finally{wait(false)}
 }
 return <section><h4>Separate and link {people.length} contacts</h4>
  <p>{people.map(full).join(' · ')}</p>
  {people.map((person,i)=>!person.last_name&&<label key={i}>Last name for {person.first_name} (optional)<input value={cards[i].last_name} onChange={e=>update(cards.map((c,j)=>j===i?{...c,last_name:e.target.value}:c))}/></label>)}
  <label>Keep the original email and history on<select value={keeper} onChange={e=>set(Number(e.target.value))}>{cards.map((p,i)=><option key={i} value={i}>{full(p)}</option>)}</select></label>
  <p>Other people get separate cards at the same company. Matching cards are reused. No emails will be sent.</p>
  <button disabled={busy} onClick={save}>Split and link contacts</button>
  {error&&<p role="alert">{error}</p>}
 </section>;
}

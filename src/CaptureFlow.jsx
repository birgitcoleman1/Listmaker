import {knownAddresses} from './mail-draft.js';
import {ReportButton} from './BugReports.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {parseCard} from './lib.js';
import {prepareCardImage,readCard} from './card-reader.js';
import {saveCapturedContact,saveInboxContact} from './capture-service.js';

const initial={company:'',first_name:'',last_name:'',email:'',phone:'',job_title:'',category:'B',event_id:'',notes:''};
const names={A:'Hot lead',B:'Warm lead',C:'Long-term'};

export function CameraIcon(){return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M8 6l1.5-2h5L16 6h3a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z"/><circle cx="12" cy="12.5" r="3.5"/></svg>}
export default function CaptureFlow({db,org,events,companies=[],server,onSaved,onClose,onWorkflows,onEventCreated,onOpenContact,mode='scan',draft=null,contacts=[]}){
 const[step,setStep]=useState(mode==='manual'?2:1),[values,V]=useState(()=>({...initial,...draft?.values})),[file,F]=useState(null),[preview,PV]=useState(''),[rotation,ROT]=useState(0),[trim,TR]=useState(0),[busy,B]=useState(false),[progress,PR]=useState(0),[status,STATUS]=useState(''),[error,E]=useState(''),[warning,W]=useState(''),[confidence,CONF]=useState(null),[saved,S]=useState(null);
 const [signatureLinks,setLinks]=useState(()=>({LinkedIn:draft?.links?.linkedin||'',WhatsApp:draft?.links?.whatsapp||'',Website:draft?.links?.website||''}))
 const worker=useRef(null),alive=useRef(true),operation=useRef(0),pass=useRef(1),dialog=useRef(null),camera=useRef(null),gallery=useRef(null);
 const workerVersion=useRef(0),reading=useRef(false);
 const[eventOpen,EO]=useState(false),[eventName,EN]=useState(''),[eventLocation,EL]=useState(''),[eventDate,ED]=useState('');
 useEffect(()=>{const previous=document.activeElement;const overflow=document.body.style.overflow;document.body.style.overflow='hidden';dialog.current?.focus();return()=>{alive.current=false;operation.current++;worker.current?.terminate();document.body.style.overflow=overflow;previous?.focus?.()}},[]);
 useEffect(()=>{if(!file){PV('');return}const url=URL.createObjectURL(file);PV(url);return()=>URL.revokeObjectURL(url)},[file]);
 const change=(key,value)=>V(old=>({...old,[key]:value}));
 const exit=()=>{if(busy)return;onClose()};
 async function recognize(image,nextRotation=rotation,nextTrim=trim){
  const token=++operation.current;reading.current=true;pass.current=1;B(true);E('');STATUS('Preparing your photo');PR(0);
  try{
   const original=await prepareCardImage(image,{rotation:nextRotation,trim:nextTrim});
   const enhanced=await prepareCardImage(image,{rotation:nextRotation,trim:nextTrim,enhance:true});
   if(!alive.current||token!==operation.current)return;
   PV(original.toDataURL('image/jpeg',.85));
   if(!worker.current){const version=++workerVersion.current;const {createWorker}=await import('tesseract.js');const created=await createWorker('eng',1,{logger:message=>{if(alive.current&&reading.current&&version===workerVersion.current){if(message.status==='recognizing text')PR(Math.round(((pass.current-1)+message.progress)/2*100));else STATUS('Loading the card reader')}}});if(!alive.current||token!==operation.current){await created.terminate();return}worker.current=created;}
   const result=await readCard(worker.current,original,enhanced,value=>{pass.current=value;STATUS(value===1?'Finding text on your card':'Checking a second reading')});
   if(!alive.current||token!==operation.current)return;
   const parsed=parseCard(result.text||'');V(old=>({...old,company:'',...parsed}));CONF(result.confidence||0);setStep(2);
   if(!result.text?.trim())W('No text was found. Try rotating or retaking the photo, or enter the details below.');
   else W('Check every field against the card before saving.');
  }catch(err){if(alive.current&&token===operation.current){E('The card could not be read. Try another photo or enter the details manually.');setStep(2);worker.current?.terminate();worker.current=null;}}
  finally{if(alive.current&&token===operation.current){reading.current=false;B(false);STATUS('')}}
 }
 function cancelReading(){operation.current++;workerVersion.current++;reading.current=false;worker.current?.terminate();worker.current=null;B(false);STATUS('');W('Reading cancelled. You can enter the details manually or try another photo.');setStep(2)}
 async function choose(image){if(!image)return;if(!['image/jpeg','image/png','image/webp'].includes(image.type)||image.size>10485760){E('Choose a JPEG, PNG or WebP under 10 MB. For HEIC, export the photo as JPEG first.');return}F(image);ROT(0);TR(0);W('');await recognize(image,0,0)}
 async function save(e){e.preventDefault();if(busy||saved||eventOpen)return;B(true);E('');try{
 if(draft&&draft.org!==org)throw Error('Reopen this message in its original workspace.')
 if(draft&&(!values.email.trim()||knownAddresses(contacts).has(values.email.trim().toLowerCase())))throw Error('Enter an email address that is not already on a contact.')
 const notes=[values.notes,...Object.entries(signatureLinks).filter(([,v])=>v.trim()).map(([k,v])=>k+' · '+v.trim())].filter(Boolean).join('\n')
 const result=draft?await saveInboxContact(db,org,{...values,notes}):await saveCapturedContact(db,org,{...values,notes},file);S({...result.values,id:result.id});W(result.warning);setStep(3);
 try{
 const {error}=await db.rpc('save_tree_card',{p_org:org,p_card:{contact_id:result.id,pipeline:'Leads',lane:{A:'hot',B:'warm',C:'long_term'}[values.category],clock:'pause'}});
 if(error)throw error;
 }catch{W([result.warning,'Contact saved. Check the stage on the contact card after Tree setup.'].filter(Boolean).join(' '))}
 if(draft?.forwarded&&draft.values.email===values.email.trim().toLowerCase()){
  try{const {error}=await db.rpc('link_forwarded_message',{p_org:org,p_message:draft.messageId,p_contact:result.id});if(error)throw error}
  catch{W('Contact saved. The forwarded email could not be linked. Check the mailbox migration.')}
 }
 try{await onSaved()}catch{W('Contact saved. Refresh the contact list if it does not appear yet.')}}catch(err){E(err.message||'Contact could not be saved.');dialog.current?.querySelector('.capture-content')?.scrollTo?.(0,0)}finally{if(alive.current)B(false)}}
 async function createEvent(){if(!eventName.trim()||busy)return;B(true);E('');try{const {data,error}=await db.from('events').insert({organization_id:org,name:eventName.trim(),location:eventLocation.trim()||null,starts_at:eventDate||null}).select('*').single();if(error)throw error;onEventCreated(data);change('event_id',data.id);EO(false);EN('');EL('');ED('');}catch(err){E('Event could not be created: '+err.message)}finally{B(false)}}
 function reset(){S(null);V(initial);F(null);ROT(0);TR(0);CONF(null);E('');W('');EO(false);setStep(1)}
 function keydown(e){if(e.key==='Escape')exit();if(e.key==='Tab'){const nodes=[...dialog.current.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(n=>n.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}}
 return <div className="capture-backdrop"><section className="capture-flow" role="dialog" aria-modal="true" aria-labelledby="capture-title" tabIndex="-1" ref={dialog} onKeyDown={keydown}>
 <header className="capture-header"><div><div className="eyebrow">MAKE A CONNECTION</div><h2 id="capture-title">{step===1?'Scan a business card':step===2?'Review your contact':'Ready to follow up'}</h2></div><ReportButton/><button className="capture-close secondary" aria-label="Close card capture" disabled={busy} onClick={exit}>✕</button></header>
 <ol className="capture-steps">{[draft?'Email':'Scan','Review','Saved'].map((name,index)=><li key={name} aria-current={step===index+1?'step':undefined} className={step>=index+1?'reached':''}><span>{step>index+1?'✓':index+1}</span>{name}</li>)}</ol>
 <div className="capture-content">{error&&<div className="error" role="alert">{error}</div>}{warning&&<p className="capture-warning" role="status">{warning}</p>}
 {busy&&status?<div className="reading-state" role="status"><CameraIcon/><h3>{status}</h3><progress max="100" value={progress}/><p>{progress?`${progress}% · `:''}Keep this screen open. Your photo is read on your device.</p><button className="secondary" onClick={cancelReading}>Cancel reading</button></div>:step===1?<>
 <div className="camera-guide"><div className="card-outline"><CameraIcon/><span>Place the whole card inside the photo</span></div></div><h3 className="capture-intro">One card. Your next connection.</h3><p className="capture-description">Use bright, even light. Keep the card flat and fill the photo with it.</p>
 <input ref={camera} tabIndex="-1" className="file-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" aria-label="Take a photo of a business card" onChange={e=>{choose(e.target.files[0]);e.target.value=''}}/>
 <input ref={gallery} tabIndex="-1" className="file-input" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a business card photo" onChange={e=>{choose(e.target.files[0]);e.target.value=''}}/>
 <button className="capture-primary" onClick={()=>camera.current.click()}><CameraIcon/>Take a photo</button><button className="capture-secondary secondary" onClick={()=>gallery.current.click()}>Choose from photos</button><button className="text-button" onClick={()=>{setStep(2);E('')}}>Enter details manually</button><p className="privacy-note">Nothing is saved or sent until you review it.</p>
 </>:step===2?<form id="capture-review" onSubmit={save}>
 {preview&&<section className="photo-review"><img src={preview} alt="Your business card for comparison"/><div className="photo-tools"><button className="secondary" type="button" disabled={busy} onClick={()=>{const value=(rotation+90)%360;ROT(value);recognize(file,value,trim)}}>↻ Rotate & reread</button><button className="secondary" type="button" disabled={busy} onClick={()=>{setStep(1);E('')}}>Retake photo</button></div><label className="trim-control">Trim surrounding background<input type="range" min="0" max="20" step="2" value={trim} onChange={e=>TR(Number(e.target.value))}/></label><button type="button" className="text-button" disabled={busy} onClick={()=>recognize(file)}>Read again with this trim</button>{confidence!==null&&confidence<65&&<p className="capture-warning">This photo was difficult to read. Retake it if the fields below look wrong.</p>}</section>}
 {draft&&<section><strong>{draft.forwarded?'Original sender':'Email sender'} · {draft.values.email||'Address missing'}</strong><p>Check the suggested fields before saving them to this workspace. The email body stays private. {draft.cached&&'Using cached text only. Hidden links may be missing.'}</p>{draft.signature&&<details><summary>Check message excerpt</summary><p style={{whiteSpace:'pre-wrap'}}>{draft.signature}</p></details>}</section>}
 <div className="capture-fields">{[['first_name','First name','text','given-name'],['last_name','Last name','text','family-name'],['email','Email','email','email'],['phone','Phone','tel','tel'],['company','Company','text','organization'],['job_title','Job title','text','organization-title']].map(([key,label,type,autoComplete])=><label key={key}>{label}{key==='first_name'&&' *'}<input name={key} type={type} autoComplete={autoComplete} list={key==='company'?'capture-companies':undefined} value={values[key]} required={key==='first_name'} onChange={e=>change(key,e.target.value)}/></label>)}<datalist id="capture-companies">{companies.map(c=><option key={c.id} value={c.name}/>)}</datalist></div>
 {draft&&<><div className="capture-fields">{Object.entries(signatureLinks).map(([field,v])=><label key={field}>{field}<input value={v} onChange={e=>setLinks({...signatureLinks,[field]:e.target.value})}/></label>)}</div><small>These details will be saved in contact notes. Clear anything you don’t want to share.</small></>}
 <fieldset className="category-picker"><legend>Lead stage · starts paused</legend><div>{['A','B','C'].map(code=><label key={code} className={values.category===code?'selected':''}><input type="radio" name="category" value={code} checked={values.category===code} onChange={()=>change('category',code)}/><span>{names[code]}</span></label>)}</div></fieldset>
 <label className="event-picker">Where did you meet?<select value={values.event_id} onChange={e=>change('event_id',e.target.value)}><option value="">No event selected</option>{events.map(event=><option key={event.id} value={event.id}>{event.name}</option>)}</select></label>
 {!eventOpen?<button type="button" className="text-button new-event" onClick={()=>EO(true)}>＋ Create new event</button>:<fieldset className="inline-event"><legend>New event</legend><label>Event name<input value={eventName} onChange={e=>EN(e.target.value)}/></label><label>Location<input value={eventLocation} onChange={e=>EL(e.target.value)}/></label><label>Date (optional)<input type="date" value={eventDate} onChange={e=>ED(e.target.value)}/></label><div><button type="button" disabled={busy||!eventName.trim()} onClick={createEvent}>Create & select event</button><button type="button" className="secondary" disabled={busy} onClick={()=>EO(false)}>Cancel</button></div></fieldset>}
 <details className="capture-notes"><summary>Notes & card text</summary><label>Contact notes<textarea value={values.notes} onChange={e=>change('notes',e.target.value)}/></label></details>
 </form>:<><div className="saved-mark">✓</div><h3 className="saved-title">{saved?.first_name} is saved</h3><p className="capture-description">{names[saved?.category]}</p><p>Review and approve this contact under Contacts before starting a workflow.</p></>}
 </div>
 {!(busy&&status)&&step===2&&<div className="capture-actions"><button className="capture-primary" type="submit" form="capture-review" disabled={busy||eventOpen}>{busy?'Saving…':draft?'Save contact':'Save contact & continue'}<span>→</span></button><small>{eventOpen?'Create or cancel the new event to continue':'Save for review. No email will be sent.'}</small></div>}
 {step===3&&<div className="capture-actions">{draft&&onOpenContact&&<button type="button" disabled={busy} onClick={()=>onOpenContact(saved.id)}>Open contact</button>}{!draft&&<button className="capture-secondary secondary" disabled={busy} onClick={reset}><CameraIcon/>Scan next card</button>}<button className="text-button" disabled={busy} onClick={exit}>Done</button></div>}
 </section></div>
}

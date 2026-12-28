import {EmailBody} from './RichEmail.jsx';
import React,{useState} from 'react';
export const statusLabel=status=>({sent:'Sent — accepted by provider',delivered:'Delivered — provider confirmed',received:'Received',queued:'Queued / awaiting confirmation',draft:'Preparing',failed:'Failed / check error details',bounced:'Bounced'}[status]||status);
export function EmailMessage({message,onWorkflow}){return <article className="email-message"><header><strong>{message.direction==='inbound'?'Incoming':'Outgoing'} · {message.subject||'(No subject)'}</strong><time dateTime={message.message_at||message.created_at}>{new Date(message.message_at||message.created_at).toLocaleString()}</time></header><p>{message.sender_email||'Sender pending'} → {message.recipient_email||'No recipient'} · <span>{statusLabel(message.status)}</span></p>{message.workflow_id&&<p>Workflow email {onWorkflow&&<button className="text-button" onClick={()=>onWorkflow(message.workflow_id)}>View workflow</button>}</p>}{message.error_details&&<p className="error">{message.error_details}</p>}<details><summary>Read message</summary>{message.workflow_id&&message.rich_body?<EmailBody record={message}/>:<pre className="email-content">{message.body||'No message content available.'}</pre>}</details></article>}
export default function EmailList({messages,onWorkflow}){return <div className="email-list">{messages.map(m=><EmailMessage key={m.id} message={m} onWorkflow={onWorkflow}/>)}{!messages.length&&<p>No emails to show.</p>}</div>}
export function ContactTimeline({messages,activities,onWorkflow}){const entries=[...messages.map(m=>({id:'email'+m.id,date:m.message_at||m.created_at,message:m})),...activities.filter(a=>a.kind!=='workflow_email').map(a=>({id:'note'+a.id,date:a.created_at,activity:a}))].sort((a,b)=>new Date(b.date)-new Date(a.date));return <div>{entries.map(e=>e.message?<EmailMessage key={e.id} message={e.message} onWorkflow={onWorkflow}/>:<article className="email-message" key={e.id}><time>{new Date(e.date).toLocaleString()}</time><p>{e.activity.description||e.activity.kind}</p></article>)}{!entries.length&&<p>No activity yet.</p>}</div>}
export function WorkflowOutbox({db,org,workflow}){const [open,O]=useState(false),[messages,M]=useState([]),[error,E]=useState(''),[busy,B]=useState(false),[jobs,J]=useState([]);async function refresh(){B(true);E('');try{const {data,error}=await db.from('email_messages').select('*').eq('organization_id',org).eq('workflow_id',workflow.id).order('created_at',{ascending:false}).limit(200);if(error)throw error;M(data);const failed=await db.from('workflow_jobs').select('*,workflow_enrollments!inner(workflow_id),workflow_steps!inner(kind)').eq('organization_id',org).eq('workflow_enrollments.workflow_id',workflow.id).eq('status','failed').eq('workflow_steps.kind','email').order('created_at',{ascending:false}).limit(200);if(failed.error)throw failed.error;J(failed.data.filter(j=>!data.some(m=>m.workflow_job_id===j.id)))}catch(e){E(e.message)}finally{B(false)}}return <section className="workflow-outbox"><button className="secondary" aria-expanded={open} onClick={()=>{O(!open);if(!open)refresh()}}>{open?'Hide':'Show'} workflow Outbox</button>{open&&<><h4>{workflow.name} · Outbox</h4><button className="secondary" disabled={busy} onClick={refresh}>Refresh Outbox</button>{error&&<p role="alert">{error}</p>}<EmailList messages={messages}/>{jobs.map(j=><p className="error" key={j.id}>Email job failed before a message could be prepared · {new Date(j.created_at).toLocaleString()} · {j.error_details||'See workflow runner logs'}</p>)}<p>Latest 200 messages. “Sent” means provider acceptance; it does not prove delivery.</p></>}</section>}

export function Communication({db,org,contact,onWorkflow}){
 const [items,set]=useState(contact.messages||[]),[busy,wait]=useState(false),[error,fail]=useState('')
 const [more,next]=useState(items.length===200),[direction,filter]=useState('all')
 async function read(offset=0,mode=direction){
  wait(true);fail('')
  try{
   let q=db.from('email_messages').select('*').eq('organization_id',org).eq('contact_id',contact.id)
   if(mode!=='all')q=q.eq('direction',mode)
   const {data,error}=await q.order('message_at',{ascending:false}).order('id').range(offset,offset+199)
   if(error)throw error
   filter(mode);set(old=>offset?[...new Map([...old,...data].map(m=>[m.id,m])).values()]:data)
   next(data.length===200)
  }catch(e){fail(e.message)}finally{wait(false)}
 }
 return <section aria-label="Communication"><div className="tree-bar">
 <select disabled={busy} aria-label="Email direction" value={direction} onChange={e=>read(0,e.target.value)}>
 <option value="all">All emails</option><option value="outbound">Outgoing</option><option value="inbound">Incoming</option></select>
 <button type="button" className="secondary" disabled={busy} onClick={()=>read()}>Refresh emails</button></div>
 {error&&<p role="alert">{error}</p>}
 <EmailList messages={items} onWorkflow={onWorkflow}/>
 {more&&<button type="button" disabled={busy} onClick={()=>read(items.length)}>Older emails</button>}
 </section>
}

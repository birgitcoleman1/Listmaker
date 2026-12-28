import {PartnerOptionList} from './Expertise.jsx';
import SharedTasks from './SharedTasks.jsx';
import Tree,{Assignments} from './Tree.jsx';
import BugSettings,{InboxTabs,BugProvider,ReportButton} from './BugReports.jsx';
import WorkspaceNav from './WorkspaceNav.jsx';
import TransferHistory from './TransferHistory.jsx';
import Operations from './Operations.jsx';
import RelationshipBoard from './RelationshipBoard.jsx';
import FeatureRequests,{useWorkspaceAdmin} from "./FeatureRequests.jsx";
import Invitations from './Invitations.jsx';
import {LeadReview,LeadBadge,isClean} from './LeadReview.jsx';
import {ContactLinks} from './ContactLinks.jsx';
import Cleanup,{RecordNotes,CompanyFields} from './Cleanup.jsx';
import {useTooltips} from './Tooltips.jsx';
import {SignatureProvider,SignatureSettings} from './Signature.jsx';
import RichEmail,{WorkflowEmail,TemplatePreview,templateFields} from './RichEmail.jsx';
import {deletedContacts,isDeleted} from './contact-history.js';
import ContactEditor from './ContactEditor.jsx';
import React,{useState,useEffect} from 'react';
import {supabase as db} from './supabase.js';
import{fields}from'./lib';
import WorkspaceImport from './WorkspaceImport.jsx';
import MailWorkspace from './MailWorkspace.jsx';
import EmailList,{WorkflowOutbox,ContactTimeline} from './EmailList.jsx';
import {startContactWorkflow} from './WorkflowAction.js';
import ContactDialog from './ContactDialog.jsx';
import CaptureFlow,{CameraIcon} from './CaptureFlow.jsx';
import LostAndFound from './LostAndFound.jsx';
import ListCleaner from './ListCleaner.jsx';
import './style.css';
const tileRoles={Leads:'Lead',Prospects:'Prospect',Deals:'Deal',Clients:'Client',Partnerships:'Partnership',Investors:'Investor'};
function PartnershipRow({names}){
 return <span className="contact-tile-row tile-partnership" title={['Partnership',...names].join(' · ')}>
   <svg viewBox="0 0 34 22" width="31" height="20" fill="none" strokeWidth="2.1" aria-hidden="true">
     <circle cx="11" cy="11" r="9" stroke="#246450"/>
     <circle cx="23" cy="11" r="9" stroke="#ad7626"/>
     <path d="M14 2.515 A9 9 0 0 1 19.485 8" stroke="white" strokeWidth="4.8"/>
     <path d="M14 2.515 A9 9 0 0 1 19.485 8" stroke="#246450"/>
   </svg>
   <b>{names.length?names.map(n=><span key={n}>{n}</span>):'Partnership'}</b>
 </span>
}
function ContactTile({person,company,attributes=[],busy,onOpen}){
 const {first_name:first,last_name:last,email,job_title:job}=person;
 const name=[first,last].filter(Boolean).join(' ')||email||'Unnamed contact';
 const identified=attributes.filter(a=>a.pipeline==='Partnerships'&&a.lane==='identified');
 const partnershipNames=[...new Set(identified.map(a=>a.brand?.trim()||company?.trim()).filter(Boolean))];
 const subtitle=company&&partnershipNames.includes(company.trim())?job:company||job||((first||last)&&email);
 const groups=Object.keys(tileRoles).map(pipeline=>({
   role:tileRoles[pipeline], stages:attributes.filter(a=>a.pipeline===pipeline&&!identified.includes(a)).map(a=>a.stage)
 })).filter(group=>group.stages.length);
 return <button type="button" className="contact-tile" onClick={onOpen} disabled={busy} aria-label={'Open '+name}>
   <span className="contact-tile-name">{first}{first&&last?' ':''}<strong>{last||(!first?name:'')}</strong></span>
   {subtitle&&<span className="contact-tile-subtitle">{subtitle}</span>}
   <span className="contact-tile-attributes">
     {identified.length>0&&<PartnershipRow names={partnershipNames}/>}
     {groups.map(({role,stages})=><span className="contact-tile-row" key={role}><span>{role}</span><b>{stages.join(' · ')}</b></span>)}
     <span className="contact-tile-row"><span>Review</span><LeadBadge contact={person}/></span>
   </span>
 </button>
}
const tableFor=s=>s.toLowerCase().replaceAll(' ','_');
export default function App({client=db,request=fetch,pageFromRoute,onNavigate,contactIdFromRoute}={}){
 const db=client;
 const tooltipSetting=useTooltips();
 const [stage,stageFilter]=useState('all');
 const [trash,setTrash]=useState(false);
 const[captureMode,CAP]=useState(null),[mobileMenu,MM]=useState(false),[workflowFocus,WFO]=useState('');
 const[session,S]=useState(null),[org,O]=useState(''),[orgs,OS]=useState([]),[page,P]=useState(pageFromRoute||'Overview'),[rows,R]=useState([]),[contacts,C]=useState([]),[companies,CO]=useState([]),[events,EV]=useState([]),[templates,T]=useState([]),[steps,ST]=useState([]),[error,E]=useState(''),[busy,B]=useState(false),[notice,N]=useState(''),[form,F]=useState(null),[search,Q]=useState(''),[filter,FL]=useState(''),[detail,D]=useState(null),[summary,SU]=useState({});
 const [classifications,setClassifications]=useState({}),[classRevision,refreshClasses]=useState(0);
 useEffect(()=>{
   let current=true;
   setClassifications({});
   if(org&&page==='Contacts') (async()=>{
     const byContact={};
     for(let offset=0;;offset+=500){
       const {data,error}=await db.from('tree_schedule').select('id,contact_id,pipeline,lane,label').eq('organization_id',org).order('id').range(offset,offset+499);
       if(error||!current)return;
       for(const c of data)if(!c.pipeline.startsWith('Campaign · ')){
         const label=c.pipeline==='Leads'?c.label:c.pipeline+' · '+c.label;
         (byContact[c.contact_id]??=[]).push({label,pipeline:c.pipeline,lane:c.lane,stage:c.label});
       }
       if(data.length<500)break;
     }
     const identified=new Map();
     for(const [id,items] of Object.entries(byContact)){
       const item=items.find(x=>x.pipeline==='Partnerships'&&x.lane==='identified');
       if(item)identified.set(id,item);
     }
     if(identified.size){
       for(let offset=0;current;offset+=500){
         const {data,error}=await db.from('relationships').select('contact_id,brand').eq('organization_id',org).eq('kind','partnership').order('id').range(offset,offset+499);
         if(error||!current)break;
         for(const r of data){const item=identified.get(r.contact_id);if(item)item.brand=r.brand}
         if(data.length<500)break;
       }
     }
     if(current)setClassifications(byContact);
   })().catch(e=>{if(current)E(e.message)});
   return()=>{current=false};
 },[org,page,db,classRevision,contacts]);
 const [treeOrg,activateTree]=useState(null);
 const canManage=useWorkspaceAdmin(db,org,session?.user.id);
 function go(section){if(section!=='Workflows')WFO('');P(section);onNavigate?.(section);MM(false);window.scrollTo({top:0});}
 function openCapture(mode='scan'){E('');N('');D(null);MM(false);CAP(mode);}
 async function run(fn){E('');B(true);try{await fn()}catch(e){E(e.message)}finally{B(false)}}
 async function checked(q){const{data,error}=await q;if(error)throw error;return data}
 useEffect(()=>{if(!db)return;db.auth.getSession().then(({data})=>S(data.session));const{data}=db.auth.onAuthStateChange((_,s)=>S(s));return()=>data.subscription.unsubscribe()},[]);
 useEffect(()=>{if(!session){OS([]);O('');return}run(async()=>{const data=await checked(db.from('organizations').select('*'));OS(data);O(data[0]?.id||'')})},[session?.user.id]);
 async function load(){if(!org||page==='Team'||page==='Settings'||page==='Feature Requests')return;const all=async(t)=>{
 if(t==='contacts'||t==='tasks'){
 const records=[];
 for(;;){
 const part=await checked(db.from(t).select('*').eq('organization_id',org).order('created_at',{ascending:false}).order('id').range(records.length,records.length+499));
 if(!part.length)return records;
 records.push(...part);
 if(part.length<500)return records;
 }
 }
 return checked(db.from(t).select('*').eq('organization_id',org).order(t==='import_records'?'imported_at':'created_at',{ascending:false}))};const[people,co,ev,te,deleted]=await Promise.all([all('contacts'),all('companies'),all('events'),all('email_templates'),deletedContacts(db,org)]);const c=people.filter(r=>!deleted.has(r.id)&&!r.quarantined_at);C(c);CO(co);EV(ev);T(te);const table=page==='Timeline'?'activities':tableFor(page);if(['Tasks','Lost & Found','ListCleaner','Leads','Prospects','Campaigns','Clients','Partnerships','Partners','Investors'].includes(page)){R([])}else if(page==='Overview'){const tasks=await all('tasks'),deals=await all('deals');SU({contacts:c.length,tasks:tasks.filter(t=>t.status!=='done'),deals:deals.filter(d=>!['won','lost'].includes(d.stage))});R([])}else if(!['Inbox','Email settings'].includes(page)) R(table==='contacts'?people.filter(r=>deleted.has(r.id)===trash&&!r.quarantined_at):await all(table));else R([]);if(page==='Workflows')ST(await checked(db.from('workflow_steps').select('*').eq('organization_id',org).order('step_order')))}
 useEffect(()=>{R([]);D(null);F(null);Q(page==='Workflows'?workflowFocus:'');FL('');run(load)},[org,page,trash]);
 useEffect(()=>{if(page!=="Contacts")setTrash(false)},[page]);
 async function server(name,body){return checkedFetch('/.netlify/functions/'+name,{...body,organization_id:org})}
 async function checkedFetch(path,body){const{data}=await db.auth.getSession();const res=await request(path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)});const result=await res.json();if(!res.ok)throw Error(result.error||'Request failed');return result}
 async function save(e){e.preventDefault();await run(async()=>{const data=page==='Email templates'?templateFields(e.target):Object.fromEntries(new FormData(e.target));const table=tableFor(page);if(page==='Contacts'){
 const image=form.image;const id=await checked(db.rpc('capture_contact',{p_organization_id:org,...Object.fromEntries(Object.entries(data).map(([k,v])=>['p_'+k,v||null]))}));
 if(image){const ext=image.type.split('/')[1];const{error}=await db.storage.from('business-cards').upload(`${org}/${id}/${crypto.randomUUID()}.${ext}`,image);if(error)N('Contact saved; card upload failed: '+error.message)}
 }else{Object.keys(data).forEach(k=>{if(data[k]==='')data[k]=null});if(table==='workflows')data.enabled=data.enabled==='true';if(table==='deals')data.value=Number(data.value||0);if(table==='categories')data.reminder_days=Number(data.reminder_days||0);await checked(form.id?db.from(table).update(data).eq('id',form.id).eq('organization_id',org):db.from(table).insert({...data,organization_id:org}))}F(null);await load();N('Saved successfully')})}
 async function showContact(c,updateRoute=true){if(updateRoute)onNavigate?.('Contacts',c.id);await run(async()=>{const [deleted,activity,links,enrollments,messages]=await Promise.all([isDeleted(db,org,c.id),
 checked(db.from('activities').select('*').eq('organization_id',org).eq('contact_id',c.id).order('created_at',{ascending:false})),
 checked(db.from('contact_events').select('*').eq('organization_id',org).eq('contact_id',c.id)),
 checked(db.from('workflow_enrollments').select('id,status,created_at').eq('organization_id',org).eq('contact_id',c.id).eq('status','active')),
 checked(db.from('email_messages').select('*').eq('organization_id',org).eq('contact_id',c.id).order('message_at',{ascending:false}).limit(200))
 ]);D({...c,deleted,activity,links,messages,enrolled:enrollments.length>0})})}
 function closeContact(){D(null);onNavigate?.('Contacts')}
 useEffect(()=>{if(pageFromRoute)P(pageFromRoute)},[pageFromRoute]);
 useEffect(()=>{if(!contactIdFromRoute){if(onNavigate)D(null);return}if(!org)return;let valid=true;(async()=>{const result=await db.from('contacts').select('*').eq('organization_id',org).eq('id',contactIdFromRoute).maybeSingle();if(!valid)return;if(result.error)E(result.error.message);else if(result.data)showContact(result.data,false);else E('This contact is not available in this workspace.')})();return()=>{valid=false}},[contactIdFromRoute,org]);
 async function changeEnrollment(stop=false){await run(async()=>{if(stop)await server('enroll',{contact_id:detail.id,stop:true});else await startContactWorkflow(server,detail.id);const enrollments=await checked(db.from('workflow_enrollments').select('id').eq('organization_id',org).eq('contact_id',detail.id).eq('status','active'));D(current=>current?.id===detail.id?{...current,enrolled:enrollments.length>0}:current);N(stop?'Workflow stopped.':'Enrolled in the enabled category workflow.')})}

 if(!db)return <main className="welcome"><h1>Listmaker<span>✳</span></h1><h2>Ready for your workspace</h2><p>Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then rebuild to connect your existing database.</p></main>;
 if(!session)return <main className="welcome"><div className="eyebrow">YOUR NEXT CONVERSATION STARTS HERE</div><h1>Listmaker<span>✳</span></h1><p>A little follow-through.<br/>A world of opportunity.</p><form onSubmit={e=>{e.preventDefault();const f=new FormData(e.target);run(async()=>{const action=e.nativeEvent.submitter.value;const result=action==='signup'?await db.auth.signUp({email:f.get('email'),password:f.get('password'),options:{emailRedirectTo:window.location.origin+'/lm/auth/callback'}}):await db.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});if(result.error)throw result.error;if(action==='signup')N('Check your email to confirm your account.')})}}><label>Email<input name="email" type="email" autoComplete="email" required/></label><label>Password<input name="password" type="password" autoComplete="current-password" minLength="8" required/></label><button disabled={busy} value="signin">Sign in</button><button className="secondary" disabled={busy} value="signup">Create account</button></form><p role="alert">{error||notice}</p><a href="/lm/auth/reset">Forgot password?</a><p><a href="/">← Birgit Coleman website</a></p></main>;
 return <BugProvider key={session.user.id+org} {...{db,org,page,canManage}} user={session.user.id}><SignatureProvider db={db} org={org}><div className="shell"><aside className="sidebar" aria-hidden={captureMode?true:undefined}><h1>Listmaker <span>✳</span></h1><label className="workspace">WORKSPACE<select value={org} onChange={e=>O(e.target.value)}><option value="">Choose workspace</option>{orgs.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><WorkspaceNav {...{page,go,canManage}}/><div className="sidebar-footer">{tooltipSetting}<a href="/admin/login">Switch workspace</a></div><button className="secondary" onClick={()=>run(()=>db.auth.signOut())}>Sign out</button></aside><main aria-hidden={captureMode?true:undefined}><header><div><div className="eyebrow">MAKE EVERY CONNECTION COUNT</div><h2>{page}</h2>{page==='Overview'&&org&&<div className="overview-totals">{canManage&&<><button onClick={()=>go('Feature Requests')}>Feature requests</button> · </>}<button onClick={()=>go('Contacts')}>{contacts.length} {contacts.length===1?'contact':'contacts'}</button> · <button onClick={()=>go('Companies')}>{companies.length} {companies.length===1?'company':'companies'}</button></div>}</div><span className="avatar">{session.user.email?.[0].toUpperCase()}</span></header>{error&&<div role="alert" className="error">{error}</div>}{notice&&<div role="status" className="notice" onClick={()=>N('')}>{notice}</div>}{busy&&<p role="status">Working…</p>}<Invitations key={session.user.id} db={db} onJoin={async id=>{OS(await checked(db.from('organizations').select('*')));O(id);go('Overview')}}/>{!org?<section className="panel"><h3>Your relationships, in one place.</h3><p>Create a workspace to start collecting contacts.</p><form onSubmit={e=>{e.preventDefault();const name=new FormData(e.target).get('name');run(async()=>{const id=await checked(db.rpc('create_organization',{p_name:name}));OS(await checked(db.from('organizations').select('*')));O(id)})}}><label>Workspace name<input name="name" minLength="2" maxLength="120" required/></label><button disabled={busy}>Create workspace</button></form></section>:<>
 {page==='Email settings'&&<SignatureSettings key={org}/>}
 {org&&page==='Overview'&&<Assignments key={org} {...{org,db,contacts,onNavigate}} user={session.user.id}/>}
 {org&&['Partners','Overview','Workflows'].includes(page)&&<Operations key={org+page} {...{db,org,page,contacts,companies,events,go}}/>}
 {['Deals','Workflows'].includes(page)&&<Tree installed={activateTree} key={org+page} {...{org,db,page,contacts,companies,canManage,onNavigate}} user={session.user.id} />}
 {page==='Tasks'?<SharedTasks key={org} {...{db,org,contacts,go,onNavigate}}/>:page==='Settings'?<><Tree key={org+page} {...{org,db,page,contacts,companies,canManage,onNavigate}} user={session.user.id}/>{canManage&&['expertise','industry'].map(kind=><PartnerOptionList key={org+kind} kind={kind} db={db} org={org}/>)}<BugSettings/></>:page==='Partners'?null:['Leads','Prospects','Clients','Partnerships','Investors','Campaigns'].includes(page)?<Tree key={org+page} {...{org,db,page,contacts,companies,canManage,onNavigate}} user={session.user.id} legacy={page==='Leads'?<Operations key={org+page} {...{db,org,page,contacts,companies}}><RelationshipBoard {...{db,org,page,contacts}}/></Operations>:['Clients','Partnerships','Investors'].includes(page)?<RelationshipBoard key={org+page} db={db} org={org} page={page} contacts={contacts}/>:null} />:page==='Feature Requests'?(canManage?<FeatureRequests key={session.user.id+org} db={db} org={org}/>:<p role="status">{canManage===null?'Checking access…':'Workspace admins only.'}</p>):page==='Team'?<Invitations key={org} db={db} org={org} name={orgs.find(o=>o.id===org)?.name}/>:page==='Inbox'?<InboxTabs key={org}><MailWorkspace {...{db,org,server}}/></InboxTabs>:page==='Email settings'?<MailWorkspace key={org+page} db={db} org={org} server={server} settings={page==='Email settings'}/>:page==='ListCleaner'?<ListCleaner renderHistory={parkingState=><><TransferHistory onSaved={load} key={org} {...{db,org,contacts,companies,onNavigate,...parkingState}}/><Operations key={org+page} {...{db,org,page,contacts,companies,events,go}}/></>} key={session.user.id+org} owner={session.user.id} workspace={orgs.find(o=>o.id===org)?.name} events={events} companies={companies} db={db} org={org} contacts={contacts} onImported={load}/>:page==='Lost & Found'?<LostAndFound key={org} db={db} org={org} onRefresh={load}/>:page==='Overview'?<><section className="hero"><div className="eyebrow">GOOD RELATIONSHIPS NEED A LITTLE CARE</div><h3>Keep the conversation going.</h3><p>Your people, your opportunities, your next move.</p><button className="home-scan" onClick={()=>openCapture()}><CameraIcon/>Scan a business card</button><button className="hero-manual text-button" onClick={()=>openCapture('manual')}>Add contact manually</button></section><div className="stats"><article><b>{summary.contacts||0}</b><span>Connections</span></article><article><b>{summary.tasks?.length||0}</b><span>Open reminders</span></article><article><b>{summary.deals?.length||0}</b><span>Active opportunities</span></article></div><SharedTasks compact key={org} {...{db,org,contacts,go}}/></>:<><div className="toolbar"><input aria-label="Search records" placeholder={`Search ${page.toLowerCase()}…`} value={search} onChange={e=>Q(e.target.value)}/>{page==='Contacts'&&<select aria-label="Classification filter" value={filter} onChange={e=>FL(e.target.value)}><option value="">All classifications</option>{[...new Set(Object.values(classifications).flat().map(c=>c.label))].sort().map(label=><option key={label}>{label}</option>)}</select>}{!['Timeline','Import records'].includes(page)&&(page!=='Deals'||treeOrg!==org)&&<button disabled={busy} onClick={()=>page==='Contacts'?openCapture('manual'):F({})}>＋ Add {page==='Email templates'?'template':page.toLowerCase().replace(/ies$/,'y').replace(/s$/,'')}</button>}</div>
 {page==='Import records'&&<WorkspaceImport key={org} db={db} org={org} onImported={load}/>}
 {page==='Contacts'&&!trash&&<div className="contact-controls lead-filters">{['all','imported','cleaned'].map(v=><button key={v} aria-pressed={stage===v} className={stage===v?'':'secondary'} onClick={()=>stageFilter(v)}>{v==='all'?'All leads':v==='cleaned'?'Cleaned':'Imported'} ({contacts.filter(c=>v==='all'||isClean(c)===(v==='cleaned')).length})</button>)}</div>}
 {page==='Contacts'&&<div className="contact-controls"><button className="secondary" onClick={()=>go('Import records')}>Import contacts</button><button aria-pressed={!trash} className={trash?'secondary':''} onClick={()=>setTrash(false)}>Active contacts</button><button aria-pressed={trash} className={!trash?'secondary':''} onClick={()=>setTrash(true)}>Deleted contacts</button></div>}
 {page==='Contacts'&&!trash&&<section className="contact-scan-launch"><div><h3>A new connection?</h3><p>New contacts start as Imported. Mark them as Cleaned to unlock workflows.</p></div><button onClick={()=>openCapture()}><CameraIcon/>Scan a card</button></section>}
 {form&&<section className="panel"><h3>{form.id?'Edit':'New'} {page.toLowerCase()}</h3><form key={form.id||form.notes||'new'} onSubmit={save}><div className="form-grid">{(page==='Contacts'?['first_name','last_name','email','phone','job_title','event_id','notes']:page==='Companies'&&companies.some(c=>'address' in c)?[...fields.companies,'address']:fields[tableFor(page)]||[]).filter(k=>treeOrg!==org||page!=='Deals'||!['contact_id','company_id','stage'].includes(k)).map(k=>k==='body'?<RichEmail key={k} record={form}/>:<label key={k}>{k.replaceAll('_',' ')}{['category','category_code','stage','status','enabled','contact_id','company_id','event_id'].includes(k)?<select name={k} defaultValue={String(form[k]??(k==='category'?'B':k==='enabled'?'false':k==='stage'?'new':k==='status'?'open':''))}><option value="">Choose…</option>{(k==='category'||k==='category_code'?['A','B','C']:k==='stage'?['new','qualified','proposal','negotiation','won','lost']:k==='status'?['open','in_progress','done']:k==='enabled'?['false','true']:(k==='contact_id'?contacts:k==='company_id'?companies:events)).map(v=><option key={v.id||v} value={v.id||v}>{v.name||[v.first_name,v.last_name].filter(Boolean).join(' ')||v}</option>)}</select>:['notes','body'].includes(k)?<textarea name={k} defaultValue={form[k]||''}/>:<input name={k} defaultValue={k==='due_at'&&form[k]?new Date(form[k]).toISOString().slice(0,16):form[k]??(k==='currency'?'USD':k==='value'?0:'')} required={['first_name','name','title','subject','body','code'].includes(k)} type={k==='email'?'email':k==='value'||k==='reminder_days'?'number':k.endsWith('_at')?(k==='due_at'?'datetime-local':'date'):'text'} step={k==='value'?'0.01':undefined}/>}</label>)}</div><button disabled={busy}>Save</button> <button type="button" className="secondary" onClick={()=>F(null)}>Cancel</button></form></section>}
 {page==='Contacts'?<section className="contact-tiles" aria-label="Contacts">{rows.filter(r=>(trash||stage==='all'||isClean(r)===(stage==='cleaned'))&&(!filter||classifications[r.id]?.some(c=>c.label===filter))&&JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map(r=><ContactTile key={r.id} person={r} company={companies.find(c=>c.id===r.company_id)?.name} attributes={classifications[r.id]} busy={busy} onOpen={()=>showContact(r)}/>)}{!rows.some(r=>(trash||stage==='all'||isClean(r)===(stage==='cleaned'))&&(!filter||classifications[r.id]?.some(c=>c.label===filter))&&JSON.stringify(r).toLowerCase().includes(search.toLowerCase()))&&<div className="empty"><h3>{rows.length?'No matching contacts.':trash?'No deleted contacts.':'Your contacts will appear here.'}</h3><p>{rows.length?'Try another search or classification.':trash?'Deleted contacts can be restored here.':'Scan a card or add your first contact.'}</p></div>}</section>:<section className="panel records">{rows.filter(r=>(!filter||r.category===filter)&&JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map(r=><article className="record" key={r.id}><div className="record-head"><div>{r.category&&<span className={'badge '+r.category}>{r.category}</span>}<strong>{r.name||r.title||[r.first_name,r.last_name].filter(Boolean).join(' ')||r.kind}</strong></div>{!['Timeline','Import records'].includes(page)&&<button className="secondary" onClick={()=>page==='Contacts'?showContact(r):F(r)}>{page==='Contacts'?'Open':'Edit'}</button>}</div>{page==='Companies'?<><CompanyFields row={r}/><RecordNotes notes={r.notes}/><Cleanup db={db} org={org} companies={companies} row={r} table="companies" reload={load}/></>:<p>{r.email||r.description||r.subject||r.location||r.notes||r.industry||r.source_sheet||''}</p>}{page==='Email templates'&&<TemplatePreview record={r}/>}{r.stage&&<span>{r.stage} · {r.currency} {Number(r.value).toLocaleString()}</span>}{r.source_cells&&<><p>{r.source_sheet} · row {r.source_row} · {r.mapping_status}</p><pre className="source-cells">{JSON.stringify(r.source_cells,null,2)}</pre></>}{r.due_at&&<span>{new Date(r.due_at).toLocaleString()} · {r.status}</span>}{page==='Workflows'&&<><WorkflowOutbox db={db} org={org} workflow={r}/><p>{r.enabled?'Enabled':'Disabled'} · Category {r.category_code||'any'}</p>{steps.filter(s=>s.workflow_id===r.id).map(s=><div key={s.id}><p>{s.step_order}. {s.kind} · after {s.delay_days} days <button className="secondary" onClick={()=>run(async()=>{await checked(db.from('workflow_steps').delete().eq('organization_id',org).eq('id',s.id));await load()})}>Remove</button></p>{s.kind==='email'&&<WorkflowEmail key={s.template_id} template={templates.find(t=>t.id===s.template_id)} busy={busy} onSave={async values=>{
 B(true);
 try{
 await checked(db.from('email_templates').update(values).eq('id',s.template_id).eq('organization_id',org).select('id').single());
 await load();N('Email template saved.');
 }finally{B(false)}
 }}/> }</div>)}<form className="inline" onSubmit={e=>{e.preventDefault();const f=Object.fromEntries(new FormData(e.target));run(async()=>{await checked(db.from('workflow_steps').insert({...f,organization_id:org,workflow_id:r.id,step_order:Number(f.step_order),delay_days:Number(f.delay_days),template_id:f.template_id||null}));await load()})}}><label>Step order<input name="step_order" type="number" min="1" required/></label><label>Action<select name="kind"><option>email</option><option>task</option><option>wait</option></select></label><label>Delay days<input name="delay_days" type="number" min="0" defaultValue="0" required/></label><label>Template<select name="template_id"><option value="">None</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button disabled={busy}>Add step</button></form></>}</article>)}{!rows.length&&<div className="empty"><h3>A fresh start.</h3><p>Your {page.toLowerCase()} will appear here.</p></div>}</section>}</>}
 {detail&&<ContactDialog onClose={closeContact}><section className="panel contact-detail" role="region" aria-label="Contact details"><button className="secondary" onClick={closeContact}>Close contact</button><ReportButton/><h3>{detail.first_name} {detail.last_name}</h3><ContactEditor compact key={detail.id} contact={detail} stop={()=>server('enroll',{contact_id:detail.id,stop:true})} companies={companies} db={db} org={org} busy={busy} onDone={message=>{closeContact();N(message);run(load)}}/>{detail.deleted?<> <h4>Timeline</h4><button className="secondary" disabled={busy} onClick={()=>showContact(detail)}>Refresh timeline</button><ContactTimeline messages={detail.messages||[]} activities={detail.activity} onWorkflow={id=>{D(null);WFO(id);go('Workflows');Q(id)}}/><form onSubmit={e=>{e.preventDefault();const description=new FormData(e.target).get('description');run(async()=>{await checked(db.from('activities').insert({organization_id:org,contact_id:detail.id,kind:'note',description}));await showContact(detail)})}}><label>Add a note<textarea name="description" required/></label><button disabled={busy}>Add to timeline</button></form></>:<Tree installed={activateTree} onClassified={()=>refreshClasses(x=>x+1)} key={org+detail.id} taskRevision={classRevision} contact={detail} {...{org,db,page,companies}} user={session.user.id} history={<> <h4>Timeline</h4><button className="secondary" disabled={busy} onClick={()=>showContact(detail)}>Refresh timeline</button><ContactTimeline messages={detail.messages||[]} activities={detail.activity} onWorkflow={id=>{D(null);WFO(id);go('Workflows');Q(id)}}/><form onSubmit={e=>{e.preventDefault();const description=new FormData(e.target).get('description');run(async()=>{await checked(db.from('activities').insert({organization_id:org,contact_id:detail.id,kind:'note',description}));await showContact(detail)})}}><label>Add a note<textarea name="description" required/></label><button disabled={busy}>Add to timeline</button></form></>}/>}{!detail.deleted&&<details className="card-extra"><summary>Tasks</summary>{!detail.deleted&&<SharedTasks key={'tasks'+org+detail.id} contact={detail} db={db} org={org} go={section=>{D(null);go(section)}} changed={()=>refreshClasses(x=>x+1)}/>}</details>}<details className="card-extra"><summary>More actions &amp; details</summary>{!detail.deleted&&<LeadReview key={'review'+detail.id} contact={detail} db={db} org={org} onSaved={async updated=>{D(old=>old?.id===updated.id?{...old,...updated,enrolled:false}:old);await load()}}/>}{!detail.deleted&&<ContactLinks key={'links'+detail.id} db={db} org={org} row={detail} contacts={contacts} companies={companies} open={card=>{document.querySelector('.contact-dialog')?.scrollTo?.(0,0);showContact(card)}}/>}{!detail.deleted&&<Cleanup key={'cleanup'+detail.id} db={db} org={org} companies={companies} row={detail} table="contacts" reload={async()=>{closeContact();await load();N('Contact updated.')}}/>}<h4>Events</h4>{detail.links.map(l=><p key={l.id}>{events.find(e=>e.id===l.event_id)?.name}</p>)}{!detail.deleted&&<><h4>Follow-up</h4><p role="status">{detail.enrolled?'Workflow active — this contact is enrolled.':'No active workflow.'}</p><div className="workflow-actions">{treeOrg!==org&&<button className={detail.enrolled?'secondary':''} disabled={busy||detail.enrolled||!isClean(detail)} onClick={()=>changeEnrollment()}>{detail.enrolled?'Already enrolled':'Start category workflow'}</button>}<button className={detail.enrolled?'workflow-stop':'secondary'} disabled={busy||!detail.enrolled} onClick={()=>changeEnrollment(true)}>Stop workflow</button></div></>}{!detail.deleted&&!detail.quarantined_at&&<div className="contact-controls"><button type="button" className="secondary" disabled={busy} onClick={()=>{if(!window.confirm('Move this contact to Lost & Found? This stops its active workflows and keeps its history.'))return;run(async()=>{await server('lost-found',{action:'quarantine',contact_id:detail.id});closeContact();await load();N('Contact moved to Lost & Found.')})}}>Move to Lost & Found</button></div>}</details></section></ContactDialog>}
 </>}<footer>Small steps. Lasting relationships.</footer></main>
 <nav className="mobile-bottom-nav" aria-label="Main navigation" aria-hidden={captureMode?true:undefined}>
 <button aria-current={page==='Overview'&&!mobileMenu?'page':undefined} onClick={()=>go('Overview')}><span aria-hidden="true">⌂</span>Home</button>
 <button aria-current={page==='Contacts'&&!mobileMenu?'page':undefined} onClick={()=>go('Contacts')}><span aria-hidden="true">◎</span>Contacts</button>
 <button className="mobile-scan" aria-label="Scan a business card" disabled={!org||busy} onClick={()=>openCapture()}><CameraIcon/><span>Scan</span></button>
 <button aria-current={page==='Tasks'&&!mobileMenu?'page':undefined} onClick={()=>go('Tasks')}><span aria-hidden="true">✓</span>Tasks</button>
 <button aria-expanded={mobileMenu} aria-controls="mobile-more" onClick={()=>MM(!mobileMenu)}><span aria-hidden="true">☰</span>More</button>
 </nav>
 {mobileMenu&&<section className="mobile-more" id="mobile-more" aria-label="More navigation"><header><h2>Your workspace</h2><button className="secondary" aria-label="Close more navigation" onClick={()=>MM(false)}>✕</button></header><label>Workspace<select value={org} onChange={e=>{O(e.target.value);MM(false)}}><option value="">Choose workspace</option>{orgs.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><WorkspaceNav mobile {...{page,go,canManage}}/>{tooltipSetting}<button className="secondary" onClick={()=>run(()=>db.auth.signOut())}>Sign out</button></section>}
 {captureMode&&org&&<CaptureFlow key={org} mode={captureMode} db={db} org={org} events={events} server={server} onSaved={load} companies={companies} onEventCreated={event=>EV(old=>[event,...old])} onClose={()=>CAP(null)} onWorkflows={()=>{CAP(null);go('Workflows')}}/>}
 {!detail&&!captureMode&&<ReportButton floating/>}</div></SignatureProvider></BugProvider>
}


import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {build} from 'esbuild';import fs from 'node:fs/promises';import {pathToFileURL} from 'node:url';import React from 'react';import {memoryDb} from './memory-db.mjs';
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'http://localhost'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,MutationObserver:dom.window.MutationObserver});Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});window.scrollTo=()=>{};dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false};
await fs.mkdir(new URL('../.qa/ui-tests/',import.meta.url),{recursive:true});const out=new URL('../.qa/ui-tests/bundle.mjs',import.meta.url);await build({stdin:{contents:"export {default as Tree} from './src/Tree.jsx';export {default as App} from './src/App.jsx';export {default as WorkspaceImport} from './src/WorkspaceImport.jsx';export {default as CaptureFlow} from './src/CaptureFlow.jsx';export {default as MailWorkspace} from './src/MailWorkspace.jsx';export {ContactTimeline,WorkflowOutbox} from './src/EmailList.jsx';",resolveDir:process.cwd(),loader:'jsx'},outfile:out.pathname,bundle:true,platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{}'}});const {Tree,App,WorkspaceImport,CaptureFlow,MailWorkspace,ContactTimeline,WorkflowOutbox}=await import(out.href);const {render,fireEvent,screen,waitFor,cleanup}=await import('@testing-library/react');test.afterEach(cleanup);
const check=async(fn)=>waitFor(fn,{timeout:3000});
test('mapped rows including validation issues are parked without any database calls',async()=>{
 let draft;
 render(React.createElement(WorkspaceImport,{workspace:'Demo',storage:{save:async d=>draft=d}}))
 const file={name:'contacts.csv',arrayBuffer:async()=>new TextEncoder().encode('First Name,Email,Custom\nMaya,maya@example.com,Director\nAlex,bad,Manager').buffer};fireEvent.change(screen.getByLabelText('Spreadsheet'),{target:{files:[file]}});await check(()=>assert.ok(screen.getByText('Match your columns')));fireEvent.change(screen.getByLabelText('Map column 3: Custom'),{target:{value:'job_title'}});assert.ok(screen.getByText(/1 rows have validation errors/));
 fireEvent.click(screen.getByText('Send to ListCleaner'))
 await screen.findByText('Saved to ListCleaner')
 assert.equal(draft.items[0].job_title,'Director')
 assert.match(draft.items[1].warning,/Invalid email/)
 assert.ok(draft.items.every(r=>r.approved===false))
})
test('unfiltered contact tiles open a dialog and email timeline renders once with safe content',async()=>{
 const db=memoryDb({organizations:[{id:'org',name:'Workspace'}],contacts:[{id:'c',organization_id:'org',first_name:'Michael',last_name:'Cella',email:'maya@example.com'}],email_messages:[{id:'m',organization_id:'org',contact_id:'c',direction:'inbound',subject:'Hello',body:'<script>bad()</script>',status:'received',created_at:'2026-11-07T10:00:00Z'}]});db.auth={getSession:async()=>({data:{session:{user:{id:'u',email:'owner@example.com'},access_token:'test'}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
 render(React.createElement(App,{client:db}));await check(()=>assert.ok(screen.getByText('Keep the conversation going.')));fireEvent.click(screen.getAllByRole('button',{name:/Contacts/})[0]);await check(()=>assert.ok(screen.getByRole('button',{name:'Open Michael Cella'})));fireEvent.click(screen.getByRole('button',{name:'Open Michael Cella'}));await check(()=>assert.ok(screen.getByRole('dialog',{name:'Contact information'})));assert.equal(screen.queryByText(/Incoming · Hello/),null);const more=screen.getByText('More actions & details');fireEvent.click(more);fireEvent.click(screen.getByRole('button',{name:'Delete contact'}));assert.ok(screen.getByText('Confirm deletion'));fireEvent.click(screen.getByText('Cancel'));fireEvent.click(Array.from(screen.getByRole('dialog').querySelectorAll('button')).find(b=>b.textContent==='Communication'));assert.equal(screen.getAllByText(/Incoming · Hello/).length,1);assert.equal(document.querySelectorAll('script').length,0);assert.ok(screen.getByText('<script>bad()</script>'));fireEvent.click(screen.getByRole('button',{name:'Close contact'}));await check(()=>assert.equal(screen.queryByRole('dialog'),null));
 const input=screen.getByLabelText('Search records');
 fireEvent.change(input,{target:{value:'Michael Brown'}});
 assert.equal(screen.queryByRole('button',{name:'Open Michael Cella'}),null);
 for(const value of ['Michael','cella','Michael Cella','  MICHAEL   cella ','Cella Michael']){
  fireEvent.change(input,{target:{value}});
  assert.ok(screen.getByRole('button',{name:'Open Michael Cella'}));
 }
 fireEvent.click(screen.getByRole('button',{name:'Open Michael Cella'}));await check(()=>assert.ok(screen.getByRole('dialog')));
});
test('new scans remain imported with no workflow start',async()=>{
 const db=memoryDb({workflows:[{id:'w',organization_id:'org',category_code:'B',enabled:true,name:'Follow-up'}],workflow_steps:[{id:'s',organization_id:'org',workflow_id:'w',kind:'task',step_order:1,delay_days:0}]});db.rpcHandlers.capture_contact=()=> 'saved-id';let starts=0;render(React.createElement(CaptureFlow,{db,org:'org',events:[],mode:'manual',onSaved:async()=>{},onClose(){},onEventCreated(){},onWorkflows(){},server:async(name,body)=>{assert.equal(body.contact_id,'saved-id');starts++;return {id:'enrollment'}}}));fireEvent.change(screen.getByLabelText('First name *'),{target:{value:'Maya'}});fireEvent.submit(document.querySelector('#capture-review'));await check(()=>assert.ok(screen.getByText('Maya is saved')));assert.ok(screen.getByText(/Review and approve this contact/));assert.equal(starts,0);assert.equal(screen.queryByRole('button',{name:/Start workflow/}),null);
});
test('email settings distinguish configured/verified, clear password and open accessible client setup',async()=>{
 const db=memoryDb();let saved;const account={id:'a',email:'owner@example.com',configured_at:new Date().toISOString(),verified_at:null};render(React.createElement(MailWorkspace,{db,org:'org',settings:true,server:async(name,body)=>{saved=body;return {account}}}));await check(()=>assert.ok(screen.getByRole('button',{name:'Save encrypted connection'})));fireEvent.change(screen.getByLabelText('Mailbox email / username'),{target:{value:'owner@example.com'}});fireEvent.change(screen.getByLabelText('Mailbox password'),{target:{value:'test-password'}});fireEvent.submit(screen.getByLabelText('Mailbox password').closest('form'));await check(()=>assert.ok(screen.getByText('Not verified',{exact:false})));assert.equal(saved.password,'test-password');assert.equal(screen.getByLabelText('Mailbox password').value,'');fireEvent.click(screen.getByRole('button',{name:'Set up a desktop email client'}));assert.ok(screen.getByRole('dialog',{name:'Email client setup'}));assert.ok(screen.getByText('imap.migadu.com',{exact:true}));
});
test('workflow outbox shows acceptance accurately and safely renders content',async()=>{
 const db=memoryDb({email_messages:[{id:'m',organization_id:'org',workflow_id:'w',subject:'Follow-up email',direction:'outbound',recipient_email:'lead@example.com',status:'sent',created_at:new Date().toISOString(),body:'Safe body'}]});render(React.createElement(WorkflowOutbox,{db,org:'org',workflow:{id:'w',name:'Follow-up'}}));fireEvent.click(screen.getByRole('button',{name:'Show workflow Outbox'}));await check(()=>assert.ok(screen.getByText('Sent — accepted by provider')));assert.equal(screen.queryByText('Delivered — provider confirmed'),null);
});

test('Inbox controls invoke server sync, real folder creation, move and archive actions',async()=>{
 const account={id:'a',organization_id:'org',email:'owner@example.com',verified_at:new Date().toISOString(),configured_at:new Date().toISOString()};const message={id:'m',subject:'Incoming test',direction:'inbound',status:'received',body:'Hello',created_at:new Date().toISOString()};const db=memoryDb({mail_accounts:[account],mail_folders:[{id:'f',organization_id:'org',account_id:'a',path:'INBOX'},{id:'c',organization_id:'org',account_id:'a',path:'Clients'}],mail_locations:[{id:'l',organization_id:'org',account_id:'a',folder:'INBOX',present:true,uid:1,message_id:'m',email_messages:message}]});const calls=[];render(React.createElement(MailWorkspace,{db,org:'org',server:async(name,body)=>{calls.push({name,...body});return {synced:1,before:1,hasMore:false}}}));await check(()=>assert.ok(screen.getByText('Incoming · Incoming test')));fireEvent.click(screen.getByRole('button',{name:'Sync folder'}));await check(()=>assert.equal(calls.length,1));assert.equal(calls[0].action,'sync');await check(()=>assert.equal(screen.getByRole('button',{name:'Sync folder'}).disabled,false));fireEvent.change(screen.getByLabelText('New folder'),{target:{value:'Projects'}});fireEvent.submit(screen.getByLabelText('New folder').closest('form'));await check(()=>assert.equal(calls.length,2));assert.equal(calls[1].action,'create_folder');await check(()=>assert.equal(screen.getByRole('button',{name:'Move message'}).disabled,true));fireEvent.change(screen.getByLabelText('Message',{exact:true}),{target:{value:'m'}});fireEvent.change(screen.getByLabelText('Move to'),{target:{value:'Clients'}});fireEvent.click(screen.getByRole('button',{name:'Move message'}));await check(()=>assert.equal(calls.length,3));assert.equal(calls[2].location_id,'l');assert.equal(calls[2].destination,'Clients');await check(()=>assert.equal(screen.getByRole('button',{name:'Sync folder'}).disabled,false));fireEvent.change(screen.getByLabelText('Message',{exact:true}),{target:{value:'m'}});fireEvent.click(screen.getByRole('button',{name:'Archive',exact:true}));await check(()=>assert.equal(calls.length,4));assert.equal(calls[3].action,'archive');
});
test('incoming, outgoing and workflow messages each appear once in chronological contact timeline',()=>{
 const base={created_at:'2026-11-07T10:00:00Z',body:'<img src=x onerror=alert(1)>',status:'sent'};const messages=[{...base,id:'in',direction:'inbound',subject:'Received',status:'received'},{...base,id:'out',direction:'outbound',subject:'Sent'},{...base,id:'wf',direction:'outbound',subject:'Workflow',workflow_id:'w'}];render(React.createElement(ContactTimeline,{messages,activities:[{id:'a',kind:'workflow_email',description:'duplicate workflow activity',created_at:base.created_at}],onWorkflow(){}}));assert.equal(document.querySelectorAll('.email-message').length,3);assert.equal(document.querySelectorAll('img,script').length,0);assert.equal(screen.queryByText('duplicate workflow activity'),null);assert.ok(screen.getByRole('button',{name:'View workflow'}));
});

test('Team creates a workspace admin invitation and provides a draft',async()=>{
 const db=memoryDb({organizations:[{id:'org',name:'Studio'}]});
 let payload;
 db.auth={getSession:async()=>({data:{session:{user:{id:"u",email:"owner@example.com"},access_token:"test"}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})};
 db.rpcHandlers.manage_workspace_invites=args=>{
  payload=args;
  return args.p_email?[{id:'invite',email:args.p_email,invite_role:args.p_role,expires_at:'2030-01-01'}]:[];
 };
 render(React.createElement(App,{client:db,pageFromRoute:'Team'}));
 await screen.findByText('Invite someone to Studio');
 await screen.findByText('No pending invitations.');
 fireEvent.change(screen.getByLabelText('Email'),{target:{value:'dev@example.org'}});
 fireEvent.change(screen.getByLabelText('Workspace role'),{target:{value:'admin'}});
 fireEvent.click(screen.getByText('Create invitation'));
 const link=await screen.findByText('Open email draft');
 assert.match(decodeURIComponent(link.href),/dev@example.org/);
 assert.deepEqual(payload,{p_org:'org',p_email:'dev@example.org',p_role:'admin'});
 fireEvent.click(screen.getByText('Revoke'));
 await screen.findByText('No pending invitations.');
 assert.equal(payload.p_cancel,'invite');
});

test("Only workspace admins see Feature Requests and can file, group, deploy and delete", async()=>{
 const db=memoryDb({organizations:[{id:"org",name:"Workspace"}],organization_members:[{organization_id:"org",user_id:"u",role:"admin"}]})
 db.auth={getSession:async()=>({data:{session:{user:{id:'u',email:'admin@example.org'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}
 const confirm=window.confirm
 window.confirm=()=>true
 try{
 render(React.createElement(App,{client:db}))
 fireEvent.click(await screen.findByText("Feature Requests"))
 await screen.findByText(/No requests yet/)
 for(const label of ["First request","Second request"]){
 fireEvent.change(screen.getByLabelText('Headline'),{target:{value:label}})
 fireEvent.change(screen.getByLabelText("Short description"),{target:{value:"A useful feature"}})
 fireEvent.change(screen.getByLabelText("Release bundle (optional)"),{target:{value:"Autumn"}})
 fireEvent.click(screen.getByText("Add request"))
 await screen.findByText(label)
 }
 fireEvent.change(screen.getAllByLabelText("Status")[0],{target:{value:"Working on"}})
 await screen.findByText("Working on (1)")
 fireEvent.change(screen.getByLabelText("Filter by bundle"),{target:{value:"Autumn"}})
 fireEvent.change(screen.getByLabelText("Update entire bundle"),{target:{value:"Deployed"}})
 await screen.findByText("Deployed (2)")
 fireEvent.click(screen.getAllByText("Delete")[0])
 await screen.findByText("Deployed (1)")
 cleanup()
 db.tables.organization_members[0].role="member"
 render(React.createElement(App,{client:db,pageFromRoute:"Feature Requests"}))
 await screen.findByText("Workspace admins only.")
 assert.equal(screen.queryByLabelText('Headline'),null)
 }finally{window.confirm=confirm}
})
test('board requires a directory partner on promotion and exposes stage timers',async()=>{
 const lane={organization_id:'org',pipeline:'Leads',id:'hot',label:'Hot',position:1,mode:'manual',unit:'months',steps:[]};
 const db=memoryDb({partners:[{organization_id:'org',id:'partner',name:'Directory Partner'}],tree_lanes:[lane,{...lane,pipeline:'Prospects',id:'qualified',label:'Qualified'}],tree_schedule:[{id:'a',organization_id:'org',contact_id:'c',pipeline:'Leads',lane:'hot',owners:[],revision:1,entered:new Date().toISOString()}]});
 db.rpcHandlers.tree_team=()=>[{id:'u',email:'owner@example.org'}];
 let sent;db.rpcHandlers.save_tree_card=p=>{sent=p.p_card};
 render(React.createElement(Tree,{db,org:'org',page:'Leads',canManage:true,contacts:[{id:'c',first_name:'Maya'}]}));
 fireEvent.click(await screen.findByText('Edit or move'));
 fireEvent.change(screen.getByLabelText('Relationship'),{target:{value:'Prospects'}});
 const owner=screen.getByLabelText('Directory Partner');
 assert.equal(screen.getByText('Confirm handover').disabled,true);
 fireEvent.click(owner);
 fireEvent.click(screen.getByText('Confirm handover'));
 await check(()=>assert.equal(sent.pipeline,'Prospects'));
 assert.deepEqual(sent.owners,['partner']);
 fireEvent.click(screen.getByText('Configure'));
 assert.ok(screen.getByLabelText(/Duration/));
 fireEvent.click(screen.getByText('+ Step'));
 assert.ok(screen.getByLabelText('Instructions'));
});

test('all worksheets retain event choices and separate unapproved rows for shared emails',async()=>{
 const x=await import('xlsx'),book=x.utils.book_new()
 x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([['First name','Email'],['Maya','a@example.org']]),'Trade-Show')
 x.utils.book_append_sheet(book,x.utils.aoa_to_sheet([['Email','Name'],['a@example.org','Maya Chen']]),'Dinner')
 let draft;
 render(React.createElement(WorkspaceImport,{workspace:'Demo',storage:{save:async d=>draft=d},events:[{id:'one',name:'Trade show'},{id:'two',name:'Dinner'}]}))
 const file={name:'two.xls',arrayBuffer:async()=>x.write(book,{type:'array',bookType:'xls'})}
 fireEvent.change(screen.getByLabelText('Spreadsheet'),{target:{files:[file]}})
 const select=await screen.findByLabelText('Sheet')
 assert.equal(select.options[2].value,'all')
 fireEvent.change(select,{target:{value:'all'}})
 assert.equal(screen.getByLabelText('Event for Trade-Show').value,'one')
 fireEvent.click(screen.getByText('Send to ListCleaner'))
 await screen.findByText('Saved to ListCleaner')
 assert.deepEqual(draft.items.map(r=>r.eventId),['one','two'])
 assert.deepEqual(draft.sheets,['Trade-Show','Dinner'])
 assert.equal(draft.items[1].last_name,'Chen')
 assert.ok(draft.items.every(r=>!r.approved))
 assert.notEqual(draft.items[0].id,draft.items[1].id)
})
test('Inbox creates a private editable draft only for unknown senders',async()=>{
 const account={id:'a',organization_id:'org',email:'owner@example.com',verified_at:new Date().toISOString()}
 const contacts=[{email:'known@example.com'}]
 const locations=['known','ava'].map((name,i)=>({id:'l'+i,organization_id:'org',account_id:'a',folder:'INBOX',present:true,uid:i+1,message_id:name,email_messages:{id:name,sender_email:name+'@example.com',sender_name:'Ava Smith',direction:'inbound',body:'Private message',created_at:new Date().toISOString()}}))
 const db=memoryDb({mail_accounts:[account],mail_locations:locations})
 let draft
 const inbox=render(React.createElement(MailWorkspace,{db,org:'org',contacts,create:d=>draft=d}))
 fireEvent.click(await screen.findByRole('button',{name:'Create contact'}))
 await check(()=>assert.equal(draft.messageId,'ava'))
 inbox.unmount()
 render(React.createElement(CaptureFlow,{mode:'manual',draft,contacts,org:'org',db,events:[]}))
 assert.equal(screen.getByLabelText('Email').value,'ava@example.com')
 assert.equal(screen.getByLabelText('First name *').value,'Ava')
 assert.equal(screen.getByLabelText('Contact notes').value,'')
 assert.equal(db.tables.contacts?.length||0,0)
})

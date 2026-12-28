import test from 'node:test';import assert from 'node:assert/strict';
import {encryptSecret,decryptSecret,safeMailError,migadu} from '../netlify/lib/mail-security.mjs';
import {syncFolder,moveRemote,archiveRemote,createRemoteFolder,messageIdentity} from '../netlify/lib/mailbox.mjs';
import {sendWorkflowEmail} from '../netlify/lib/workflow-email.mjs';
import {startContactWorkflow} from '../src/WorkflowAction.js';
import {memoryDb} from './memory-db.mjs';
process.env.MAIL_CREDENTIALS_KEY=Buffer.alloc(32,7).toString('base64');
test('mailbox secrets authenticated encryption and fixed TLS endpoints',()=>{const v=encryptSecret('private-password');assert.equal(decryptSecret(v),'private-password');assert.ok(!v.includes('private-password'));const json=JSON.parse(v);json.data=Buffer.alloc(8).toString('base64');assert.throws(()=>decryptSecret(JSON.stringify(json)));assert.ok(!safeMailError({message:'private-password',code:'AUTH'}).includes('private-password'));assert.deepEqual(migadu.imap,{host:'imap.migadu.com',port:993,secure:true})});
function fakeMailbox(){const folders=new Map([['INBOX',[{uid:1,subject:'Hello',id:'<one>',from:'lead@example.com'}]]]);let current='INBOX';return {folders,mailbox:{uidValidity:1},async list(){return [...folders.keys()].map(path=>({path,flags:new Set(),specialUse:path==='Archive'?'\\Archive':null}))},async getMailboxLock(path){assert.ok(folders.has(path));current=path;return {release(){}}},async search(){return folders.get(current).map(m=>m.uid)},async fetchOne(uid,options){const m=folders.get(current).find(m=>m.uid===uid);if(!m)return false;if(options.source)return {source:Buffer.from(`From: ${m.from}\r\nTo: owner@example.com\r\nMessage-ID: ${m.id}\r\nSubject: ${m.subject}\r\nContent-Type: text/plain\r\n\r\nSafe body <script>not executed</script>`)};return {uid,envelope:{from:[{address:m.from}],to:[{address:'owner@example.com'}],messageId:m.id,subject:m.subject},size:200,internalDate:new Date()}},async mailboxCreate(path){assert.ok(!folders.has(path));folders.set(path,[])},async messageMove(uid,destination){const source=folders.get(current),m=source.find(m=>m.uid===uid);assert.ok(m);source.splice(source.indexOf(m),1);folders.get(destination).push({...m,uid:10+folders.get(destination).length});return {uidMap:new Map([[uid,10]])}}}}
test('IMAP sync is idempotent, creates real folders, moves and archives without duplicating timeline messages',async()=>{
 const account={id:'account',organization_id:'workspace',email:'owner@example.com'},db=memoryDb(),client=fakeMailbox();db.rpcHandlers.find_mail_contact=()=> 'contact';
 await syncFolder(db,account,client,'INBOX');await syncFolder(db,account,client,'INBOX');assert.equal(db.tables.email_messages.length,1);assert.equal(db.tables.email_messages[0].status,'received');assert.equal(db.tables.email_messages[0].contact_id,'contact');assert.equal(db.tables.mail_locations.length,1);
 await createRemoteFolder(db,account,client,'Clients');await moveRemote(db,account,client,db.tables.mail_locations[0],'Clients');assert.equal(client.folders.get('INBOX').length,0);assert.equal(db.tables.email_messages.length,1);assert.equal(db.tables.mail_locations.filter(l=>l.present).length,1);
 const location=db.tables.mail_locations.find(l=>l.present);await archiveRemote(db,account,client,location);assert.ok(client.folders.has('Archive'));assert.equal(client.folders.get('Clients').length,0);assert.equal(client.folders.get('Archive').length,1);assert.equal(db.tables.email_messages.length,1);assert.equal(db.tables.mail_locations.find(l=>l.present).folder,'Archive');
 await assert.rejects(moveRemote(db,{...account,id:'other'},client,location,'INBOX'),/access denied/);
 // An externally moved message disappears from cached source after reconciliation.
 client.folders.get('Archive').splice(0);await syncFolder(db,account,client,'Archive');assert.equal(db.tables.mail_locations.filter(l=>l.present).length,0);
 assert.equal(messageIdentity({envelope:{subject:'No ID'},size:20,uid:1},{},'INBOX','1'),messageIdentity({envelope:{subject:'No ID'},size:20,uid:99},{},'Archive','1'));
});
function emailFixture(){const db=memoryDb({sending_identities:[{organization_id:'org',verified:true,sending_enabled:true,from_email:'owner@example.com'}],email_templates:[{id:'template',organization_id:'org',subject:'Hi {{first_name}}',body:'Hello'}]});let claimed=false;db.rpcHandlers.claim_email_send=()=>{if(claimed)return false;claimed=true;return true};return {db,context:{job:{id:'job',organization_id:'org'},workflow:{id:'workflow',name:'Follow-up'},contact:{id:'contact',lead_status:'cleaned',email:'lead@example.com',first_name:'Maya'},step:{template_id:'template'}}}}
test('workflow outbox uses correct workflow, acceptance is sent not delivered, retry cannot send twice',async()=>{process.env.POSTMARK_SERVER_TOKEN='synthetic-test-token';const {db,context}=emailFixture();let sends=0;const send=async()=>{sends++;return {ok:true,json:async()=>({ErrorCode:0,MessageID:'provider-id'})}};await sendWorkflowEmail(db,context,send);await sendWorkflowEmail(db,context,send);assert.equal(sends,1);assert.equal(db.tables.email_messages.length,1);const m=db.tables.email_messages[0];assert.equal(m.workflow_id,'workflow');assert.equal(m.workflow_job_id,'job');assert.equal(m.contact_id,'contact');assert.equal(m.subject,'Hi Maya');assert.equal(m.status,'sent')});
test('network uncertainty is recorded and blocks automatic resend; provider failures retain useful errors',async()=>{process.env.POSTMARK_SERVER_TOKEN='synthetic-test-token';const {db,context}=emailFixture();let sends=0;const send=async()=>{sends++;throw Error('timeout')};await assert.rejects(sendWorkflowEmail(db,context,send),/outcome unknown/);await assert.rejects(sendWorkflowEmail(db,context,send),/previous send attempt/);assert.equal(sends,1);assert.equal(db.tables.email_messages.length,1);assert.equal(db.tables.email_messages[0].status,'failed');const second=emailFixture();await assert.rejects(sendWorkflowEmail(second.db,second.context,async()=>({ok:false,status:422,json:async()=>({Message:'Sender not verified'})})),/Sender not verified/);assert.match(second.db.tables.email_messages[0].error_details,/Sender not verified/)});
test('contact and post-scan entry points use the saved contact in the shared workflow action',async()=>{let called;const server=async(name,body)=>{called={name,body};return {id:'enrollment'}};assert.deepEqual(await startContactWorkflow(server,'saved-contact'),{id:'enrollment'});assert.deepEqual(called,{name:'enroll',body:{contact_id:'saved-contact'}});await assert.rejects(startContactWorkflow(server,null),/Save the contact first/)});

test('formatted workflow sends safe personalized HTML and a readable text alternative',async()=>{
 process.env.POSTMARK_SERVER_TOKEN='synthetic-test-token';
 const {db,context}=emailFixture();
 context.contact.first_name='<Maya & Co>';
 const rich_body=[{text:'Hi {{first_',bold:true},{text:'name}}\n'},{text:'Visit',italic:true,href:'https://example.org/?a=1&b=2'},{text:' now',href:'javascript:alert(1)'}];
 Object.assign(db.tables.email_templates[0],{body:rich_body.map(s=>s.text).join(''),rich_body});
 let sent;
 await sendWorkflowEmail(db,context,async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({ErrorCode:0,MessageID:'receipt'})}});
 assert.match(sent.HtmlBody,/<strong>Hi &lt;Maya &amp; Co&gt;<\/strong><br>/);
 assert.ok(sent.HtmlBody.includes('<a href="https://example.org/?a=1&amp;b=2"><em>Visit</em></a>'));
 assert.ok(!sent.HtmlBody.includes('javascript:'));
 assert.equal(sent.TextBody,'Hi <Maya & Co>\nVisit (https://example.org/?a=1&b=2) now');
 assert.equal(db.tables.email_messages[0].rich_body[0].bold,true);
});

test('only opted-in workflows append the workspace signature to HTML, text and the saved email',async()=>{
 process.env.POSTMARK_SERVER_TOKEN='synthetic-test-token';
 for(const show of [undefined,false,true]){
  const {db,context}=emailFixture();
  db.tables.email_templates[0].show_signature=show;
  db.tables.email_signatures=[{organization_id:'other',body:'Other sender'},{organization_id:'org',body:'Birgit',rich_body:[{text:'Birgit',bold:true,href:'https://example.org/'}]}];
  let mail;
  await sendWorkflowEmail(db,context,async(url,opts)=>{mail=JSON.parse(opts.body);return {ok:true,json:async()=>({ErrorCode:0,MessageID:'ok'})}});
  assert.equal(mail.TextBody,show?'Hello\n\nBirgit (https://example.org/)':'Hello');
  assert.equal(mail.HtmlBody.includes('<a href="https://example.org/"><strong>Birgit</strong></a>'),!!show);
  assert.equal(db.tables.email_messages[0].body,show?'Hello\n\nBirgit':'Hello');
 }
});

test('owned companies use the verified administrator sender without exposing it to unrelated workspaces',async()=>{
 const {workflowSender}=await import('../netlify/lib/workflow-sender.mjs');
 const {db,context}=emailFixture();
 const admin='birgit@birgitcoleman.com';
 db.tables.organization_members=['org','brand','new'].map(organization_id=>({organization_id,user_id:'6942d7aa-445a-4fc3-93b9-3725646ad4b9',role:'owner'}));
 db.tables.sending_identities.push({organization_id:'brand',from_email:admin,verified:true,sending_enabled:true});
 assert.equal(await workflowSender(db,'new'),admin);
 assert.equal(await workflowSender(db,'brand'),admin);
 await assert.rejects(workflowSender(db,'unrelated'),/verified/);
 let sent;
 await assert.rejects(sendWorkflowEmail(db,context,async(url,opts)=>{sent=JSON.parse(opts.body);return {ok:false,json:async()=>({Message:'While your account is pending approval, all recipient addresses must share the same domain'})}}),/approval pending.*birgitcoleman.com/);
 assert.equal(sent.From,admin);
 db.tables.sending_identities.push({organization_id:'new',from_email:admin,verified:true,sending_enabled:false});
 await assert.rejects(workflowSender(db,'new'),/disabled/);
});

test('imported or unset lead status blocks the email transport',async()=>{
 for(const lead_status of ['imported',undefined]){
  const {db,context}=emailFixture();
  context.contact.lead_status=lead_status;
  let sent=false;
  await assert.rejects(sendWorkflowEmail(db,context,async()=>{sent=true}),/not been marked Cleaned/);
  assert.equal(sent,false);
 }
});

test('scheduled polling reads Inbox and Sent and catches up beyond ten without refetching cached messages', async()=>{
 const {pollFolders}=await import('../netlify/functions/mail-poll.mjs')
 const account={id:'a',organization_id:'o',email:'owner@example.com'},db=memoryDb(),client=fakeMailbox()
 client.folders.set('Sent Items',[{uid:1,subject:'Sent',id:'<sent>',from:'alias@example.com'}])
 for(let i=2;i<=12;i++)client.folders.get('INBOX').push({uid:i,subject:'Incoming',id:'<'+i+'>',from:'lead@example.com'})
 db.rpcHandlers.find_mail_contact=({p_emails})=>p_emails.includes('lead@example.com')?'lead':'recipient'
 await pollFolders(db,account,client)
 assert.equal(db.tables.email_messages.length,11)
 assert.equal(db.tables.email_messages.find(m=>m.direction==='outbound').contact_id,'recipient')
 await pollFolders(db,account,client)
 assert.equal(db.tables.email_messages.filter(m=>m.contact_id==='lead').length,12)
 client.fetchOne=()=>{throw Error('unexpected fetch')}
 await pollFolders(db,account,client)
})

import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {build} from 'esbuild';import fs from 'node:fs/promises';import React from 'react';import {memoryDb} from './memory-db.mjs';
const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://birgitcoleman.com/'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Node:dom.window.Node,MutationObserver:dom.window.MutationObserver});Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});window.scrollTo=()=>{};window.confirm=()=>true;dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false};await fs.mkdir('.qa/website-tests',{recursive:true});const out=new URL('../.qa/website-tests/bundle.mjs',import.meta.url);await build({stdin:{contents:"export {default as SiteRoutes} from './src/Router.jsx';export {PageEditor,SubmissionsInbox,ReferenceEditor} from './src/website/WebsiteAdmin.jsx';export {completeWebsiteAuth} from './src/website/AuthPages.jsx';",resolveDir:process.cwd(),loader:'jsx'},outfile:out.pathname,bundle:true,platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'},define:{'import.meta.env':'{}'}});const {SiteRoutes,PageEditor,SubmissionsInbox,ReferenceEditor,completeWebsiteAuth}=await import(out.href);const {MemoryRouter}=await import('react-router-dom');const {render,fireEvent,screen,waitFor,cleanup}=await import('@testing-library/react');test.afterEach(cleanup);const wait=fn=>waitFor(fn,{timeout:3000});
const userId='33333333-3333-4333-8333-333333333333',org='11111111-1111-4111-8111-111111111111',contact='22222222-2222-4222-8222-222222222222';
function backend({signedIn=false,admin=false}={}){const session=signedIn?{user:{id:userId,email:'owner@example.com'},access_token:'test'}:null;const db=memoryDb({organizations:[{id:org,name:'Workspace'}],contacts:[{id:contact,organization_id:org,first_name:'Maya',last_name:'Chen'}],website_admins:admin?[{user_id:userId,role:'masteradmin'}]:[]});db.auth={getSession:async()=>({data:{session}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),signInWithPassword:async()=>({data:{user:{id:userId},session},error:null})};db.storage={from:()=>({getPublicUrl:path=>({data:{publicUrl:'https://example.com/'+path}}),upload:async(path,file)=>({data:{path},error:null})})};return db}
function show(path,db,extra={}){return render(React.createElement(MemoryRouter,{initialEntries:[path]},React.createElement(SiteRoutes,{client:db,initialImage:'https://example.com/portrait.jpg',...extra})))}
test('signed-out and signed-in root are independent public homepages with footer admin link and no Listmaker shell',async()=>{for(const signedIn of [false,true]){show('/',backend({signedIn}));await wait(()=>assert.ok(screen.getByRole('heading',{name:'Connecting people and ideas for a healthier future.'})));assert.equal(document.querySelector('.shell,.sidebar'),null);assert.equal(screen.getByRole('navigation',{name:'Public navigation'}).querySelector('[href="/admin/login"]'),null);assert.equal(screen.getByRole('link',{name:'Admin login'}).getAttribute('href'),'/admin/login');assert.ok(screen.getByRole('img',{name:'Birgit Coleman'}));assert.ok(screen.getByRole('link',{name:/About Birgit/}));cleanup()}});
test('About, References and Contact use the public layout; References starts empty without invented entries',async()=>{for(const [path,headline] of [['/about','Relationships at the heart of innovation.'],['/references','Relationships. Collaboration. Shared progress.'],['/contact','Let’s start a conversation.']]){show(path,backend(),{request:async()=>({ok:true,json:async()=>({token:'challenge'})})});await wait(()=>assert.ok(screen.getByRole('heading',{name:headline})));assert.ok(screen.getByRole('navigation',{name:'Public navigation'}));assert.equal(document.querySelector('.sidebar'),null);if(path==='/references')assert.ok(screen.getByText('References will be shared here as they become available.'));cleanup()}});
test('/lm shows the existing sign-in and nested Listmaker routes open directly with existing contacts',async()=>{show('/lm',backend());await wait(()=>assert.ok(screen.getByRole('button',{name:'Sign in',exact:true})));assert.equal(screen.queryByRole('navigation',{name:'Public navigation'}),null);cleanup();show('/lm/contacts',backend({signedIn:true}));await wait(()=>assert.ok(screen.getByRole('button',{name:'Open Maya Chen'})));assert.ok(document.querySelector('.sidebar'));assert.equal(screen.queryByRole('heading',{name:'Connecting people and ideas for a healthier future.'}),null);cleanup();show('/lm/contacts/'+contact,backend({signedIn:true}));await wait(()=>assert.ok(screen.getByRole('dialog',{name:'Contact information'})));assert.ok(screen.getByRole('heading',{name:'Maya Chen'}));});
test('website admin routes require explicit website role, independent of Listmaker sign-in',async()=>{show('/admin',backend());await wait(()=>assert.ok(screen.getByRole('heading',{name:'Admin login'})));assert.equal(document.querySelector('.sidebar'),null);cleanup();show('/admin',backend({signedIn:true}));await wait(()=>assert.ok(screen.getByText(/Website administrator access is required/)));assert.equal(document.querySelector('.website-admin-shell'),null);cleanup();show('/admin',backend({signedIn:true,admin:true}));await wait(()=>assert.ok(screen.getByRole('heading',{name:'Your website, in your words.'})));assert.ok(screen.getByRole('navigation',{name:'Website administration'}));assert.equal(document.querySelector('.sidebar'),null)});
test('CMS draft save/publish updates public content; image upload, replacement and removal persist',async()=>{
 const db=backend({signedIn:true,admin:true});db.tables.website_pages=[{slug:'home',content:{headline:'Original headline',short_copy:'Original introduction'}}];db.rpcHandlers.publish_website_page=({p_slug})=>{const row=db.tables.website_pages.find(p=>p.slug===p_slug);db.tables.website_published_pages=[{slug:p_slug,content:structuredClone(row.content)}];return null};
 const original=db.from.bind(db);db.from=table=>{const q=original(table);if(table==='website_pages'){q.upsert=value=>q.update(value).eq('slug',value.slug)}return q};render(React.createElement(MemoryRouter,{},React.createElement(PageEditor,{db,slug:'home',initialImage:'https://example.com/portrait.jpg'})));await wait(()=>assert.equal(screen.getByLabelText('Headline',{exact:true}).value,'Original headline'));fireEvent.change(screen.getByLabelText('Headline',{exact:true}),{target:{value:'Published new headline'}});fireEvent.submit(screen.getByLabelText('Headline',{exact:true}).closest('form'));await wait(()=>assert.ok(screen.getByText('Draft saved. Public content has not changed.')));assert.equal(db.tables.website_published_pages,undefined);
 fireEvent.change(screen.getByLabelText('Replace image'),{target:{files:[{type:'image/png',size:100,name:'portrait.png'}]}});await wait(()=>assert.ok(screen.getByRole('img',{name:'Birgit Coleman'}).src.includes('/pages/home/')));const first=screen.getByRole('img',{name:'Birgit Coleman'}).src;fireEvent.change(screen.getByLabelText('Replace image'),{target:{files:[{type:'image/jpeg',size:100,name:'replacement.jpg'}]}});await wait(()=>assert.notEqual(screen.getByRole('img',{name:'Birgit Coleman'}).src,first));fireEvent.click(screen.getByRole('button',{name:'Publish page'}));await wait(()=>assert.ok(screen.getByText('Published. The public page now shows this content.')));assert.ok(db.tables.website_published_pages[0].content.image_path.endsWith('.jpg'));fireEvent.click(screen.getByRole('button',{name:'Remove image'}));fireEvent.click(screen.getByRole('button',{name:'Publish page'}));await wait(()=>assert.equal(db.tables.website_published_pages[0].content.use_initial_image,false));cleanup();show('/',db);await wait(()=>assert.ok(screen.getByRole('heading',{name:'Published new headline'})));assert.equal(screen.queryByRole('img',{name:'Birgit Coleman'}),null);
});
test('public contact form gives success only after server acceptance and displays server errors',async()=>{let posts=0;const request=async(path,options)=>{if(!options)return {ok:true,json:async()=>({token:'signed-challenge'})};posts++;return {ok:posts===1,json:async()=>posts===1?{ok:true}:{error:'Too many messages. Please try again later'}}};show('/contact',backend(),{request});await wait(()=>assert.equal(screen.getByRole('button',{name:/Send message/}).disabled,false));fireEvent.change(screen.getByLabelText('Name *'),{target:{value:'Person'}});fireEvent.change(screen.getByLabelText('Email *'),{target:{value:'p@example.com'}});fireEvent.change(screen.getByLabelText('Message *'),{target:{value:'A partnership enquiry'}});fireEvent.submit(screen.getByLabelText('Message *').closest('form'));await wait(()=>assert.ok(screen.getByText('Thank you. Your message has been received.')));assert.equal(posts,1);fireEvent.submit(screen.getByLabelText('Message *').closest('form'));await wait(()=>assert.ok(screen.getByRole('alert')));assert.equal(screen.getByRole('alert').textContent,'Too many messages. Please try again later')});
test('website Inbox opens submissions, marks read/unread, archives/restores, searches and offers mailto replies',async()=>{const db=backend({signedIn:true,admin:true});db.tables.website_submissions=[{id:'submission',name:'Person',email:'p@example.com',organization:'Studio',subject:'Partnership',message:'Hello Birgit',created_at:new Date().toISOString(),read_at:null,archived_at:null}];db.rpcHandlers.search_website_submissions=({p_query,p_archived})=>db.tables.website_submissions.filter(r=>!!r.archived_at===p_archived&&(r.name+r.subject+r.message).toLowerCase().includes(p_query.toLowerCase()));render(React.createElement(SubmissionsInbox,{db}));await wait(()=>assert.ok(screen.getByRole('button',{name:/Open submission from Person/})));fireEvent.click(screen.getByRole('button',{name:/Open submission from Person/}));await wait(()=>assert.ok(screen.getByRole('button',{name:'Mark unread'})));assert.ok(screen.getByRole('link',{name:/Reply in email client/}).href.startsWith('mailto:'));fireEvent.click(screen.getByRole('button',{name:'Archive submission'}));await wait(()=>assert.ok(db.tables.website_submissions[0].archived_at));fireEvent.click(screen.getByRole('button',{name:'Restore to Inbox'}));await wait(()=>assert.equal(db.tables.website_submissions[0].archived_at,null));fireEvent.change(screen.getByLabelText('Search submissions'),{target:{value:'does not match'}});await wait(()=>assert.ok(screen.getByText('No matching submissions.')))});
test('authentication callback handles implicit and code flows without changing public layout authorization',async()=>{let called;const session={user:{id:userId}};const db={auth:{setSession:async args=>{called=args;return {data:{session}}},exchangeCodeForSession:async code=>{called=code;return {data:{session}}},getSession:async()=>({data:{session:null}})}};assert.equal(await completeWebsiteAuth(db,'https://birgitcoleman.com/lm/auth/callback#access_token=test&refresh_token=refresh'),session);assert.equal(called.access_token,'test');assert.equal(await completeWebsiteAuth(db,'https://birgitcoleman.com/admin/auth/callback?code=abc'),session);assert.equal(called,'abc');await assert.rejects(completeWebsiteAuth(db,'https://birgitcoleman.com/lm/auth/callback'),/expired/)});

test('reference CMS supports drafting, publishing, editing, unpublishing and deleting real entries',async()=>{const db=backend({signedIn:true,admin:true});db.tables.website_references=[];db.rpcHandlers.reorder_website_references=({p_ids})=>{p_ids.forEach((id,i)=>{db.tables.website_references.find(r=>r.id===id).position=i});return null};render(React.createElement(ReferenceEditor,{db}));fireEvent.click(screen.getByRole('button',{name:'Create reference'}));fireEvent.change(screen.getByLabelText('Reference headline'),{target:{value:'Provided reference'}});fireEvent.change(screen.getByLabelText('Short copy'),{target:{value:'Supplied words about collaboration.'}});fireEvent.change(screen.getByLabelText('Upload image'),{target:{files:[{type:'image/png',size:100,name:'reference.png'}]}});await wait(()=>assert.ok(screen.getByRole('img',{name:'Image preview'})));fireEvent.change(screen.getByLabelText('Image alternative text'),{target:{value:'Reference portrait'}});fireEvent.submit(screen.getByLabelText('Reference headline').closest('form'));await wait(()=>assert.ok(screen.getByText('Draft reference saved.')));assert.equal(db.tables.website_references[0].published,false);fireEvent.click(screen.getByRole('button',{name:'Publish reference',exact:true}));await wait(()=>assert.equal(db.tables.website_references[0].published,true));fireEvent.click(screen.getByRole('button',{name:'Edit reference'}));fireEvent.change(screen.getByLabelText('Reference headline'),{target:{value:'Updated provided reference'}});fireEvent.submit(screen.getByLabelText('Reference headline').closest('form'));await wait(()=>assert.ok(screen.getByText('Published reference saved.')));assert.equal(db.tables.website_references[0].headline,'Updated provided reference');fireEvent.click(screen.getByRole('button',{name:'Unpublish reference'}));await wait(()=>assert.equal(db.tables.website_references[0].published,false));fireEvent.click(screen.getByRole('button',{name:'Delete reference'}));await wait(()=>assert.equal(db.tables.website_references.length,0));});
test('published references open a full accessible popup and drafts do not appear on the public page',async()=>{const db=backend();db.tables.website_references=[{id:'reference',published:true,position:1,headline:'Supplied reference',short_copy:'Short supplied copy',long_copy:'The complete supplied reference.',image_path:'ref/photo.jpg',image_alt:'Reference author'},{id:'draft',published:false,position:2,headline:'Private draft',short_copy:'Not published'}];show('/references',db);await wait(()=>assert.ok(screen.getByRole('button',{name:/Supplied reference/})));assert.equal(screen.queryByText('Private draft'),null);fireEvent.click(screen.getByRole('button',{name:/Supplied reference/}));assert.ok(screen.getByRole('dialog',{name:'Supplied reference'}));assert.ok(screen.getByText('The complete supplied reference.'));fireEvent.click(screen.getByRole('button',{name:/Close reference/}));await wait(()=>assert.equal(screen.queryByRole('dialog'),null));});

test('one footer login opens both workspaces with the same session',async()=>{
 for(const choice of [/^CRM/,/^CMS/]){
  const db=backend({signedIn:true,admin:true});
  const session=(await db.auth.getSession()).data.session;
  let current=null;
  db.auth.getSession=async()=>({data:{session:current}});
  db.auth.signInWithPassword=async()=>({data:{session:current=session}});
  show('/',db);
  assert.equal(document.querySelectorAll('footer a[href="/lm"]').length,0);
  fireEvent.click(screen.getByText('Admin login'));
  await wait(()=>assert.ok(screen.getByLabelText('Email')));
  fireEvent.change(screen.getByLabelText('Email'),{target:{value:'owner@example.com'}});
  fireEvent.change(screen.getByLabelText('Password'),{target:{value:'test-password'}});
  fireEvent.click(screen.getByText('Sign in'));
  await wait(()=>assert.ok(screen.getByRole('button',{name:choice})));
  fireEvent.click(screen.getByRole('button',{name:choice}));
  await wait(()=>assert.ok(screen.getByText(choice.test('CRM')?'Keep the conversation going.':'Your website, in your words.')));
  cleanup();
 }
});

test('edit a routed contact, cancel deletion, then confirm removal',async()=>{
 const db=backend({signedIn:true});
 db.tables.activities=[{id:'a',organization_id:org,contact_id:contact,kind:'note',description:'Keep this note',created_at:'2026-01-01'}];
 db.tables.email_messages=[{id:'m',organization_id:org,contact_id:contact,direction:'inbound',subject:'Keep this email',created_at:'2026-01-02'}];
 db.tables.contacts.push({id:'another',organization_id:org,first_name:'Other'});
 show('/lm/contacts',db);
 const click=async name=>{await wait(()=>assert.ok(screen.getByRole('button',{name})));fireEvent.click(screen.getByRole('button',{name}))};
 await click('Open Maya Chen');
 await click('Edit contact');
 fireEvent.change(screen.getByLabelText('First name'),{target:{value:'Maria'}});
 fireEvent.change(screen.getByLabelText('Phone'),{target:{value:'555-0123'}});
 await click('Save changes');
 await click('Open Maria Chen');
 assert.equal(db.tables.contacts[0].phone,'555-0123');
 await click('Delete contact');
 await click('Cancel');
 assert.equal(db.tables.contacts.length,2);
 await click('Delete contact');
 await click('Confirm deletion');
 await wait(()=>assert.ok(screen.getByText('Moved to Deleted contacts. History preserved.')));
 await wait(()=>assert.equal(screen.queryByRole('button',{name:'Open Maria Chen'}),null));
 assert.equal(db.tables.contacts.length,2);
 cleanup();
 show('/lm/contacts',db);
 await click('Deleted contacts');
 await click('Open Maria Chen');
 await wait(()=>assert.ok(screen.getByText(/Keep this email/)));
 assert.ok(screen.getByText(/Keep this note/));
 await click('Restore contact');
 await wait(()=>assert.ok(screen.getByText('Contact restored.')));
 await click('Active contacts');
 await click('Open Maria Chen');
 await wait(()=>assert.ok(screen.getByText(/Keep this note/)));
 assert.equal(screen.queryByText(/Keep this email/),null);
 fireEvent.click(Array.from(screen.getByRole('dialog').querySelectorAll('button')).find(b=>b.textContent==='Communication'));
 await wait(()=>assert.ok(screen.getByText(/Keep this email/)));
 assert.equal(screen.queryByText(/Keep this note/),null);
});

test('lead review requires confirmation and never starts a workflow by itself',async()=>{
 const db=backend({signedIn:true});
 db.tables.contacts[0].lead_status='imported';
 show('/lm/contacts',db);
 const click=async name=>{const b=await screen.findByRole('button',{name});fireEvent.click(b)};
 await click('Needs review (1)');
 await click('Open Maya Chen');
 const start=()=>screen.getByRole('button',{name:'Start workflow'});
 await wait(()=>assert.ok(start().disabled));
 await click('Mark as Reviewed');
 assert.ok(start().disabled);
 await click('Confirm Reviewed');
 await wait(()=>assert.equal(start().disabled,false));
 assert.equal(db.tables.workflow_enrollments.length,0);
 await click('Close contact');
 await click('Reviewed (1)');
 await click('Open Maya Chen');
 await click('Return to Needs review');
 await click('Confirm return');
 await wait(()=>assert.ok(start().disabled));
});

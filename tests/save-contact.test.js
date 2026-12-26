import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
import React from 'react';
import {analyzeBook} from '../src/cleaner.js';
const {window}=new JSDOM('<body/>');
Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,Node:window.Node});
const {render,screen,fireEvent,cleanup,waitFor,within}=await import('@testing-library/react');
const out=new URL('../.qa/save-row.mjs',import.meta.url);
await build({entryPoints:['src/WorkbookReview.jsx'],outfile:out.pathname,platform:'node',format:'esm',bundle:true,packages:'external'});
const {default:Workbook}=await import(out.href);
test.afterEach(cleanup);
function mount(db,contacts=[]){
 const items=analyzeBook([{name:'Demo',matrix:[['Company','People','Email'],['Demo','Jane Smith','jane@example.org'],['Demo','Alex Jones','alex@example.org']]}],'demo.csv').map(r=>({...r,workspace:'Demo',approved:true}));
 let batch={items,id:'test',sheets:['Demo'],created:1};
 const storage={list:async()=>[batch],save:async value=>{batch=value},remove:async()=>{batch=null}};
 render(React.createElement(Workbook,{db,contacts,org:'org',workspace:'Demo',storage}));
 return ()=>batch;
}
test('Saving one approved row persists edits, protects other drafts and handles failure and replay',async()=>{
 let state='error',call;
 const batch=mount({rpc:async(fn,args)=>{
  call={fn,args};
  return state==='error'?{error:Error('Offline')}:{data:state==='skip'?{imported:0,skipped:1}:{imported:1,skipped:0}};
 }});
 fireEvent.click(await screen.findByText('Ready (2)'));
 const editor=screen.getAllByText('Review and edit')[0].parentElement;
 fireEvent.click(within(editor).getByText('Review and edit'));
 await waitFor(()=>assert.ok(editor.open));
 fireEvent.change(within(editor).getByLabelText('first name'),{target:{value:'Janet'}});
 const save=async()=>{
  const button=within(editor).getByRole('button',{name:'Save contact'});
  await waitFor(()=>assert.ok(!button.disabled));
  assert.ok(button.isConnected);fireEvent.click(button);
 };
 await save();
 assert.equal((await screen.findByRole('alert')).textContent,'Offline');
 assert.equal(batch().items.length,2);
 state='skip';await save();
 await screen.findByText(/already transferred/,{selector:'[role=alert]'});
 assert.equal(batch().items.length,2);
 state='success';await save();
 await screen.findByText(/Saved Janet/);
 assert.equal(call.fn,'import_listcleaner');
 assert.equal(call.args.p_org,'org');
 assert.equal(call.args.p_rows.length,1);
 assert.equal(call.args.p_rows[0].first_name,'Janet');
 assert.equal(call.args.p_rows[0].approved,true);
 assert.equal(batch().items.length,1);
 assert.equal(batch().items[0].first_name,'Alex');
});
test('Matched contact editor updates only the selected CRM contact and leaves the workbook parked',async()=>{
 const writes=[],where=[];
 const db={from(table){return {select(){return this},eq(k,v){where.push([k,v]);return this},limit:async()=>({error:Error('not migrated')}),update(fields){writes.push([table,fields]);return this},maybeSingle:async()=>({data:{id:'known'}})}}};
 const batch=mount(db,[{id:'known',first_name:'Jane',last_name:'Smith',email:'other@example.org',phone:'123'}]);
 await screen.findByText('Needs review (1)',{selector:'button'});
 fireEvent.click(screen.getByText('Review and edit'));
 fireEvent.change(screen.getByLabelText('Match decision'),{target:{value:'crm:known'}});
 fireEvent.click(await screen.findByText('Edit contact'));
 fireEvent.change(screen.getByLabelText('Phone'),{target:{value:'987'}});
 fireEvent.click(screen.getByText('Save changes'));
 await screen.findByText('Contact saved.');
 assert.deepEqual(writes,[['contacts',{phone:'987'}]]);
 assert.deepEqual(where.slice(-2),[['organization_id','org'],['id','known']]);
 assert.equal(batch().items.length,2);
});

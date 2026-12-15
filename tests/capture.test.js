import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCard} from '../src/lib.js';
import {chooseRecognition,readCard} from '../src/card-reader.js';
import {capturePayload,saveCapturedContact} from '../src/capture-service.js';

test('card parsing prefers a person to company and role headings, preserving Unicode',()=>{
 const result=parseCard('ACORN STUDIO\nDesign Director\nMaya Chen\nmaya.chen @ example . com\n+1 415 555 0148');
 assert.equal(result.first_name,'Maya');assert.equal(result.last_name,'Chen');assert.equal(result.job_title,'Design Director');assert.equal(result.email,'maya.chen@example.com');
 assert.equal(parseCard('Zoë Martínez\nzoe@example.com').last_name,'Martínez');
 assert.equal(parseCard('ACORN STUDIO\nDesign Director\nwww.example.com').first_name,'');
});
test('two OCR layouts are compared instead of overwriting a useful reading with empty text',async()=>{
 const options=[];const results=[{text:'Maya Chen\nmaya@example.com',confidence:82},{text:'',confidence:0}];
 const worker={async setParameters(p){options.push(p)},async recognize(){return {data:results.shift()}}};
 const result=await readCard(worker,'original','enhanced');
 assert.match(result.text,/maya@example.com/);assert.equal(options[0].tessedit_pageseg_mode,'11');assert.equal(options[1].tessedit_pageseg_mode,'3');
 assert.equal(chooseRecognition([{text:'',confidence:0}]).text,'');
});
test('capture RPC gets only schema-supported fields, never workflow or UI controls',()=>{
 const payload=capturePayload('org',{first_name:' Maya ',email:'',category:'B',event_id:'event',start_workflow:'true',company_id:'not-an-rpc-parameter'});
 assert.equal(payload.p_first_name,'Maya');assert.equal(payload.p_email,null);assert.equal(payload.p_event_id,'event');assert.equal(payload.p_start_workflow,undefined);assert.equal(payload.p_company_id,undefined);
});
test('a photo upload failure preserves the saved contact ID and reports partial success',async()=>{
 let calls=0;const db={async rpc(){calls++;return {data:'saved-contact',error:null}},storage:{from(){return {async upload(){throw Error('offline')}}}}};
 const result=await saveCapturedContact(db,'org',{first_name:'Maya',category:'B'},{type:'image/jpeg'});
 assert.equal(result.id,'saved-contact');assert.match(result.warning,/Contact saved/);assert.equal(calls,1);
});
test('a failed capture never uploads an orphaned card',async()=>{
 const db={async rpc(){return {data:null,error:Error('No access')}},storage:{from(){throw Error('must not upload')}}};
 await assert.rejects(()=>saveCapturedContact(db,'org',{first_name:'Maya'},{}),/No access/);
});

import {memoryDb} from './memory-db.mjs';
test('uppercase card fields are readable before review and the company is created before capture',async()=>{
 const values=parseCard("NORTH STAR FOODS LLC\nANNE-MARIE O’NEIL\nVP OF SALES\nANNE@NORTHSTAR.COM");
 assert.equal(values.first_name,'Anne-Marie');
 assert.equal(values.last_name,'O’Neil');
 assert.equal(values.company,'North Star Foods LLC');
 assert.equal(values.job_title,'VP of Sales');
 assert.equal(values.email,'anne@northstar.com');
 const db=memoryDb({companies:[{id:'other',organization_id:'elsewhere',name:'North Star Foods LLC'}],contacts:[]});
 db.rpcHandlers.capture_contact=args=>{
  assert.equal(db.tables.companies.length,2);
  assert.equal(db.tables.companies[1].name,'North Star Foods LLC');
  assert.equal(args.p_first_name,'Anne-Marie');
  const id=String(db.tables.contacts.length);
  db.tables.contacts.push({id,organization_id:'org'});
  return id;
 };
 await saveCapturedContact(db,'org',values);
 await saveCapturedContact(db,'org',{...values,company:'NORTH  STAR FOODS LLC'});
 assert.equal(db.tables.companies.length,2);
 for(const c of db.tables.contacts)assert.equal(c.company_id,db.tables.companies[1].id);
});
test('company labels and matching domains identify brands without guessing from an email alone',()=>{
 assert.equal(parseCard('MAYA CHEN\nCompany: BLUE MOON\nCEO').company,'Blue Moon');
 assert.equal(parseCard('SUNRISE\nMAYA CHEN\nMAYA@SUNRISE.COM').company,'Sunrise');
 assert.equal(parseCard('MAYA CHEN\nMAYA@GMAIL.COM').company,undefined);
});

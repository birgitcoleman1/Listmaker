import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryDb} from './memory-db.mjs';
import {cleanupPlan,applyCleanup,splitNotes} from '../src/cleanup.js';
const notes='Imported from ClientOverviewV2.xlsx / Newtopia26 / row 3\nB: Elm - crackers\nC: Maya Chen, CEO\nD: maya@example.com +1 415 555 0123\nG: Portland\nH: Trade show';
const company={id:'c',organization_id:'o',name:'Elm - crackers',notes};
const person={id:'p',organization_id:'o',first_name:'Maya Chen, CEO',notes,location:'Oakland'};
test('preserves source and existing values, links uniquely and stays clean after a second pass',async()=>{
 const db=memoryDb({companies:[company],contacts:[person]});
 const plan=cleanupPlan([company],[person]);
 assert.deepEqual(plan.contacts[0].changes,{company_id:'c',first_name:'Maya',last_name:'Chen',job_title:'CEO',email:'maya@example.com',phone:'+1 415 555 0123',source:'Trade show'});
 for(const table of ['companies','contacts'])await applyCleanup(db,'o',table,plan[table][0]);
 assert.equal(db.tables.contacts[0].location,'Oakland');
 assert.deepEqual(splitNotes(db.tables.companies[0].notes),{summary:'crackers',original:notes});
 assert.deepEqual(cleanupPlan(db.tables.companies,db.tables.contacts),{companies:[],contacts:[]});
});
test('ambiguous names and duplicate companies are held back',()=>{
 const p=cleanupPlan([company,{...company,id:'b',name:'Elm, a cracker brand'}],[{...person,first_name:'Maya Chen, Jo Doe',notes:null}]);
 assert.ok(p.companies.every(r=>r.flags.length));
 assert.ok(p.contacts[0].flags.length);
});
test('company notes can fill a matching contact but never an unrelated one',()=>{
 const p=cleanupPlan([company],[{...person,first_name:'Maya',last_name:'Chen',company_id:'c',notes:''},{...person,id:'p2',first_name:'Jill',last_name:'Park',company_id:'c',notes:''}]);
 assert.equal(p.contacts.length,1);assert.equal(p.contacts[0].changes.email,'maya@example.com');
});
test('no cross-workspace or stale writes',async()=>{
 const db=memoryDb({companies:[{...company,name:'Updated'}]});
 const item=cleanupPlan([company],[]).companies[0];
 await assert.rejects(applyCleanup(db,'other','companies',item));
 await assert.rejects(applyCleanup(db,'o','companies',item));
 assert.equal(db.tables.companies[0].name,'Updated');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {groupTransfers} from '../src/transfer-history.js';
test('404 distinct contacts across multiple chunks and linked rows',()=>{
 const rows=Array.from({length:404},(_,i)=>({file:'Demo',batch:'a',created_at:String(i),contact_id:String(i),type:'Contact'}));
 const [a,b]=groupTransfers([...rows,rows[0],{...rows[0],batch:'b',type:'Event',contact_id:null}]);
 assert.equal(a.contacts.size,404);
 assert.equal(a.total,405);
 assert.equal(b.events,1);
 assert.equal(b.contacts.size,0);
});

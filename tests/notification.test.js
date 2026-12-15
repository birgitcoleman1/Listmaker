import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryDb} from './memory-db.mjs';
import {notifySubmission,notificationMessage} from '../netlify/lib/website-notification.mjs';
const row={id:'id',nonce:'nonce',notification_status:'pending',name:'Jo Example',email:'jo@example.com',organization:'Test Co',subject:'New inquiry',message:'First line\nSecond line'};
test('saved inquiry goes to Birgit once with all fields and direct reply',async()=>{
 const db=memoryDb({website_submissions:[row]});
 const sent=[];
 const send=async(url,opts)=>{sent.push(JSON.parse(opts.body));return {ok:true,json:async()=>({ErrorCode:0,MessageID:'provider-id'})}};
 await Promise.all([1,2].map(()=>notifySubmission(db,row.nonce,send,'test')));
 assert.equal(sent.length,1);
 assert.equal(sent[0].To,'birgit@birgitcoleman.com');
 assert.equal(sent[0].ReplyTo,row.email);
 for(const k of ['name','email','organization','subject','message'])assert.ok(sent[0].TextBody.includes(row[k]));
 assert.equal(db.tables.website_submissions[0].notification_message_id,'provider-id');
});
test('header injection cannot redirect the notification',()=>{
 const mail=notificationMessage({...row,email:'a,b@example.org',subject:'Hi\r\nBcc: someone'});
 assert.equal(mail.ReplyTo,undefined);
 assert.doesNotMatch(mail.Subject,/[\r\n]/);
 assert.equal(mail.To,'birgit@birgitcoleman.com');
});
test('provider failures retain the saved message and old entries are skipped',async()=>{
 for(const [send,status] of [[async()=>{throw Error()},'unknown'],[async()=>({ok:false,json:async()=>({ErrorCode:401})}),'failed']]){
  const db=memoryDb({website_submissions:[row,{...row,nonce:'old',id:'old',notification_status:null}]});
  assert.equal(await notifySubmission(db,'old',send,'test'),undefined);
  assert.equal(await notifySubmission(db,row.nonce,send,'test'),status);
  assert.equal(db.tables.website_submissions[0].message,row.message);
 }
});

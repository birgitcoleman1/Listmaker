import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {seedSchema} from './schema-fixture.mjs';
test('shared tasks preserve follow-ups and isolate workspace assignments',async()=>{
 const db=new PGlite();
 try {
 await seedSchema(db);
 const sql=file=>readFileSync('supabase/migrations/'+file+'.sql','utf8');
 await db.exec(sql('202611070001_workflow_execution'));
 await db.exec(`alter table contacts add quarantined_at timestamptz;
 insert into organizations(name) values('First'),('Second');
 insert into organization_members select id,gen_random_uuid(),'member' from organizations where name='First';
 select set_config('request.jwt.claim.sub',(select user_id::text from organization_members),false);
 insert into contacts(organization_id,first_name) select organization_id,'Test' from organization_members;
 insert into tasks(organization_id,contact_id,title,status,notes) select organization_id,id,n,st,'Keep' from contacts cross join (values ('6mo follow up','open'),('Waiting for their response','open'),('A','open'),('No action','done')) v(n,st);`);
 await db.exec(sql('202612270002_shared_tasks'));
 const list=async q=>(await db.query(q)).rows;
 assert.equal((await list('select id from shared_tasks')).length,8);
 const names=await list("select s.code from tasks t join shared_tasks s on t.shared_task_id=s.id order by s.code");
 assert.deepEqual(names.map(r=>r.code),['review','review','six','waiting']);
 const assign=(code,prev=null,other=false)=>db.query('select assign_contact_task(c.organization_id,c.id,s.id,(select id from shared_tasks where code=$2 and organization_id=c.organization_id)) from contacts c join shared_tasks s on (s.organization_id<>c.organization_id)=$3 where s.code=$1',[code,prev,other]);
 await assign('follow');await assign('follow');
 await assign('six','review');
 assert.equal((await list('select id from tasks')).length,5);
 assert.equal((await list("select id from tasks where notes='Keep'")).length,4);
 assert.equal((await list("select id from tasks where status='done'")).length,1);
 await assert.rejects(assign('six',null,true));
 await db.exec("insert into tasks(organization_id,contact_id,title) select organization_id,id,'Follow up with Test' from contacts");
 assert.equal((await list("select t.id from tasks t join shared_tasks s on t.shared_task_id=s.id where s.code='follow'")).length,2);
 }finally{await db.close()}
});

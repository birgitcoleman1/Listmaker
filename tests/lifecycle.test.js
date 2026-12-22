import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {seedSchema} from './schema-fixture.mjs';
test('Lifecycle transitions, holds, assignments and conversion',async()=>{
 const db=new PGlite();
 try{
 await seedSchema(db);
 await db.exec('alter table contacts add quarantined_at timestamptz,add lead_status text; alter table email_messages add message_at timestamptz;');
 for(const file of ['202611070001_workflow_execution','202612220001_relationship_lifecycle','202612220002_operations'])
 await db.exec(readFileSync('supabase/migrations/'+file+'.sql','utf8'));
 const scalar=async sql=>Object.values((await db.query(sql)).rows[0])[0];
 await db.exec(`insert into organizations(name) values('Example'),('Other');
 insert into contacts(organization_id,first_name) select id,'Test' from organizations where name='Example';
 insert into lifecycle_rules(organization_id,stage,delay_days,condition,action,label,enabled) select organization_id,'warm',0,'always','task','Qualify',true from contacts;
 insert into relationships(organization_id,contact_id,kind,stage) select organization_id,id,'lead','long_term' from contacts;
 update relationships set stage_entered_at=now()-interval '7 months',paused=true;
 select lifecycle_tick();`);
 assert.equal(await scalar('select stage from relationships'),'long_term');
 await db.exec('update relationships set paused=false;select lifecycle_tick();select lifecycle_tick();select lifecycle_tick()');
 assert.equal(await scalar('select stage from relationships'),'warm');
 assert.equal(await scalar('select count(*)::int from tasks'),1);
 await db.exec(`update relationships set stage_entered_at=now()-interval '4 months';select lifecycle_tick();update relationships set paused=true;update relationships set paused=false;`);
 assert.equal(await scalar('select count(*)::int from tasks'),2);
 assert.equal(await scalar('select count(*)::int from lead_stage_history'),3);
 await db.exec(`insert into partners(organization_id,name) select organization_id,'Owner' from contacts;
 insert into partner_links(organization_id,contact_id,partner_id,responsibility) select c.organization_id,c.id,p.id,'Review' from contacts c cross join partners p;
 insert into deals(organization_id,title,contact_id) select organization_id,'Test',id from contacts;
 update relationships set deal_id=(select id from deals);`);
 assert.equal(await scalar('select count(*)::int from partner_links'),2);
 await assert.rejects(db.exec("update relationships set stage='warm'"));
 await assert.rejects(db.exec("insert into partner_links(organization_id,partner_id,brand,responsibility) select o.id,p.id,'Brand','Test' from organizations o cross join partners p where o.name='Other'"));
 }finally{await db.close()}
});

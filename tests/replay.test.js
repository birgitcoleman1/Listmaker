import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {seedSchema} from './schema-fixture.mjs';
import {releaseGroups} from '../src/parking.js';

test('404 imported, replayed and classified once without activating outreach',async()=>{
 const db=new PGlite();
 try{
 await seedSchema(db);
 const uid=crypto.randomUUID(), org=crypto.randomUUID();
 await db.exec(`set request.jwt.claim.sub='${uid}';
 alter table contacts add lead_status text,add quarantined_at timestamptz;
 alter table email_messages add message_at timestamptz;
 insert into organizations(id,name) values('${org}','Demo');
 insert into organization_members values('${org}','${uid}','member');`);
 for(const file of ['202611070001_workflow_execution','202611070002_spreadsheet_fields','202612180001_listcleaner','202612180003_listcleaner_auto_shared_email','202612220001_relationship_lifecycle','202612220002_operations','202612220003_safe_transfer_replay','202612220004_review_and_automation','202612290002_listcleaner_gate'])
 await db.exec(readFileSync('supabase/migrations/'+file+'.sql','utf8'));
 await db.exec('set role authenticated');
 const rows=Array.from({length:404},(_,i)=>({id:'row'+i,type:'Contact',first_name:'Person '+i,company:'Demo',approved:true,file:'sample.xlsx',parkingRelease:'saved',original:[i]}));
 for(const group of releaseGroups(rows)){
 const result=await db.query('select import_listcleaner($1,$2) as r',[org,JSON.stringify(group)]);
 assert.equal(result.rows[0].r.imported,404);
 }
 const replay=(workspace,n)=>db.query("select replay_cleaner_transfer($1,'saved','sample.xlsx',$2) as r",[workspace,n]);
 await assert.rejects(replay(crypto.randomUUID(),404),/access/);
 await assert.rejects(replay(org,403),/changed/);
 assert.deepEqual((await replay(org,404)).rows[0].r,{imported:0,skipped:404});
 const classify="insert into relationships(organization_id,contact_id,kind,stage,paused,long_months,warm_months) select organization_id,id,'lead','hot',true,null,null from contacts returning contact_id";
 assert.equal((await db.query(classify)).rows.length,404);
 await assert.rejects(db.query(classify),/duplicate key/);
 await db.exec('reset role;select lifecycle_tick()');
 for(const [table,n] of Object.entries({contacts:404,companies:1,cleaner_records:404,relationships:404,lead_stage_history:404,tasks:0,workflow_jobs:0,workflow_enrollments:0}))
 assert.equal((await db.query('select count(*)::int as n from '+table)).rows[0].n,n,table);
 await db.exec('update contacts set quarantined_at=now() where first_name=\'Person 0\';set role authenticated');
 await assert.rejects(replay(org,404),/changed/);
 const partner=crypto.randomUUID();
 await db.exec(`insert into partners(organization_id,id,name) values('${org}','${partner}','Review partner')`);
 const reviewed={...rows[0],id:'next',first_name:'New',classification:{approved:true,kind:'lead',stage:'hot',long:4,warm:2,partner}};
 const send=row=>db.query('select import_reviewed_workbook($1,$2) as r',[org,JSON.stringify([row])]);
 await assert.rejects(send({...reviewed,classification:{...reviewed.classification,partner:crypto.randomUUID()}}),/foreign key/);
 assert.equal((await send(reviewed)).rows[0].r.imported,1);
 assert.equal((await send(reviewed)).rows[0].r.skipped,1);
 assert.equal((await db.query("select count(*)::int n from relationships where paused and stage='hot' and long_months=4 and warm_months=2")).rows[0].n,1);
 assert.equal((await db.query("select count(*)::int n from partner_links")).rows[0].n,1);
 assert.equal((await db.query("select count(*)::int n from tasks")).rows[0].n,0);
 await send({...reviewed,id:'next2',classification:{...reviewed.classification,approved:false}});
 assert.equal((await db.query("select count(*)::int n from relationships")).rows[0].n,405);
 const eventId=crypto.randomUUID();
 await db.query("insert into events(id,organization_id,name) values($1,$2,'Conference')",[eventId,org]);
 const mapped={...rows[0],id:'sheet:Conference:2',events:'Conference',eventId,scope_of_work:'Support',relationship_status:'Met'};
 const transfer=r=>db.query('select import_listcleaner($1,$2)',[org,JSON.stringify([r])]);
 await assert.rejects(transfer({...mapped,approved:false}),/Invalid approval/);
 await transfer(mapped);
 assert.equal((await db.query("select count(*)::int n from contact_events e join contacts c on c.id=e.contact_id where event_id=$1 and c.scope_of_work='Support' and c.relationship_status='Met'",[eventId])).rows[0].n,1);
 }finally{await db.close()}
});

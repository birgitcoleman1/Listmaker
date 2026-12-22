import {PGlite} from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {seedSchema} from './schema-fixture.mjs';

test('Optional reset protects linked contacts and archives only the selected 404 before reimport',async()=>{
 const db=new PGlite();
 try {
 await seedSchema(db);
 const org=crypto.randomUUID(),uid=crypto.randomUUID();
 await db.exec(`set request.jwt.claim.sub='${uid}';
 alter table contacts add lead_status text,add quarantined_at timestamptz;
 insert into organizations(id,name) values('${org}','BeyondSpirits');
 insert into organization_members values('${org}','${uid}','owner');
 create table test_links(a uuid references contacts(id) on delete cascade);`);
 for(const file of ['202611070002_spreadsheet_fields','202612180001_listcleaner','202612180003_listcleaner_auto_shared_email','202612220001_relationship_lifecycle'])
 await db.exec(readFileSync('supabase/migrations/'+file+'.sql','utf8'));
 const script=readFileSync('supabase/maintenance/reset-listcleaner-transfer.sql','utf8');
 const rows=Array.from({length:404},(_,i)=>({id:'item'+i,file:'demo.xlsx',original:[i],parkingRelease:'first',first_name:'Test'+i,history:'met',company:'Demo',events:'Expo',approved:true,type:'Contact'}));
 const send=async data=>(await db.query('select import_listcleaner($1,$2) r',[org,JSON.stringify(data)])).rows[0].r;
 await send(rows);
 await send([{...rows[0],id:'another',parkingRelease:'second'}]);
 const preview=(await db.exec(script)).at(-1).rows.find(r=>r.batch==='first');
 assert.equal(Number(preview.eligible_contacts),404);
 const apply=script.replace("''::text as apply_code","'"+preview.reset_code+"'::text as apply_code");
 await db.exec("insert into test_links select id from contacts where first_name='Test1'");
 await assert.rejects(db.exec(apply),/protected batch/);
 await db.exec('rollback;delete from test_links');
 const removed=(await db.exec(apply)).at(-1).rows[0];
 assert.equal(removed.mode,'RESET APPLIED');
 const count=async t=>(await db.query('select count(*)::int n from '+t)).rows[0].n;
 for(const table of ['contacts','activities','cleaner_records','contact_events','events','companies'])assert.equal(await count(table),1,table);
 assert.equal(await count('listcleaner_recovery.deleted_rows'),1616);
 assert.equal((await send(rows)).imported,404);
 assert.equal(await count('contacts'),405);
 await db.exec("update contacts set first_name='Changed' where first_name='Test2'");
 await assert.rejects(db.exec(apply),/protected batch/);
 }finally{await db.close()}
});

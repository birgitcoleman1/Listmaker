import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {seedSchema} from './schema-fixture.mjs';
import {listmakerRoute} from '../src/lm-routes.js';

test('Reports protect screenshots, reporter identity and admin updates across tenants',async()=>{
 assert.equal(listmakerRoute('/lm/settings').page,'Settings');
 const db=new PGlite();
 try{
  await seedSchema(db);
  const [org,other,reporter,peer,owner,external]=Array.from({length:6},()=>crypto.randomUUID());
  await db.exec(readFileSync('supabase/migrations/202612260001_bug_reports.sql','utf8'));
  await db.exec(`insert into organizations(id,name) values('${org}','A'),('${other}','B');
   insert into organization_members values('${org}','${reporter}','member'),('${org}','${peer}','member'),('${org}','${owner}','admin'),('${other}','${external}','owner');
   set role authenticated;`);
  const sign=id=>db.exec("set request.jwt.claim.sub='"+id+"'");
  const create=(o,image)=>db.query("insert into bug_reports(organization_id,page,viewport,description,screenshot) values($1,'Leads','800 × 600','Example issue',$2) returning *",[o,image]);
  const check=async()=> (await db.query('select * from bug_reports')).rows;
  await sign(reporter);
  const jpeg='data:image/jpeg;base64,/9j/2Q==';
  const row=(await create(org,jpeg)).rows[0];
  assert.equal(row.created_by,reporter);
  assert.equal(row.has_screenshot,true);
  await assert.rejects(create(other,jpeg));
  await assert.rejects(create(org,'data:text/html,invalid'));
  assert.equal((await db.query("update bug_reports set status='Resolved' returning id")).rows.length,0);
  await sign(peer);assert.equal((await check()).length,0);
  await sign(external);assert.equal((await check()).length,0);
  await sign(owner);assert.equal((await check())[0].screenshot,jpeg);
  await assert.rejects(db.exec("update bug_reports set description='changed'"));
  await db.exec("update bug_reports set status='Resolved',resolution='Tested'");
  await sign(reporter);assert.equal((await check())[0].resolution,'Tested');
 }finally{await db.close()}
});

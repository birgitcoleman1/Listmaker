import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { seedSchema } from "./schema-fixture.mjs";
test("Tree gates, partner handover, timers and isolation", async () => {
  const db = new PGlite();
  try {
    await seedSchema(db);
    await db.exec(
      "alter table contacts add quarantined_at timestamptz,add lead_status text; alter table email_messages add message_at timestamptz;",
    );
    for (const file of [
      "202611070001_workflow_execution",
      "202612220001_relationship_lifecycle",
      "202612220002_operations",
      "202612220004_review_and_automation",
    ])
      await db.exec(
        readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
      );
    await db.exec(
      "alter table auth.users add email text;insert into organizations(name) values('Demo');insert into auth.users values(gen_random_uuid(),'admin@example.org');insert into organization_members select o.id,u.id,'owner' from organizations o,auth.users u;insert into contacts(organization_id,first_name) select id,'Demo' from organizations;insert into relationships(organization_id,contact_id,kind,stage) select organization_id,id,'lead','long_term' from contacts",
    );
    await db.exec(
      readFileSync("supabase/migrations/202612270001_tree.sql", "utf8"),
    );
    const one = async (q) => (await db.query(q)).rows[0];
    const user = (await one("select id from auth.users")).id;
    await db.exec(
      "select set_config('request.jwt.claim.sub','" + user + "',false)",
    );
    const get = () => one("select * from tree_schedule");
    const save = async (p) => {
      let c = await get();
      await db.query("select save_tree_card($1,$2)", [
        c.organization_id,
        { id: c.id, revision: c.revision, ...p },
      ]);
    };
    await db.exec(
      "update tree_cards set entered=now()-interval '7 months';select lifecycle_tick()",
    );
    assert.equal((await get()).lane, "warm");
    await save({ clock: "pause", days: 1 });
    await db.exec(
      "update tree_cards set entered=now()-interval '5 days';select lifecycle_tick()",
    );
    assert.equal((await get()).suggestion, null);
    await save({ clock: "resume" });
    await db.exec("select lifecycle_tick()");
    assert.equal((await get()).suggestion, "hot");
    await save({ lane: "hot" });
    await assert.rejects(
      save({ pipeline: "Deals", lane: "new", owners: [user] }),
      /Prospect/,
    );
    await assert.rejects(
      save({ pipeline: "Prospects", lane: "qualified" }),
      /partner/,
    );
    await assert.rejects(
      save({
        pipeline: "Prospects",
        lane: "qualified",
        owners: [crypto.randomUUID()],
      }),
      /member/,
    );
    await save({ pipeline: "Prospects", lane: "qualified", owners: [user] });
    await save({ pipeline: "Deals", lane: "new", title: "Demo deal" });
    assert.deepEqual((await get()).owners, [user]);
    await save({ lane: "won" });
    assert.equal((await one("select stage from deals")).stage, "won");
    await assert.rejects(save({ revision: -1 }), /changed/);
    await db.exec(`update contacts set lead_status='cleaned',email='demo@example.org';
 insert into workflows(organization_id,name,enabled) select id,'Test',true from organizations;
 insert into workflow_steps(organization_id,workflow_id,kind,step_order) select organization_id,id,'task',1 from workflows;`);
    const launch = () =>
      db.exec(
        "select tree_launch(c.organization_id,c.id,c.revision,w.id) from tree_cards c join workflows w using(organization_id)",
      );
    await launch();
    await assert.rejects(launch(), /Check cleaning/);
    await save({ decision: "unsubscribe" });
    assert.equal(
      (await one("select status from workflow_enrollments")).status,
      "stopped",
    );
    await db.exec(`insert into tree_lanes(organization_id,pipeline,id,label,enabled,steps)
 select id,'Campaign · Demo','start','Start',true,'[{"id":"a","days":0,"type":"task","when":"always","title":"Campaign test"}]'::jsonb from organizations;
 select save_tree_card(organization_id,jsonb_build_object('contact_id',id,'pipeline','Campaign · Demo','lane','start')) from contacts;
 select lifecycle_tick();select lifecycle_tick();`);
    assert.equal(
      (
        await one(
          "select count(*)::int as qty from tasks where title='Campaign test'",
        )
      ).qty,
      1,
    );
    const outsider = crypto.randomUUID();
    await db.exec(
      "insert into organizations(name) values('Second');insert into organization_members select id,'" +
        outsider +
        "','member' from organizations where name='Second';select set_config('request.jwt.claim.sub','" +
        outsider +
        "',false)",
    );
    await assert.rejects(save({ clock: "pause" }), /access/);
    assert.equal(
      (
        await one(
          "select count(*)::int as qty from tree_team((select id from organizations where name='Demo'))",
        )
      ).qty,
      0,
    );
    await db.exec("set role authenticated");
    assert.equal(
      (await one("select count(*)::int as qty from tree_cards")).qty,
      0,
    );
  } finally {
    await db.close();
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { seedSchema } from "./schema-fixture.mjs";
test("Network, referral exit, Client promotion and investment references", async () => {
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
    await db.exec(
      readFileSync("supabase/migrations/202612290001_stages.sql", "utf8"),
    );
    await db.exec("insert into organizations(name) values('New')");
    const { organization_id: o, contact_id: a } = await one(
      "select * from tree_cards",
    );
    const person = async () =>
      (
        await one(
          "insert into contacts(organization_id,first_name) values('" +
            o +
            "','Other') returning id",
        )
      ).id;
    const b = await person(),
      d = await person();
    const card = async (id) =>
      one("select * from tree_cards where contact_id='" + id + "'");
    const save = async (id, p) => {
      let c = await card(id);
      await db.query("select save_tree_card($1,$2)", [
        o,
        JSON.stringify({
          id: c?.id,
          revision: c?.revision,
          contact_id: id,
          ...p,
        }),
      ]);
    };
    await save(b, { pipeline: "Network", lane: "active" });
    await save(a, { lane: "hot" });
    await save(a, {
      pipeline: "Prospects",
      lane: "proposal_sent",
      owners: [user],
    });
    for (let k of ["through", "to"])
      await db.query("select link_contact($1,$2,$3,$4,$5)", [
        o,
        a,
        b,
        k,
        (await card(a)).revision,
      ]);
    assert.equal((await card(a)).lane, "referred");
    assert.ok((await card(a)).paused_at);
    await assert.rejects(save(a, { lane: "hot", pipeline: "Clients" }));
    await save(d, { pipeline: "Leads", lane: "hot" });
    await save(d, { pipeline: "Prospects", lane: "qualified", owners: [user] });
    await save(d, { pipeline: "Clients", lane: "on_pause" });
    assert.ok((await card(d)).paused_at);
    assert.deepEqual((await card(d)).owners, [user]);
    await save(d, { pipeline: "Clients", lane: "active", clock: "resume" });
    await save(d, { pipeline: "Clients", lane: "active" });
    await save(b, { pipeline: "Investors", lane: "identified", id: undefined });
    const inv = await one(
      "select * from tree_cards where pipeline='Investors'",
    );
    await assert.rejects(
      save(b, { id: inv.id, revision: inv.revision, lane: "committed" }),
      /Investment in/,
    );
    await db.query("select link_contact($1,$2,$3,$4,$5)", [
      o,
      b,
      d,
      "investment",
      inv.revision,
    ]);
    await save(b, { id: inv.id, revision: inv.revision, lane: "committed" });
    await db.query(
      "insert into activities(organization_id,contact_id,kind,description) values($1,$2,'contact_deleted','Removed')",
      [o, d],
    );
    assert.ok((await card(d)).paused_at);
  } finally {
    await db.close();
  }
});

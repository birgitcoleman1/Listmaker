import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
import { seedSchema } from "./schema-fixture.mjs";
import test from "node:test";
test("Approved imports are atomic, isolated and replay-safe", async () => {
  const db = new PGlite();
  const uid = crypto.randomUUID(),
    org = crypto.randomUUID();
  await seedSchema(db);
  await db.exec(`set request.jwt.claim.sub='${uid}';
alter table contacts add column lead_status text,add column quarantined_at timestamptz;
insert into organizations(id,name) values ('${org}','Test');insert into organization_members values ('${org}','${uid}','owner');`);
  for (const file of [
    "202611070001_workflow_execution",
    "202611070002_spreadsheet_fields",
  ])
    await db.exec(
      fs.readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
    );
  const migration = fs.readFileSync(
    "supabase/migrations/202612180001_listcleaner.sql",
    "utf8",
  );
  await db.exec(migration);
  await db.exec(migration);
  const shared = fs.readFileSync(
    "supabase/migrations/202612180002_listcleaner_shared_email.sql",
    "utf8",
  );
  await db.exec(shared);
  await db.exec(shared);
  await db.exec("set role authenticated");
  const r = {
    id: "a",
    type: "Contact",
    company: "A + B",
    first_name: "Test",
    email: "test@example.org",
    events: "Test 2026",
    history: "met",
    task: "Call",
    createTask: true,
    deal: "Proposal",
    createDeal: true,
    approved: true,
  };
  const rows = [
    r,
    {
      ...r,
      id: "b",
      link: "a",
      events: "Test 2026;Second",
      createTask: false,
      createDeal: false,
    },
    { type: "Company", company: "Solo", id: "c", approved: true },
  ];
  const send = async (rows, o = org) =>
    (
      await db.query("select import_listcleaner($1,$2) as result", [
        o,
        JSON.stringify(rows),
      ])
    ).rows[0].result;
  assert.equal((await send(rows)).imported, 3);
  assert.equal((await send(rows)).skipped, 3);
  await assert.rejects(send(rows, crypto.randomUUID()), /Workspace/);
  await assert.rejects(
    send([
      { ...r, id: "d", email: "other@example.org" },
      { ...r, id: "e", approved: false },
    ]),
    /approval/,
  );
  for (const [t, n] of Object.entries({
    contacts: 1,
    companies: 2,
    activities: 2,
    events: 2,
    contact_events: 2,
    tasks: 1,
    deals: 1,
    cleaner_records: 3,
  }))
    assert.equal(
      (await db.query("select count(*)::int n from " + t)).rows[0].n,
      n,
      t,
    );
  const other = {
    ...r,
    id: "other",
    first_name: "Second",
    email: "TEST@example.org",
  };
  await assert.rejects(send([other]), /Email already exists/);
  await assert.rejects(
    send([{ ...other, separate: true, automatic: true }]),
    /Email already exists/,
  );
  const separate = { ...other, separate: true };
  assert.equal((await send([separate])).imported, 1);
  assert.equal((await send([separate])).skipped, 1);
  assert.deepEqual(
    (
      await db.query(
        "select first_name,email,additional_emails from contacts order by first_name",
      )
    ).rows,
    [
      {
        first_name: "Second",
        email: null,
        additional_emails: ["test@example.org"],
      },
      { first_name: "Test", email: "test@example.org", additional_emails: [] },
    ],
  );
  await db.exec(
    "reset role; update organization_members set role='viewer';set role authenticated",
  );
  await assert.rejects(send(rows), /Workspace/);
  console.log(
    "Migration, replay, rollback, permissions and associations passed",
  );
  await db.close();
});

import { analyzeBook } from "../src/cleaner.js";
import { planRun, executeRun } from "../src/autopilot.js";
import { readSpreadsheet } from "../src/import-model.js";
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
  const automaticSql = fs.readFileSync(
    "supabase/migrations/202612180003_listcleaner_auto_shared_email.sql",
    "utf8",
  );
  await db.exec("reset role");
  await db.exec(automaticSql);
  await db.exec(automaticSql);
  await db.exec("set role authenticated");
  const separate = { ...other, separate: true, automatic: true };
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
  // Simulate the earlier partial import, then process the same workbook twice.
  const file = process.env.LC_SPIRITS || "ListMaker_BS_Import.xlsx";
  const book = process.env.LC_SPIRITS
    ? await readSpreadsheet(fs.readFileSync(file), file, { emailLinks: true })
    : [
        {
          name: "BevNet+25",
          matrix: [
            ["Company", "People", "Email", "Follow Ups"],
            ...Array(8).fill([]),
            [
              "Demo",
              "Alex & June Smith",
              "june@example.org, alex@example.org",
              "Follow UP Needed",
            ],
          ],
        },
      ];
  const pair = analyzeBook(book, file).filter(
    (x) => x.sheet === "BevNet+25" && x.row === 10,
  );
  assert.equal(pair.length, 2);
  const plan = planRun(pair, [], [], "BeyondSpirits");
  assert.ok(plan.every((x) => x.automatic && x.task === "Follow UP Needed"));
  const write = async (group) => ({ data: await send(group) });
  assert.equal((await executeRun([plan[1]], write)).imported, 1);
  const retry = async () => {
    const existing = (
      await db.query("select id,first_name,last_name,email from contacts")
    ).rows;
    return executeRun(planRun(pair, existing, [], "BeyondSpirits"), write);
  };
  assert.deepEqual(await retry(), { imported: 1, skipped: 1 });
  assert.deepEqual(await retry(), { imported: 0, skipped: 2 });
  const result = (
    await db.query(
      "select c.first_name,c.last_name,c.email from contacts c join companies f on c.company_id=f.id join contact_events ce on ce.contact_id=c.id join events e on e.id=ce.event_id where f.name=$1 and e.name='BevNet 2025'",
      [pair[0].company],
    )
  ).rows;
  assert.equal(result.length, 2);
  assert.ok(
    result.every((x) => x.last_name && x.last_name === pair[1].last_name),
  );
  assert.ok(
    result.every((x) => x.email.split("@")[0] === x.first_name.toLowerCase()),
  );
  if (process.env.LC_SPIRITS) {
    const partial = analyzeBook(book, file).filter(
      (r) => r.sheet === "BevNet+26" && r.row === 9,
    );
    assert.equal(partial.length, 3);
    const runPartial = () =>
      executeRun(planRun(partial, [], [], "BeyondSpirits"), write);
    assert.deepEqual(await runPartial(), { imported: 3, skipped: 0 });
    assert.deepEqual(await runPartial(), { imported: 0, skipped: 3 });
    const people = (
      await db.query(
        "select c.first_name,c.email from contacts c join companies f on f.id=c.company_id join contact_events ce on ce.contact_id=c.id join events e on e.id=ce.event_id where f.name=$1 and e.name='BevNet 2026'",
        [partial[0].company],
      )
    ).rows;
    assert.equal(people.length, 3);
    assert.deepEqual(
      partial.map(
        (p) => people.find((x) => x.first_name === p.first_name)?.email,
      ),
      [partial[0].emailCandidates[0], null, partial[0].emailCandidates[1]],
    );
    const shortened = analyzeBook(book, file).filter(
      (r) => r.sheet === "BevNet+26" && r.row === 3,
    );
    assert.equal(shortened.length, 2);
    assert.ok(
      shortened.every(
        (r) =>
          r.email &&
          r.first_name.toLowerCase().startsWith(r.email.split("@")[0]) &&
          r.task === "Pending" &&
          r.location === "LA",
      ),
    );
    const runShort = async () =>
      executeRun(
        planRun(
          shortened,
          (await db.query("select * from contacts")).rows,
          [],
          "BeyondSpirits",
        ),
        write,
      );
    assert.deepEqual(await runShort(), { imported: 2, skipped: 0 });
    assert.deepEqual(await runShort(), { imported: 0, skipped: 2 });
    const reversed = analyzeBook(book, file).filter(
      (x) => x.sheet === "BevNet+25" && x.row === 14,
    );
    assert.equal(reversed.length, 2);
    assert.ok(
      reversed.every(
        (r) => r.task === "6Mo Follow UP" && r.company.endsWith("!"),
      ),
    );
    const runReversed = async () =>
      executeRun(
        planRun(
          reversed,
          (await db.query("select * from contacts")).rows,
          [],
          "BeyondSpirits",
        ),
        write,
      );
    assert.deepEqual(await runReversed(), { imported: 2, skipped: 0 });
    assert.deepEqual(await runReversed(), { imported: 0, skipped: 2 });
    const linked = (
      await db.query(
        "select c.first_name,c.last_name,c.email,c.company_id from contacts c join companies f on f.id=c.company_id join contact_events ce on ce.contact_id=c.id join events e on ce.event_id=e.id where f.name=$1 and e.name='BevNet 2025'",
        [reversed[0].company],
      )
    ).rows;
    assert.equal(linked.length, 2);
    assert.equal(linked[0].company_id, linked[1].company_id);
    assert.ok(
      linked.every(
        (r) =>
          r.last_name && r.email.split("@")[0] === r.first_name.toLowerCase(),
      ),
    );
    const group = analyzeBook(book, file).filter(
      (x) => x.sheet === "BevNet+25" && x.row === 13,
    );
    assert.equal(group.length, 3);
    assert.ok(
      group.every(
        (r) => r.task === "Follow UP Needed" && r.events === "BevNet 2025",
      ),
    );
    const runGroup = async () =>
      executeRun(
        planRun(
          group,
          (await db.query("select * from contacts")).rows,
          [],
          "BeyondSpirits",
        ),
        write,
      );
    assert.deepEqual(await runGroup(), { imported: 3, skipped: 0 });
    assert.deepEqual(await runGroup(), { imported: 0, skipped: 3 });
    const saved = (
      await db.query(
        "select first_name,last_name,email from contacts join companies on companies.id=contacts.company_id where companies.name=$1",
        [group[0].company],
      )
    ).rows;
    assert.equal(saved.length, 3);
    assert.ok(
      saved.every((r) => r.email.split("@")[0] === r.first_name.toLowerCase()),
    );
    assert.equal(saved.filter((r) => r.last_name === "").length, 2);
  }
  await db.exec(
    "reset role; update organization_members set role='viewer';set role authenticated",
  );
  await assert.rejects(send(rows), /Workspace/);
  console.log(
    "Migration, replay, rollback, permissions and associations passed",
  );
  await db.close();
});

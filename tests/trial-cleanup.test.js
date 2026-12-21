import { PGlite } from "@electric-sql/pglite";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { seedSchema } from "./schema-fixture.mjs";
test("Trial cleanup previews only, protects edited and unrelated contacts, archives deletes, and allows reimport", async () => {
  const db = new PGlite();
  try {
    await seedSchema(db);
    const org = crypto.randomUUID(),
      uid = crypto.randomUUID();
    await db.exec(`set request.jwt.claim.sub='${uid}';
alter table contacts add column lead_status text default 'imported',add column quarantined_at timestamptz;
insert into organizations(id,name) values ('${org}','Demo');insert into organization_members values ('${org}','${uid}','owner');`);
    for (const file of [
      "202611070002_spreadsheet_fields",
      "202612180001_listcleaner",
    ])
      await db.exec(
        fs.readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
      );
    const source = fs.readFileSync(
      "supabase/maintenance/trial-import-cleanup.sql",
      "utf8",
    );
    const send = (rows) =>
      db.query("select import_listcleaner($1,$2)", [org, JSON.stringify(rows)]);
    const row = {
      id: "a",
      type: "Contact",
      first_name: "Test",
      company: "Demo",
      events: "Expo",
      file: "trial.xlsx",
      history: "met",
      task: "call",
      deal: "test",
      createTask: true,
      createDeal: true,
      approved: true,
    };
    await send([
      row,
      {
        ...row,
        id: "b",
        first_name: "Edited",
        company: "Keep",
        events: "Other",
      },
      {
        ...row,
        id: "c",
        first_name: "Released",
        company: "New",
        events: "New",
        parkingRelease: "batch",
      },
    ]);
    await db.exec(
      "update contacts set phone='changed' where first_name='Edited'",
    );
    const preview = (await db.exec(source)).at(-1).rows[0];
    assert.equal(preview.mode, "PREVIEW ONLY");
    assert.equal(Number(preview.contacts_to_remove), 1);
    assert.equal(Number(preview.protected_records), 1);
    assert.equal((await db.query("select * from contacts")).rows.length, 3);
    await db.exec(
      source.replace(
        "array[]::text[]",
        "array['" + preview.trial_code + "']::text[]",
      ),
    );
    assert.deepEqual(
      (
        await db.query("select first_name from contacts order by first_name")
      ).rows.map((r) => r.first_name),
      ["Edited", "Released"],
    );
    for (const table of [
      "companies",
      "events",
      "tasks",
      "deals",
      "activities",
      "contact_events",
      "cleaner_records",
    ])
      assert.equal(
        (await db.query("select * from " + table)).rows.length,
        2,
        table,
      );
    assert.equal(
      (await db.query("select * from listcleaner_recovery.deleted_rows")).rows
        .length,
      8,
    );
    const legacy = fs.readFileSync(
      "supabase/migrations/202611080001_import_mail.sql",
      "utf8",
    );
    await db.exec(
      "create function public.is_org_writer(uuid) returns boolean language sql as $$select true$$;" +
        legacy.slice(
          legacy.indexOf("alter table public.import_records"),
          legacy.indexOf("revoke all on function public.import_contacts"),
        ),
    );
    await db.query(
      "select import_contacts($1,$2,'test.csv','Leads','skip',$3)",
      [
        org,
        crypto.randomUUID(),
        JSON.stringify([
          { rowNumber: 2, data: { first_name: "Legacy", company: "Old firm" } },
        ]),
      ],
    );
    const regular = (await db.exec(source))
      .at(-1)
      .rows.find((r) => r.filename === "test.csv");
    assert.equal(Number(regular.contacts_to_remove), 1);
    await db.exec(
      source.replace(
        "array[]::text[]",
        "array['" + regular.trial_code + "']::text[]",
      ),
    );
    assert.equal(
      (await db.query("select * from import_records")).rows.length,
      0,
    );
    await send([row]);
    assert.equal((await db.query("select * from contacts")).rows.length, 3);
  } finally {
    await db.close();
  }
});

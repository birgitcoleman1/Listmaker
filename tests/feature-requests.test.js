import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { seedSchema } from "./schema-fixture.mjs";
import { listmakerRoute, listmakerPath } from "../src/lm-routes.js";

test("Feature Requests route", () => {
  assert.deepEqual(listmakerRoute("/lm/feature-requests"), {
    page: "Feature Requests",
  });
  assert.equal(listmakerPath("Feature Requests"), "/lm/feature-requests");
});
test("Feature requests enforce admin membership, tenant isolation, allowed states and deletion", async () => {
  const db = new PGlite();
  try {
    await seedSchema(db);
    const sql = readFileSync(
      "supabase/migrations/202612210002_feature_requests.sql",
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);
    const [a, b, owner, admin, member, viewer] = Array.from({ length: 6 }, () =>
      crypto.randomUUID(),
    );
    await db.exec(`insert into organizations(id,name) values ('${a}','First'),('${b}','Second');
 insert into organization_members values ('${a}','${owner}','owner'),('${a}','${admin}','admin'),('${a}','${member}','member'),('${a}','${viewer}','viewer'),('${b}','${member}','owner');set role authenticated`);
    const as = (id) => db.exec(`set request.jwt.claim.sub='${id}'`);
    const create = (org) =>
      db.query(
        "insert into feature_requests(organization_id,headline,description,bundle) values ($1,'Quick review','Reduce clicks','June') returning *",
        [org],
      );
    await as(owner);
    const r = (await create(a)).rows[0];
    assert.equal(r.status, "Noted");
    assert.equal(r.created_by, owner);
    await assert.rejects(create(b));
    for (const u of [member, viewer]) {
      await as(u);
      await assert.rejects(create(a));
      assert.equal(
        (await db.query("select * from feature_requests")).rows.length,
        0,
      );
      assert.equal(
        (
          await db.query(
            "update feature_requests set status='Deployed' returning id",
          )
        ).rows.length,
        0,
      );
      assert.equal(
        (await db.query("delete from feature_requests returning id")).rows
          .length,
        0,
      );
    }
    await as(admin);
    await create(a);
    await assert.rejects(
      db.query("update feature_requests set status='invalid'"),
    );
    await assert.rejects(
      db.query("update feature_requests set organization_id=$1", [b]),
    );
    for (const stage of ["Working on", "Deployed"])
      assert.equal(
        (
          await db.query(
            "update feature_requests set status=$1 where bundle='June' returning id",
            [stage],
          )
        ).rows.length,
        2,
      );
    assert.equal(
      (
        await db.query(
          "delete from feature_requests where id=$1 returning id",
          [r.id],
        )
      ).rows.length,
      1,
    );
  } finally {
    await db.close();
  }
});

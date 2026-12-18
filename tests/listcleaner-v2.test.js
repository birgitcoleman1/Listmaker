import { planRun, executeRun } from "../src/autopilot.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSpreadsheet } from "../src/import-model.js";
import {
  analyzeBook,
  matchRows,
  eventsFor,
  cleanLeads,
} from "../src/cleaner.js";

test("Changing headers, adjacent tables, shared mail, roles and brands", () => {
  const rows = analyzeBook(
    [
      {
        name: "BevNet+26",
        matrix: [
          ["Company", "People", "Email", "", "Company", "Name"],
          [
            "X + Y",
            "Ann Rose & Joe West",
            "joe@example.org",
            "",
            "A & B",
            "Alice Smith, CEO",
          ],
          ["Name", "Company"],
          ["Ada Jones", "Brand A / Brand B"],
        ],
      },
    ],
    "demo",
  );
  assert.deepEqual(
    rows.map((r) => r.first_name),
    ["Ann", "Joe", "Alice", "Ada"],
  );
  assert.deepEqual(
    rows.map((r) => r.company),
    ["X + Y", "X + Y", "A & B", "Brand A / Brand B"],
  );
  assert.equal(rows[0].email, "");
  assert.equal(rows[1].email, "joe@example.org");
  assert.equal(rows[2].job_title, "CEO");
  assert.equal(rows[3].row, 4);
  assert.ok(rows.every((r) => r.events === "BevNet 2026" && !r.approved));
});
test("Cross-sheet matches and CRM matches preserve distinct source rows", () => {
  const rows = analyzeBook(
    ["Partners", "MiscLeads"].map((name) => ({
      name,
      matrix: [
        ["Company", "People", "Email"],
        ["Test", "Ann Rose", "ANN@example.org"],
      ],
    })),
    "demo",
  );
  const matched = matchRows(rows, [
    { id: "existing", email: "ann@example.org" },
  ]);
  assert.equal(matched[0].matches[0].id, "existing");
  assert.equal(matched[1].matches.length, 2);
  assert.equal(matched[1].matches[1].sheet, "Partners");
  assert.deepEqual(eventsFor("ExpoWest26+27"), [
    "Expo West 2026",
    "Expo West 2027",
  ]);
});
for (const [variable, count] of [
  ["LC_SPIRITS", 8],
  ["LC_CLIENTS", 57],
]) {
  test(
    variable + " private workbook",
    { skip: !process.env[variable] },
    async () => {
      const path = process.env[variable],
        file = path.split("/").pop();
      const book = await readSpreadsheet(readFileSync(path), file, {
        emailLinks: true,
      });
      assert.equal(book.length, count);
      const rows = matchRows(analyzeBook(book, file), []);
      assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
      assert.ok(rows.every((r) => !r.approved && r.original.some(Boolean)));
      assert.ok(rows.some((r) => r.matches.length));
      assert.ok(
        rows
          .filter((r) => r.sheet === "Log")
          .every((r) => r.type === "Excluded"),
      );
      const workspace = count === 8 ? "BeyondSpirits" : "BeyondBrands";
      const plan = planRun(rows, [], [], workspace);
      assert.ok(
        new Set(rows.flatMap((r) => r.emailCandidates)).size >=
          (count === 8 ? 452 : 2277),
      );
      const done = await executeRun(plan, async (batch) => {
        assert.ok(
          batch.every(
            (r) =>
              r.approved &&
              r.automatic &&
              r.workspace === workspace &&
              ["Contact", "Company"].includes(r.type),
          ),
        );
        return { data: { imported: batch.length, skipped: 0 } };
      });
      assert.ok(done.imported > 100);
      assert.ok(plan.every((r) => r.done || r.why || r.type === "Excluded"));
      console.log("Automatic records", done.imported);
      const partial = plan.filter(
        (r) =>
          r.sheet === (count === 8 ? "BevNet+26" : "BevNet+") &&
          r.row === (count === 8 ? 9 : 323),
      );
      assert.equal(partial.length, 3);
      assert.ok(partial.every((r) => r.automatic));
      assert.deepEqual(
        partial.map((r) => r.email),
        [partial[0].emailCandidates[0], "", partial[0].emailCandidates[1]],
      );
      const coworkers = rows.filter(
        (r) =>
          r.sheet === (count === 8 ? "BevNet+25" : "BevNet+") &&
          r.row === (count === 8 ? 13 : 134),
      );
      assert.equal(coworkers.length, 3);
      assert.ok(coworkers.slice(1).every((r) => r.fromEmail && !r.last_name));
      if (count === 8) {
        assert.deepEqual(
          [
            ...new Set(
              rows.filter((r) => r.kind === "Conference").map((r) => r.events),
            ),
          ].sort(),
          [
            "BCB 2026",
            "BevNet 2025",
            "BevNet 2026",
            "Top Shelf 2025",
            "Top Shelf 2026",
          ],
        );
        assert.ok(
          rows.some(
            (r) => r.sheet === "Partners" && r.events === "BevNet 2026",
          ),
        );
        assert.ok(
          rows.some((r) => r.events === "BevNet Taste Radio SF meetup"),
        );
        assert.ok(rows.some((r) => r.sheet === "BCB26" && r.task && r.history));
        assert.ok(rows.every((r) => r.workspace === "BeyondSpirits"));
      } else {
        assert.ok(
          rows.some((r) => r.sheet === "Lukas") &&
            rows
              .filter((r) => r.sheet === "Lukas")
              .every((r) => r.type === "Excluded"),
        );
        assert.ok(
          rows.some(
            (r) => r.sheet === "ExpoWest26+27" && r.editions && !r.events,
          ),
        );
        assert.ok(rows.some((r) => r.sheet === "PaulRatner" && r.column === 9));
        for (const type of ["Company", "Event", "Lost & Found", "Contact"])
          assert.ok(rows.some((r) => r.type === type));
        assert.ok(
          rows.some((r) => r.relationship) &&
            rows.some((r) => r.history) &&
            rows.some((r) => r.deal),
        );
      }
      console.log(
        count,
        "sheets",
        Object.entries(Object.groupBy(rows, (r) => r.type)).map(([k, v]) => [
          k,
          v.length,
        ]),
      );
    },
  );
}
test("Same email never merges distinct source entries, even for identical names", () => {
  const rows = analyzeBook(
    [
      {
        name: "BCB26",
        matrix: [
          ["Company", "People", "Email"],
          ["Demo", "Jane Smith", "jane@demo.org"],
          ["Demo", "Jane Smith", "jane@demo.org"],
        ],
      },
    ],
    "ListMaker_BS_Import.xlsx",
  );
  assert.ok(
    planRun(rows, [], [], "BeyondSpirits").every((r) => r.automatic && !r.link),
  );
  assert.ok(!planRun(rows.slice(0, 1), [], [], "BeyondBrands")[0].automatic);
  const crm = {
    id: "known",
    first_name: "Jane",
    last_name: "Smith",
    email: "jane@demo.org",
  };
  for (const match of [
    crm,
    { ...crm, last_name: "Jones" },
    { ...crm, email: null, additional_emails: ["JANE@DEMO.ORG"] },
  ]) {
    const [r] = planRun(rows.slice(0, 1), [match], [], "BeyondSpirits");
    assert.ok(r.automatic && r.separate && !r.link);
  }
  assert.ok(
    !planRun(
      rows.slice(0, 1),
      [{ ...crm, email: "other@example.org" }],
      [],
      "BeyondSpirits",
    )[0].automatic,
  );
});
test("Batches continue past a row conflict and stop on a permission error", async () => {
  const rows = Array.from({ length: 205 }, (_, id) => ({
    id,
    automatic: true,
  }));
  const done = await executeRun(rows, async (batch) =>
    batch.some((r) => r.id === 12)
      ? { error: { code: "23505" } }
      : { data: { imported: batch.length, skipped: 0 } },
  );
  assert.equal(done.imported, 204);
  assert.ok(rows[12].why && !rows[12].done);
  await assert.rejects(
    executeRun([{ automatic: true }], async () => ({
      error: { code: "42501" },
    })),
    { code: "42501" },
  );
});
test("Extract email in notes, preserve indirect addresses and reject malformed domains", () => {
  const rows = analyzeBook(
    [
      {
        name: "Leads",
        matrix: [
          ["Company", "People", "Notes"],
          [
            "Example",
            "Mary Smith",
            "Met mary.smith@example.co.nz @Denver based",
          ],
          ["Demo", "John Jones", "via Alice <alice@example.org>"],
          ["Sample", "Jan Lee", "jan@lee@example.org"],
          [
            "Demo",
            "Jane Smith + Bob Jones",
            "b.jones@example.org; jsmith@example.org",
          ],
        ],
      },
    ],
    "demo",
  );
  assert.equal(rows[0].email, "mary.smith@example.co.nz");
  assert.deepEqual(rows[1].emailCandidates, ["alice@example.org"]);
  assert.equal(rows[1].email, "");
  assert.deepEqual(rows[2].emailCandidates, []);
  assert.equal(rows[3].email, "jsmith@example.org");
  assert.equal(rows[4].email, "b.jones@example.org");
});
test("Keep mailto recipients inside the right table and ignore link subject", async () => {
  const X = await import("xlsx");
  const book = X.utils.book_new(),
    sheet = X.utils.aoa_to_sheet([
      ["Company", "People", "Email", "Company", "People", "Email"],
      ["A", "Alice Smyth", "Write", "B", "Bob Jones", "bob@example.org"],
    ]);
  sheet.C2.l = {
    Target: "mailto:alice%2Bsales@example.net?subject=ask%20other@example.net",
  };
  X.utils.book_append_sheet(book, sheet, "Leads");
  const file = X.write(book, { type: "buffer", bookType: "xlsx" });
  const rows = analyzeBook(
    await readSpreadsheet(file, "demo.xlsx", { emailLinks: true }),
    "demo.xlsx",
  );
  assert.deepEqual(
    rows.map((r) => r.emailCandidates),
    [["alice+sales@example.net"], ["bob@example.org"]],
  );
  assert.equal(rows[0].email, "alice+sales@example.net");
  assert.equal(
    (await readSpreadsheet(file, "demo.xlsx"))[0].matrix[1][2],
    "Write",
  );
});
test("Two distinct personal inboxes qualify a split with a shared family name", () => {
  const parse = (emails) =>
    planRun(
      analyzeBook(
        [
          {
            name: "Partners",
            matrix: [
              ["Company", "People", "Email"],
              ["Demo", "Alex & June Smith", emails],
            ],
          },
        ],
        "demo",
      ),
      [],
      [],
      "BeyondSpirits",
    );
  const pair = parse("june@example.org, alex@example.org");
  assert.deepEqual(
    pair.map((r) => [r.first_name, r.last_name, r.email, r.automatic]),
    [
      ["Alex", "Smith", "alex@example.org", true],
      ["June", "Smith", "june@example.org", true],
    ],
  );
  assert.ok(
    parse("team@example.org").every(
      (r) => r.automatic && r.email === "team@example.org",
    ),
  );
  for (const emails of [
    "alex@example.org",
    "alex@example.org,office@example.org",
    "alex@example.org,alex@example.org",
  ])
    assert.ok(!parse(emails)[0].automatic);
});
test("Coworkers inherit company context only, with no family name, phone or title", () => {
  const parse = (emails) =>
    analyzeBook(
      [
        {
          name: "BevNet+25",
          matrix: [
            [
              "Company",
              "First Name",
              "Last Name",
              "Email",
              "Phone",
              "Title",
              "Follow Ups",
            ],
            [
              "Sample",
              "Alex",
              "Jones",
              emails,
              "12345",
              "CEO",
              "Follow UP Needed",
            ],
          ],
        },
      ],
      "demo",
    );
  const rows = parse("alex@sample.test, matt@sample.test or adam@sample.test");
  assert.deepEqual(
    rows.map((r) => [r.first_name, r.last_name, r.phone, r.job_title]),
    [
      ["Alex", "Jones", "12345", "CEO"],
      ["Matt", "", "", ""],
      ["Adam", "", "", ""],
    ],
  );
  assert.ok(
    planRun(rows, [], [], "BeyondSpirits").every(
      (r) =>
        r.automatic &&
        r.events === "BevNet 2025" &&
        r.task === "Follow UP Needed",
    ),
  );
  for (const other of [
    "sales@sample.test",
    "info@sample.test",
    "alex.jones@sample.test",
    "matt@elsewhere.test",
    "alex@sample.test",
    "alex+new@sample.test",
    "contact@sample.test",
    "ask bob@sample.test",
  ])
    assert.equal(parse("alex@sample.test, " + other).length, 1);
  assert.equal(parse("alex@gmail.com, matt@gmail.com").length, 1);
});
test("Punctuated brands and shuffled personal addresses preserve each identity", () => {
  const names = ["Anna West", "Ben Bell", "Casey Fox"];
  const emails = ["anna@demo.test", "bbell@demo.test", "casey.fox@demo.test"];
  for (const company of ["Up!", "A&B!", "One + Two", "Wow! Foods"]) {
    for (const order of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]) {
      const rows = analyzeBook(
        [
          {
            name: "BevNet+25",
            matrix: [
              ["Company", "People", "Email"],
              [
                company,
                names.join(" + "),
                order.map((i) => emails[i]).join(", "),
              ],
            ],
          },
        ],
        "demo",
      );
      assert.deepEqual(
        rows.map((r) => r.email),
        emails,
      );
      assert.ok(
        planRun(rows, [], [], "BeyondSpirits").every(
          (r) => r.automatic && r.company === company,
        ),
      );
    }
  }
});
test("Inline email labels do not drop a second person or assign their inbox to the first", () => {
  const rows = analyzeBook(
    [
      {
        name: "Partners",
        matrix: [
          ["Company", "People"],
          ["Demo!", "Anna West + Ben Bell: ben@demo.test"],
        ],
      },
    ],
    "demo",
  );
  assert.deepEqual(
    rows.map((r) => [r.first_name, r.last_name, r.email]),
    [
      ["Anna", "West", ""],
      ["Ben", "Bell", "ben@demo.test"],
    ],
  );
  const plan = planRun(rows, [], [], "BeyondBrands");
  assert.ok(plan[0].automatic && !plan[0].email && plan[1].automatic);
});
test("Shortened first names match uniquely regardless of order and ties stay unresolved", () => {
  const plan = (people) =>
    planRun(
      analyzeBook(
        [
          {
            name: "Partners",
            matrix: [
              ["Company", "People", "Email"],
              ["Demo", people, "steph@example.org, jake@example.org"],
            ],
          },
        ],
        "demo",
      ),
      [],
      [],
      "BeyondSpirits",
    );
  const pair = plan("Jake Jones, Stephanie Smith");
  assert.deepEqual(
    pair.map((r) => r.email),
    ["jake@example.org", "steph@example.org"],
  );
  assert.ok(pair.every((r) => r.automatic));
  const mixed = plan("Stephanie Smith + Stephen Lane + Jake Jones");
  assert.ok(mixed[2].automatic);
  assert.ok(mixed.slice(0, 2).every((r) => !r.automatic && !r.email));
});

test("One clean export row per processed lead even with a shared inbox", async () => {
  const rows = analyzeBook(
    [
      {
        name: "Partners",
        matrix: [
          ["Company", "People", "Email"],
          ["Sample", "Anna West + Ben Jones", "team@sample.org"],
          ["Sample", "Unknown", ""],
        ],
      },
    ],
    "demo",
  );
  const plan = planRun(rows, [], [], "BeyondBrands");
  await executeRun(plan, async (group) => ({
    data: { imported: group.length, skipped: 0 },
  }));
  assert.deepEqual(
    cleanLeads(plan).map((r) => [r.first_name, r.email]),
    [
      ["Anna", "team@sample.org"],
      ["Ben", "team@sample.org"],
    ],
  );
});
test("Sparse address lists use unique suffixes and leave gaps in any position", () => {
  const parse = (people) =>
    planRun(
      analyzeBook(
        [
          {
            name: "Leads",
            matrix: [
              ["Company", "People", "Email"],
              ["Sample", people, "lily@example.org, djmatts@example.org"],
            ],
          },
        ],
        "demo",
      ),
      [],
      [],
      "BeyondBrands",
    );
  for (const people of [
    "Sage Hall, Matthew Stone, Lily Bell",
    "Lily Bell + Sage Hall + Matthew Stone",
    "Matthew Stone & Lily Bell & Sage Hall",
  ]) {
    const group = parse(people);
    assert.equal(group.length, 3);
    assert.ok(group.every((r) => r.automatic));
    assert.deepEqual(
      Object.fromEntries(group.map((r) => [r.first_name, r.email])),
      { Sage: "", Matthew: "djmatts@example.org", Lily: "lily@example.org" },
    );
  }
  const ambiguous = parse("Matthew Stone, Matt Smith, Lily Bell");
  assert.ok(ambiguous.slice(0, 2).every((r) => !r.email && !r.automatic));
  assert.ok(ambiguous[2].automatic);
});

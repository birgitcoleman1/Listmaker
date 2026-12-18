import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readSpreadsheet } from "../src/import-model.js";
import { analyzeBook, matchRows, eventsFor } from "../src/cleaner.js";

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
      const book = await readSpreadsheet(readFileSync(path), file);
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

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as X from "xlsx";
import { readGoogle, sheetLink, googleBook } from "../src/google-sheet.js";
import { sheetExport } from "../netlify/functions/sheet-export.mjs";
import { analyzeBook } from "../src/cleaner.js";
const id = "abcdefghi_123456789";
const link =
  "https://docs.google.com/spreadsheets/d/" + id + "/edit?usp=sharing#gid=5";
const db = {
  auth: {
    getSession: async () => ({
      data: { session: { access_token: "session" } },
    }),
  },
};
test("Link parsing uses a stable sheet ID and ignores tab selection", () => {
  assert.equal(sheetLink(link).id, id);
  assert.equal(sheetLink(link.replace("/d/", "/u/0/d/")).id, id);
  for (const invalid of [
    link.replace("https", "http"),
    link.replace("com", "com.invalid"),
    link.replace("com", "com@invalid.example"),
    "abc",
  ])
    assert.throws(() => sheetLink(invalid));
});
test("Private Sheets reads formatted cells and mailto links directly from Google", async () => {
  const { book } = await readGoogle(
    link,
    "org",
    null,
    true,
    async (url, options) => {
      assert.ok(
        url.startsWith(
          "https://sheets.googleapis.com/v4/spreadsheets/" + id + "?",
        ),
      );
      assert.equal(options.headers.Authorization, "Bearer private");
      return Response.json({
        sheets: [
          {
            properties: { title: "Partners" },
            data: [
              {
                rowData: [
                  {
                    values: [
                      { formattedValue: "Company" },
                      { formattedValue: "People" },
                      { formattedValue: "Email" },
                    ],
                  },
                  {
                    values: [
                      { formattedValue: "Demo" },
                      { formattedValue: "June West" },
                      {
                        formattedValue: "Contact",
                        hyperlink: "mailto:june@example.org",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });
    },
    async () => "private",
  );
  assert.equal(analyzeBook(book, "demo")[0].email, "june@example.org");
  assert.throws(() =>
    googleBook({ sheets: [{ data: [{ startRow: 5021, rowData: [{}] }] }] }),
  );
});
test("Export rejects non-Google redirects, login HTML, oversized files and invalid IDs", async () => {
  for (const [res, status] of [
    [Response.redirect("https://example.org/"), 403],
    [new Response("<html>"), 403],
    [new Response("PK", { headers: { "content-length": "5000000" } }), 413],
  ]) {
    assert.equal(
      (await sheetExport({ id }, async () => res)).statusCode,
      status,
    );
  }
  assert.equal((await sheetExport({ id: "../wrong" })).statusCode, 400);
});
test("Link export runs both private fixtures through mocked Google transport", async () => {
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(
    wb,
    X.utils.aoa_to_sheet([
      ["Company", "People"],
      ["Test", "Jane Doe"],
    ]),
    "Partners",
  );
  for (const [path, n] of [
    [null, 1],
    [process.env.LC_SPIRITS, 8],
    [process.env.LC_CLIENTS, 57],
  ]) {
    if (path === undefined) continue;
    const bytes = path
      ? readFileSync(path)
      : X.write(wb, { type: "buffer", bookType: "xlsx" });
    const { book, name } = await readGoogle(
      link,
      "org",
      db,
      false,
      async (url, options) => {
        assert.equal(url, "/.netlify/functions/sheet-export");
        assert.equal(options.headers.Authorization, "Bearer session");
        const result = await sheetExport(
          JSON.parse(options.body),
          async (target, init) => {
            assert.equal(init.headers, undefined);
            assert.equal(target.hostname, "docs.google.com");
            assert.equal(target.searchParams.get("format"), "xlsx");
            return new Response(bytes);
          },
        );
        assert.equal(result.statusCode, 200);
        return new Response(Buffer.from(result.body, "base64"));
      },
    );
    assert.equal(book.length, n);
    assert.ok(analyzeBook(book, name).length);
  }
});

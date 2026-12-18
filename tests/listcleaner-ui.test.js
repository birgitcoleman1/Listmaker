import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import React from "react";
test("Requires workspace assignment and fresh approval after edits", async () => {
  const { window } = new JSDOM("<body/>");
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    confirm: () => true,
  });
  const { render, screen, fireEvent, cleanup } =
    await import("@testing-library/react");
  const out = new URL("../.qa/review.mjs", import.meta.url);
  await build({
    entryPoints: ["src/WorkbookReview.jsx"],
    outfile: out.pathname,
    platform: "node",
    format: "esm",
    bundle: true,
    packages: "external",
  });
  const { default: Review } = await import(out.href);
  let call;
  const db = {
    rpc: async (fn, args) => {
      call = { fn, args };
      return { data: { imported: 1, skipped: 0 } };
    },
  };
  render(
    React.createElement(Review, { db, org: "org", workspace: "BeyondBrands" }),
  );
  fireEvent.change(screen.getByLabelText("Choose workbook"), {
    target: {
      files: [
        {
          name: "ListMaker_BS_Import.csv",
          arrayBuffer: async () =>
            new TextEncoder().encode(
              "Company,People,Email\nDemo,Jane Smith,jane@example.org",
            ).buffer,
        },
      ],
    },
  });
  fireEvent.click(screen.getByText("Start ListCleaner"));
  const box = await screen.findByLabelText("Approve record");
  assert.ok(box.disabled);
  fireEvent.click(screen.getByText("Assign to BeyondBrands"));
  fireEvent.click(box);
  assert.ok(box.checked);
  fireEvent.change(screen.getByLabelText("first name"), {
    target: { value: "Janet" },
  });
  assert.ok(!box.checked);
  assert.equal(call, undefined);
  fireEvent.click(box);
  fireEvent.click(screen.getByText("Import approved (1)"));
  await screen.findByText(/1 imported/);
  assert.equal(call.fn, "import_listcleaner");
  assert.equal(call.args.p_rows[0].first_name, "Janet");
  call = undefined;
  fireEvent.change(screen.getByLabelText("Choose workbook"), {
    target: {
      files: [
        {
          name: "demo.csv",
          arrayBuffer: async () =>
            new TextEncoder().encode(
              "Company,People,Email\nDemo,Alice Jones,alice@example.org\nDemo,Joe,",
            ).buffer,
        },
      ],
    },
  });
  fireEvent.click(screen.getByText("Start ListCleaner"));
  await screen.findByText(/need your attention/);
  assert.equal(call.args.p_rows.length, 1);
  assert.equal(call.args.p_rows[0].first_name, "Alice");
  assert.equal(screen.queryByText(/Alice Jones/), null);
  assert.equal(screen.getAllByLabelText("Approve record").length, 1);
  fireEvent.change(screen.getByLabelText("Choose workbook"), {
    target: {
      files: [
        {
          name: "shared.csv",
          arrayBuffer: async () =>
            new TextEncoder().encode(
              "Company,People,Email\nDemo,Alice Jones,team@example.org\nDemo,Bob Reed,TEAM@example.org",
            ).buffer,
        },
      ],
    },
  });
  fireEvent.click(screen.getByText("Start ListCleaner"));
  const decision = await screen.findByLabelText(/Match decision/);
  const boxes = screen.getAllByLabelText("Approve record");
  assert.ok(boxes[1].disabled);
  fireEvent.click(boxes[0]);
  fireEvent.change(decision, { target: { value: "new" } });
  assert.ok(boxes[1].checked);
  fireEvent.click(screen.getByText("Import approved (2)"));
  assert.equal(call.args.p_rows[1].separate, true);
  assert.equal(call.args.p_rows[1].email, "team@example.org");
  cleanup();
});

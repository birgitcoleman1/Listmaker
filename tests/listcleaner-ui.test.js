import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { build } from "esbuild";
import React from "react";
test("Cleaning, editing and reopening batches never writes before explicit transfer", async () => {
  const { window } = new JSDOM("<body/>");
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    Node: window.Node,
    confirm: () => true,
  });
  const { render, screen, fireEvent, cleanup, waitFor } =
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
  let call,
    fail = false;
  let enableReview=false;
  const db = {
    from: () => ({select:()=>({eq:()=>({
      limit:async()=>enableReview?{data:[]}:{error:{message:'Pending migration'}},
      order:()=>({range:async()=>({data:[]})})
    })})}),
    rpc: async (fn, args) => {
      call = { fn, args };
      if (fail) return { error: Error("offline") };
      return { data: { imported: args.p_rows.length, skipped: 0 } };
    },
  };
  const drafts = new Map();
  const storage = {
    list: async () => [...drafts.values()],
    save: async (b) => drafts.set(b.id, structuredClone(b)),
    remove: async (id) => drafts.delete(id),
  };
  const mount = () =>
    render(
      React.createElement(Review, {
        db,
        org: "org",
        workspace: "BeyondBrands",
        storage,
      }),
    );
  mount();
  const start = async () => {
    await waitFor(() =>
      assert.ok(!screen.getByText("Start ListCleaner").disabled),
    );
    fireEvent.click(screen.getByText("Start ListCleaner"));
  };
  const move = async (n) => {
    const button = await screen.findByText("Move to Listmaker (" + n + ")");
    await waitFor(() => assert.ok(!button.disabled));
    fireEvent.click(button);
  };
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
  await start();
  const box = await screen.findByLabelText("Approve record");
  assert.ok(box.disabled);
  fireEvent.click(screen.getByText("Assign to BeyondBrands"));
  fireEvent.click(box);
  fireEvent.click(screen.getByText("Ready (1)"));
  fireEvent.change(screen.getByLabelText("first name"), {
    target: { value: "Janet" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Needs review (1)" }));
  assert.equal(call, undefined);
  fireEvent.click(screen.getByLabelText("Approve record"));
  globalThis.confirm = () => false;
  await move(1);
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
  await start();
  await screen.findByText(/need your attention/);
  assert.equal(call, undefined);
  assert.equal(drafts.size, 1);
  const template = [...drafts.values()][0].items.find(
    (r) => r.first_name === "Alice",
  );
  assert.equal(template.approved,false);
  fireEvent.click(screen.getAllByLabelText("Approve record")[0]);
  fail = true;
  await move(1);
  await screen.findByText(/Transfer stopped/);
  assert.equal([...drafts.values()][0].items.length, 2);
  fail = false;
  await move(1);
  await screen.findByText(/1 imported/);
  assert.deepEqual(
    call.args.p_rows.map((r) => r.first_name),
    ["Alice"],
  );
  assert.deepEqual(
    [...drafts.values()][0].items.map((r) => r.first_name),
    ["Joe"],
  );
  call = undefined;
  cleanup();
  mount();
  await screen.findByText(/need your attention/);
  assert.equal(drafts.size, 1);
  assert.equal(call, undefined);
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
  await start();
  await screen.findByText(/need your attention/);
  for(const box of screen.getAllByLabelText("Approve record")){
   assert.equal(box.checked,false);
   fireEvent.click(box);
  }
  assert.equal(call, undefined);
  assert.equal(drafts.size, 2);
  await move(2);
  await screen.findByText(/2 imported/);
  assert.equal(drafts.size, 1);
  assert.equal(screen.queryByLabelText(/Match decision/), null);
  assert.equal(call.args.p_rows.length, 2);
  assert.ok(
    call.args.p_rows.every((r) => r.automatic && r.approved && !r.link),
  );
  assert.equal(call.args.p_rows[1].separate, true);
  assert.equal(call.args.p_rows[1].email, "team@example.org");
  cleanup();
  enableReview=true;
  mount();
  await screen.findByText(/need your attention/);
  fireEvent.change(screen.getByLabelText("Choose workbook"), {
    target: {files: [{name:"review.csv",arrayBuffer:async()=>new TextEncoder().encode(
      "Company,People,Email\nExample,Review Person,review@example.org"
    ).buffer}]}
  });
  await start();
  await screen.findByText(/need your attention/);
  for(const box of screen.getAllByLabelText("Approve record")){
   assert.equal(box.checked,false);
   fireEvent.click(box);
  }
  fireEvent.click(screen.getByText("Ready (1)"));
  const approval=await screen.findByLabelText(/Apply classification/);
  assert.equal(approval.checked,false);
  fireEvent.change(screen.getByLabelText("Relationship"),{target:{value:"hot"}});
  fireEvent.click(screen.getByRole("button",{name:"Needs review (1)"}));
  fireEvent.click(screen.getByLabelText(/Apply classification/));
  assert.equal(screen.getByLabelText("Approve record").checked,false);
  fireEvent.click(screen.getByLabelText("Approve record"));
  await move(1);
  await screen.findByText(/1 imported/);
  assert.equal(call.fn,"import_reviewed_workbook");
  assert.equal(call.args.p_rows[0].classification.stage,"hot");
  assert.equal(call.args.p_rows[0].classification.approved,true);
  enableReview=false;
  cleanup();
  const batch = [...drafts.values()][0];
  const parked = structuredClone(batch.items);
  batch.items.push(
    ...Array.from({ length: 404 }, (_, i) => ({
      ...template,approved:true,
      id: "ready-" + i,
      row: i + 10,
      last_name: "Jones" + i,
      email: "alice" + i + "@example.org",
    })),
  );
  mount();
  await move(404);
  await screen.findByText(/404 imported/);
  assert.equal(call.args.p_rows.length, 404);
  assert.deepEqual(drafts.get(batch.id).items, parked);
  cleanup();
});
test("Linked rows stay in the same transfer transaction across chunk boundaries", async () => {
  const { releaseGroups } = await import("../src/parking.js");
  const rows = Array.from({ length: 1201 }, (_, i) => ({ id: String(i) }));
  rows[1200].link = "0";
  const groups = releaseGroups(rows);
  assert.equal(groups.flat().length, 1201);
  assert.ok(groups[0].includes(rows[1200]));
  assert.ok(groups.every((chunk) => chunk.length <= 1000));
  assert.throws(() => releaseGroups([{ id: "1", link: "missing" }]));
});

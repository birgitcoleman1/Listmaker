import { parkingStore } from "./parking.js";
import React, { useState } from "react";
import {
  readSpreadsheet,
  suggestMapping,
  mapImportRows,
  importFields,
  withHeader,
} from "./import-model.js";

const key = (name) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
function prepare(sheet, events) {
  const matches = events.filter(
    (e) => key(sheet.name) && key(e.name) === key(sheet.name),
  );
  return {
    ...sheet,
    mapping: suggestMapping(sheet.headers, sheet.rows),
    event: matches.length === 1 ? matches[0].id : "",
    include: !!sheet.rows.length,
  };
}
function issue(s) {
  const fields = s.mapping.filter(Boolean);
  if (!s.rows.length) return "No rows";
  if (s.rows.length > 5000) return "Over 5,000 rows";
  if (!fields.includes("first_name")) return "Map first name";
  if (fields.length !== new Set(fields).size) return "Duplicate fields";
  return "";
}
export default function WorkspaceImport({
  owner,
  org,
  workspace,
  openCleaner,
  storage,
  events = [],
}) {
  const [book, B] = useState([]),
    [index, I] = useState(0),
    [all, A] = useState(false),
    [filename, F] = useState(""),
    [batch, BATCH] = useState(""),
    [busy, BUSY] = useState(false),
    [error, E] = useState(""),
    [saved, setSaved] = useState(0);
  const sheet = book[index],
    mapping = sheet?.mapping || [],
    rows = React.useMemo(
      () => (sheet ? mapImportRows(sheet, mapping) : []),
      [sheet],
    );
  const duplicates =
    issue(sheet || { rows: [], mapping: [] }) === "Duplicate fields";
  const selected = all ? book.filter((s) => s.include) : sheet ? [sheet] : [];
  const total = selected.reduce((n, s) => n + s.rows.length, 0),
    locked = busy || !!batch;
  const previewFields = mapping.filter(Boolean);
  if (
    !previewFields.includes("last_name") &&
    rows.some((r) => r.data.last_name)
  )
    previewFields.splice(
      previewFields.indexOf("first_name") + 1,
      0,
      "last_name",
    );
  function patch(i, changes) {
    B((old) => old.map((s, j) => (i === j ? { ...s, ...changes } : s)));
  }
  function chooseHeader(i) {
    const next = withHeader(sheet, i);
    patch(index, { ...next, mapping: suggestMapping(next.headers, next.rows) });
  }
  async function upload(file) {
    if (!file) return;
    BUSY(true);
    E("");
    setSaved(0);
    B([]);
    BATCH("");
    A(false);

    try {
      const data = await readSpreadsheet(await file.arrayBuffer(), file.name);
      if (!data.length) throw Error("No headers found");
      B(data.map((s) => prepare(s, events)));
      I(0);
      F(file.name);
    } catch (e) {
      E(e.message);
    } finally {
      BUSY(false);
    }
  }
  async function submit() {
    if (locked || !total || selected.some(issue)) return;
    BUSY(true);
    E("");
    try {
      if (!workspace) throw Error("Select a workspace first.");
      const items = selected.flatMap((s) => {
        const event =
          s.event === "new"
            ? s.name
            : events.find((e) => e.id === s.event)?.name || "";
        if (s.event && !event) throw Error("Recheck the event for " + s.name);
        const mapped = mapImportRows(s, s.mapping);
        return mapped.map(({ rowNumber, data, errors }, i) => ({
          first_name: "",
          last_name: "",
          email: "",
          company: "",
          phone: "",
          job_title: "",
          location: "",
          source: "",
          notes: "",
          task: "",
          history: "",
          ...data,
          id: "sheet:" + s.name + ":" + rowNumber,
          file: filename,
          sheet: s.name,
          row: rowNumber,
          column: 1,
          kind: "Spreadsheet",
          type: "Contact",
          workspace,
          original: s.rows[i].cells.map(String),
          events: event,
          eventId: s.event === "new" ? "" : s.event,
          relationship: data.partner_referrals || "",
          status: data.outreach_status || "",
          emailCandidates: data.email?[data.email]:[],
          warning: errors.join(" · "),
          approved: false,
        }));
      });
      const id = crypto.randomUUID();
      await (storage || parkingStore(owner, org)).save({
        id,
        items,
        created: Date.now(),
        sheets: selected.map((s) => s.name),
      });
      BATCH(id);
      setSaved(items.length);
    } catch (e) {
      E(e.message || "Could not save this batch in ListCleaner.");
    } finally {
      BUSY(false);
    }
  }
  if (saved)
    return (
      <section className="panel">
        <h3>Saved to ListCleaner</h3>
        <p role="status">
          {saved} rows awaiting approval · {filename}
        </p>
        <p>
          Saved in this browser for {workspace}. No contacts or events have been
          changed.
        </p>
        <button onClick={openCleaner}>Review in ListCleaner</button>{" "}
        <button
          className="secondary"
          onClick={() => {
            B([]);
            BATCH("");
            setSaved(0);
          }}
        >
          Upload another file
        </button>
      </section>
    );
  return (
    <section className="panel workspace-import">
      <h3>Prepare import</h3>
      <p>
        Upload an .xls, .xlsx or .csv file. Review the column and event matches
        before sending rows to ListCleaner. Drafts stay in this browser. Approve
        each contact in ListCleaner before transferring it to Contacts.
      </p>
      <label>
        Spreadsheet
        <input
          type="file"
          accept=".xls,.xlsx,.csv"
          disabled={busy}
          onChange={(e) => {
            upload(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {sheet && (
        <>
          <label>
            Sheet
            <select
              disabled={locked}
              value={all ? "all" : index}
              onChange={(e) => {
                const value = e.target.value;
                A(value === "all");
                if (value !== "all") I(Number(value));
              }}
            >
              {book.map((s, i) => (
                <option key={i} value={i}>
                  {s.name} ({s.rows.length} rows)
                </option>
              ))}
              {book.length > 1 && (
                <option value="all">
                  All worksheets · {book.length} sheets
                </option>
              )}
            </select>
          </label>
          <h4>Match worksheets to events</h4>
          <p>
            Matching names select an existing event. Choose a different event or
            leave the sheet unlinked. Resolve duplicates and approve event links
            in ListCleaner.
          </p>
          {book.map(
            (s, i) =>
              (all || index === i) && (
                <div key={s.name} className="tree-bar">
                  {all && (
                    <label>
                      <input
                        type="checkbox"
                        disabled={locked}
                        checked={s.include}
                        onChange={(e) =>
                          patch(i, { include: e.target.checked })
                        }
                      />
                      {s.name} · {s.rows.length} rows
                    </label>
                  )}
                  <label>
                    Event for {s.name}
                    <select
                      disabled={locked || (all && !s.include)}
                      value={s.event}
                      onChange={(e) => patch(i, { event: e.target.value })}
                    >
                      <option value="">No event</option>
                      <option value="new">Create event · {s.name}</option>
                      {events.map((e) => (
                        <option key={e.id} value={e.id}>
                          {[e.name, e.starts_at, e.location]
                            .filter(Boolean)
                            .join(" · ")}
                        </option>
                      ))}
                    </select>
                  </label>
                  {all && (
                    <button
                      type="button"
                      className={index === i ? "" : "secondary"}
                      onClick={() => I(i)}
                    >
                      {issue(s) || "Review columns"}
                    </button>
                  )}
                </div>
              ),
          )}
          {all && <h3>Review · {sheet.name}</h3>}
          <label>
            Header row
            <select
              value={sheet.headerIndex}
              disabled={locked}
              onChange={(e) => chooseHeader(Number(e.target.value))}
            >
              {sheet.matrix.slice(0, 20).map((cells, i) => (
                <option key={i} value={i}>
                  Row {i + 1} —{" "}
                  {cells.filter(Boolean).slice(0, 4).join(" · ").slice(0, 95)}
                </option>
              ))}
            </select>
          </label>
          {sheet.rows.length > 5000 ? (
            <p role="alert">
              Limit 5,000 rows per sheet. Split this file before sending rows to
              ListCleaner. Drafts stay in this browser. Approve each contact in
              ListCleaner before transferring it to Contacts.
            </p>
          ) : (
            <>
              <h4>Match your columns</h4>
              <p>
                {mapping.filter(Boolean).length} of {sheet.headers.length}{" "}
                columns matched. Check the suggestions below. Ignored columns
                will not be imported.
              </p>
              <div className="mapping-grid">
                {sheet.headers.map((h, i) => (
                  <label key={i}>
                    {h}
                    <select
                      aria-label={`Map column ${i + 1}: ${h}`}
                      disabled={locked}
                      value={mapping[i] || ""}
                      onChange={(e) => {
                        patch(index, {
                          mapping: mapping.map((v, j) =>
                            i === j ? e.target.value : v,
                          ),
                        });
                      }}
                    >
                      <option value="">Ignore column</option>
                      {Object.entries(importFields).map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <small>
                      {String(
                        sheet.rows.find((r) => r.cells[i])?.cells[i] || "",
                      ).slice(0, 65)}
                    </small>
                  </label>
                ))}
              </div>
              {duplicates && (
                <p role="alert">Map each contact field only once.</p>
              )}
              {!mapping.includes("first_name") && (
                <p role="alert">
                  Map a column to First name before sending rows to ListCleaner.
                  Drafts stay in this browser. Approve each contact in
                  ListCleaner before transferring it to Contacts.
                </p>
              )}
              <h4>Preview — first 10 of {rows.length} rows</h4>
              <p>
                {rows.filter((r) => r.errors.length).length} rows have
                validation errors. Correct them in ListCleaner.
              </p>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Row</th>
                      {previewFields.map((f) => (
                        <th key={f}>{importFields[f]}</th>
                      ))}
                      <th>Validation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 10).map((r) => (
                      <tr key={r.rowNumber}>
                        <td>{r.rowNumber}</td>
                        {previewFields.map((f) => (
                          <td key={f}>{r.data[f]}</td>
                        ))}
                        <td>{r.errors.join("; ") || "Ready"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p>
            {selected.length} worksheets · {total} rows
          </p>
          <button
            disabled={locked || !total || selected.some(issue)}
            onClick={submit}
          >
            {busy ? "Saving…" : "Send to ListCleaner"}
          </button>
        </>
      )}
    </section>
  );
}

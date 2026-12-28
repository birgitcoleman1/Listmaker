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
export default function WorkspaceImport({ db, org, onImported, events = [] }) {
  const [book, B] = useState([]),
    [index, I] = useState(0),
    [all, A] = useState(false),
    [filename, F] = useState(""),
    [batch, BATCH] = useState(""),
    [policy, P] = useState(""),
    [busy, BUSY] = useState(false),
    [error, E] = useState(""),
    [results, R] = useState([]),
    [progress, PR] = useState(0);
  const created = React.useRef(new Map());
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
    R([]);
    B([]);
    BATCH("");
    A(false);
    created.current.clear();
    try {
      const data = await readSpreadsheet(await file.arrayBuffer(), file.name);
      if (!data.length) throw Error("No headers found");
      B(data.map((s) => prepare(s, events)));
      I(0);
      F(file.name);
      P("");
    } catch (e) {
      E(e.message);
    } finally {
      BUSY(false);
    }
  }
  async function submit() {
    if (busy || !policy || !total || selected.some(issue)) return;
    const id = batch || crypto.randomUUID();
    BATCH(id);
    BUSY(true);
    E("");
    PR(0);
    R([]);
    const output = [];
    let current = "";
    try {
      for (const s of selected) {
        current = s.name;
        let event = s.event;
        if (event === "new") {
          const k = key(s.name) || s.name;
          if (!created.current.has(k)) {
            const { data, error } = await db
              .from("events")
              .insert({ organization_id: org, name: s.name })
              .select("id")
              .single();
            if (error) throw error;
            created.current.set(k, data.id);
          }
          event = created.current.get(k);
        }
        const mapped = mapImportRows(s, s.mapping);
        for (let start = 0; start < mapped.length; start += 100) {
          const chunk = mapped.slice(start, start + 100);
          const { data, error } = await db.rpc("import_contacts", {
            p_org: org,
            p_batch: id,
            p_file: filename,
            p_sheet: s.name,
            p_policy: policy,
            p_rows: chunk.map(({ rowNumber, data }) => ({ rowNumber, data })),
          });
          if (error) throw error;
          if (data?.length !== chunk.length)
            throw Error("Incomplete import response");
          if (event) {
            const ids = [
              ...new Set(
                data
                  .filter((r) => ["success", "skipped"].includes(r.status))
                  .map((r) => r.contact_id),
              ),
            ];
            if (ids.some((v) => !v))
              throw Error("Missing contact ID for event link");
            if (ids.length) {
              const result = await db.from("contact_events").upsert(
                ids.map((contact_id) => ({
                  organization_id: org,
                  contact_id,
                  event_id: event,
                })),
                {
                  onConflict: "organization_id,contact_id,event_id",
                  ignoreDuplicates: true,
                },
              );
              if (result.error) throw result.error;
            }
          }
          output.push(...data.map((r) => ({ ...r, sheet: s.name })));
          R([...output]);
          PR(output.length);
        }
      }
      await onImported();
    } catch (e) {
      E(
        current +
          " — " +
          e.message +
          " Retry here to finish this batch without duplicating completed rows.",
      );
    } finally {
      BUSY(false);
    }
  }
  return (
    <section className="panel workspace-import">
      <h3>Import contacts</h3>
      <p>
        Upload an .xls, .xlsx or .csv file. Review the column and event matches
        before importing.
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
            leave the sheet unlinked. Skipping an existing email still links
            that contact to the selected event.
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
              Limit 5,000 rows per sheet. Split this file before importing.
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
                <p role="alert">Map a column to First name before importing.</p>
              )}
              <h4>Preview — first 10 of {rows.length} rows</h4>
              <p>
                {rows.filter((r) => r.errors.length).length} rows have
                validation errors. Invalid rows will be recorded as failed;
                other rows can proceed.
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
          <label>
            Duplicate email addresses
            <select
              required
              disabled={locked}
              value={policy}
              onChange={(e) => P(e.target.value)}
            >
              <option value="">Choose how to handle duplicates…</option>
              <option value="skip">Skip existing emails</option>
              <option value="update">
                Update existing emails with non-empty mapped values
              </option>
              <option value="create">
                Create new contacts; duplicate emails fail
              </option>
            </select>
          </label>
          <p>
            Duplicates are matched by email within this workspace, ignoring
            capitalization. Rows without email create new contacts. Review them
            carefully before starting a new import.
          </p>
          <p>
            {selected.length} worksheets · {total} rows ·{" "}
            {selected.filter((s) => s.event === "new").length} sheets requesting
            new events
          </p>
          <button
            disabled={busy || !policy || !total || selected.some(issue)}
            onClick={submit}
          >
            {busy
              ? `Importing ${progress}/${total}…`
              : batch
                ? "Resume / check import"
                : "Import reviewed rows"}
          </button>
          {results.length > 0 && (
            <section aria-live="polite">
              <h4>Import results</h4>
              {!busy && !error && !all && book.length > 1 && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    B(
                      book.map((s, i) => ({
                        ...s,
                        include: i === index ? false : s.include,
                        event:
                          created.current.get(key(s.name) || s.name) || s.event,
                      })),
                    );
                    I((index + 1) % book.length);
                    BATCH("");
                    R([]);
                    PR(0);
                    P("");
                  }}
                >
                  Review another worksheet
                </button>
              )}
              <p>
                {results.filter((r) => r.status === "success").length}{" "}
                successful ·{" "}
                {results.filter((r) => r.status === "skipped").length} skipped ·{" "}
                {results.filter((r) => r.status === "failed").length} failed
              </p>
              <ul>
                {results
                  .filter((r) => r.status !== "success")
                  .map((r) => (
                    <li key={r.sheet + ":" + r.row}>
                      {r.sheet} · Row {r.row}: {r.status} —{" "}
                      {r.error || "Email already exists"}
                    </li>
                  ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}

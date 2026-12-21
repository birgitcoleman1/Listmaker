import { clientId, loadGoogle, readGoogle } from "./google-sheet.js";
import React, { useMemo, useState } from "react";
import { readSpreadsheet } from "./import-model.js";
import { analyzeBook, matchRows, classify, cleanLeads } from "./cleaner.js";
import { planRun, executeRun } from "./autopilot.js";
const types = ["Contact", "Company", "Event", "Lost & Found", "Excluded"];
const fields = [
  "first_name",
  "last_name",
  "email",
  "company",
  "phone",
  "job_title",
  "location",
  "source",
  "events",
  "relationship",
  "history",
  "status",
  "task",
  "deal",
  "notes",
];
const name = (x) =>
  [x.first_name, x.last_name, x.email].filter(Boolean).join(" ");
const linkId = (x) => (x.crm ? "crm:" + x.id : x.id);
const same = (a, b) => a?.trim().toLowerCase() === b?.trim().toLowerCase();
function issue(r, workspace) {
  if (r.done) return r.done;
  if (!types.slice(0, 3).includes(r.type)) return "Outside import";
  if (!workspace || workspace !== r.workspace) return "Confirm workspace";
  if (r.type === "Event" && !r.events.trim()) return "Enter an event";
  if (r.type === "Company" && !r.company.trim()) return "Enter a company";
  if (r.type === "Contact") {
    if (
      !r.first_name.trim() ||
      /[+;&@,]|\band\b/i.test(r.first_name + " " + r.last_name)
    )
      return "Check individual name";
    if (r.email && !/^\S+@[^@\s]+\.[^@\s]+$/.test(r.email))
      return "Check email";
    if (
      r.link &&
      !r.matches.some((m) => linkId(m) === r.link && (m.crm || m.approved))
    )
      return "Approve the original match or select another";
    if (r.matches.length && !r.link && !r.separate)
      return "Resolve possible duplicate";
  }
  return "";
}
export default function WorkbookReview({
  db,
  org,
  workspace,
  companies = [],
  events = [],
  contacts = [],
  api,
  onImported,
}) {
  const [mode, setMode] = useState("file"),
    [link, setLink] = useState(""),
    [privateSheet, setPrivate] = useState(false),
    [ready, setReady] = useState(false);
  const [file, choose] = useState(null),
    [items, set] = useState([]),
    [sheets, inventory] = useState([]),
    [sheet, select] = useState(""),
    [filter, show] = useState("All"),
    [query, search] = useState(""),
    [page, go] = useState(0),
    [busy, lock] = useState(false),
    [message, tell] = useState("");
  const rows = useMemo(
    () =>
      matchRows(
        items.filter((r) => !r.done && r.type !== "Excluded"),
        contacts,
        true,
      ),
    [items, contacts],
  );
  const complete = items.filter((r) => r.done === "Processed").length;
  const excluded = items.filter(
    (r) => r.type === "Excluded" || r.done === "Skipped",
  ).length;
  const approved = rows.filter((r) => r.approved);
  const filters = {
    All: () => true,
    Approved: (r) => r.approved,
    "Email found": (r) => r.emailCandidates?.length > 0,
    Matches: (r) => r.matches.length > 0,
    Warnings: (r) => !!r.warning,
    Tasks: (r) => !!r.task,
    Deals: (r) => !!r.deal,
    "Other workspace": (r) => workspace !== r.workspace,
    ...Object.fromEntries(
      types
        .filter((t) => t !== "Excluded")
        .map((t) => [t, (r) => r.type === t]),
    ),
  };
  const list = rows.filter(
    (r) =>
      (!sheet || sheet === r.sheet) &&
      filters[filter](r) &&
      (!query ||
        [
          r.sheet,
          r.company,
          name(r),
          r.notes,
          r.events,
          r.relationship,
          ...(r.emailCandidates || []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.toLowerCase())),
  );
  const offset = Math.min(page, Math.max(0, Math.ceil(list.length / 15) - 1));
  const visible = list.slice(offset * 15, offset * 15 + 15);
  function change(row, patch) {
    set((old) =>
      old.map((x) =>
        x.id === row.id
          ? { ...x, approved: false, ...patch }
          : x.link === row.id && !patch.approved
            ? { ...x, approved: false }
            : x,
      ),
    );
  }
  async function run(fn) {
    lock(true);
    tell("");
    try {
      await fn();
    } catch (e) {
      tell(e.message);
    } finally {
      lock(false);
    }
  }
  async function upload(file) {
    if (
      (mode === "file" ? !file : !link.trim()) ||
      (items.length &&
        !confirm("Replace the current review? Export first to keep a copy."))
    )
      return;
    tell("Reading every sheet…");
    const { book, name } =
      mode === "google"
        ? await readGoogle(link, org, db, privateSheet)
        : {
            book: await readSpreadsheet(await file.arrayBuffer(), file.name, {
              emailLinks: true,
            }),
            name: file.name,
          };
    if (book.some((s) => s.matrix.length >= 5021))
      throw Error("Split sheets with 5,021 or more rows before reviewing.");
    const result = analyzeBook(book, name);
    if (!result.length) throw Error("No records detected");
    inventory(book.map((s) => s.name));
    const plan = planRun(result, contacts, companies, workspace);
    let totals;
    try {
      totals = await executeRun(
        plan,
        (p_rows) => db.rpc("import_listcleaner", { p_org: org, p_rows }),
        (n, total) =>
          tell("Processing " + n + " of " + total + " clear records…"),
      );
    } catch (e) {
      if (plan.some((r) => r.done)) await onImported?.();
      throw Error(
        "Run stopped. " +
          plan.filter((r) => r.done).length +
          " records processed this run. Run the same file again to resume. " +
          e.message,
      );
    }
    set(plan);
    choose(null);
    setLink("");
    tell(
      totals.imported + " imported · " + totals.skipped + " already processed",
    );
    go(0);
    select("");
    show("All");
    search("");
    if (plan.some((r) => r.done)) await onImported?.();
  }
  async function save() {
    const X = await import("xlsx"),
      book = X.utils.book_new();
    function add(title, records) {
      X.utils.book_append_sheet(
        book,
        X.utils.json_to_sheet(
          records.map(({ matches, original, ...r }) => ({
            ...r,
            emailCandidates: r.emailCandidates?.join("; "),
            matches: (matches || []).map(linkId).join("; "),
            original: JSON.stringify(original),
          })),
        ),
        title,
      );
    }
    X.utils.book_append_sheet(
      book,
      X.utils.json_to_sheet(cleanLeads(items)),
      "Clean leads",
    );
    add("Approved", approved);
    add("All review", [
      ...rows,
      ...items.filter((r) => r.done || r.type === "Excluded"),
    ]);
    add("Lost and Found", rows.filter(filters["Lost & Found"]));
    add("Excluded", items.filter(filters.Excluded));
    X.writeFile(book, "ListCleaner-Review.xlsx");
  }
  async function fillEmail(r, m) {
    if (
      !confirm(
        "Add " +
          r.email +
          " to " +
          name(m) +
          " in " +
          workspace +
          "? This saves only the missing email and returns the contact to lead review.",
      )
    )
      return;
    const { data, error } = await db
      .from("contacts")
      .update({ email: r.email })
      .eq("organization_id", org)
      .eq("id", m.id)
      .eq("first_name", m.first_name)
      .eq("last_name", m.last_name)
      .is("quarantined_at", null)
      .or('email.is.null,email.eq.""')
      .select("id");
    if (error) throw error;
    if (!data?.length)
      throw Error("This contact changed. Refresh before trying again.");
    change(r, { done: "Processed" });
    tell("Email saved for " + name(m));
    await onImported?.();
  }
  async function commit() {
    const blocked = approved.find((r) => issue(r, workspace));
    if (blocked) throw Error(blocked.id + " · " + issue(blocked, workspace));
    if (
      !confirm(
        "Import " +
          approved.length +
          " approved records into " +
          workspace +
          " including their listed events, history and selected tasks or deals? Existing contact fields will stay unchanged.",
      )
    )
      return;
    const { data, error } = await db.rpc("import_listcleaner", {
      p_org: org,
      p_rows: approved.map(({ matches, ...r }) => r),
    });
    if (error) throw error;
    set((old) =>
      old.map((x) =>
        x.approved ? { ...x, approved: false, done: "Processed" } : x,
      ),
    );
    tell(data.imported + " imported · " + data.skipped + " already processed");
    await onImported?.();
  }
  const eventNames = [
    ...new Set(
      rows
        .filter((r) => r.type !== "Excluded" && r.type !== "Lost & Found")
        .flatMap((r) =>
          r.events
            .split(";")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
    ),
  ];
  return (
    <section className="panel">
      <h3>ListCleaner 2.0</h3>
      <p>
        Choose a file or paste a Google Sheets link. All tabs are included.
        Clear records and their events go straight into{" "}
        <strong>{workspace}</strong>. Only uncertain records need your
        attention. No emails or workflows start.
      </p>
      <div className="contact-controls">
        {[
          ["file", "Upload file"],
          ["google", "Google Sheets link"],
        ].map(([key, title]) => (
          <button
            key={key}
            disabled={busy}
            aria-pressed={mode === key}
            className={mode === key ? "" : "secondary"}
            onClick={() => {
              setMode(key);
              tell("");
            }}
          >
            {title}
          </button>
        ))}
      </div>
      {mode === "file" ? (
        <>
          <label>
            Choose workbook
            <input
              type="file"
              disabled={busy}
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                choose(e.target.files[0]);
                e.target.value = "";
              }}
            />
          </label>
          {file && <p>{file.name}</p>}
        </>
      ) : (
        <>
          <label>
            Google Sheets URL
            <input
              disabled={busy}
              type="url"
              autoComplete="off"
              placeholder="https://docs.google.com/spreadsheets/d/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
          <p>
            Imports all tabs once, even if the link opens a single tab. Use the
            same source for repeat imports to avoid duplicates.
          </p>
          {clientId ? (
            <label>
              <input
                type="checkbox"
                checked={privateSheet}
                disabled={busy}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setPrivate(checked);
                  if (checked)
                    loadGoogle()
                      .then(() => setReady(true))
                      .catch((err) => {
                        setPrivate(false);
                        tell(err.message);
                      });
                }}
              />
              Restricted sheet · sign in with Google for read-only access
            </label>
          ) : (
            <p>
              Link access must already be enabled. For private data, keep the
              sheet restricted and upload an Excel copy until Google sign-in is
              configured.
            </p>
          )}
        </>
      )}

      <button
        disabled={
          (mode === "file"
            ? !file
            : !link.trim() || (privateSheet && !ready)) ||
          busy ||
          !workspace ||
          !org
        }
        onClick={() => run(() => upload(file))}
      >
        {busy ? "Working…" : "Start ListCleaner"}
      </button>
      {busy && <p>Keep this page open until the run finishes.</p>}
      {message && <p role="status">{message}</p>}
      {!busy && !!items.length && (
        <>
          <h4>
            {rows.length
              ? rows.length + " need your attention"
              : "All done — nothing to review"}
          </h4>
          <p>
            {items[0].file} · {sheets.length} sheets · {complete} processed ·{" "}
            {excluded} excluded
          </p>
          <details>
            <summary>Filters and export</summary>
            <details>
              <summary>
                {eventNames.length} proposed events across the workbook
              </summary>
              {eventNames.map((e) => (
                <p key={e}>
                  {e} ·{" "}
                  {events.some((x) => same(x.name, e))
                    ? "Existing"
                    : "New if approved"}
                </p>
              ))}
            </details>
            <div className="form-grid">
              <label>
                Sheet
                <select
                  value={sheet}
                  onChange={(e) => {
                    select(e.target.value);
                    go(0);
                  }}
                >
                  <option value="">All sheets</option>
                  {sheets.map((s) => (
                    <option key={s} value={s}>
                      {s} · {classify(s)} (
                      {rows.filter((r) => r.sheet === s).length})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Review queue
                <select
                  value={filter}
                  onChange={(e) => {
                    show(e.target.value);
                    go(0);
                  }}
                >
                  {Object.entries(filters).map(([t, test]) => (
                    <option key={t} value={t}>
                      {t} (
                      {
                        rows.filter(
                          (r) => (!sheet || sheet === r.sheet) && test(r),
                        ).length
                      }
                      )
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Search
                <input
                  value={query}
                  onChange={(e) => {
                    search(e.target.value);
                    go(0);
                  }}
                />
              </label>
            </div>
            <div className="contact-controls">
              <button disabled={busy} onClick={() => run(save)}>
                Export clean leads and review
              </button>
            </div>
          </details>
          {!!approved.length && (
            <div className="contact-controls">
              <button
                disabled={busy || !approved.length || approved.length > 1000}
                onClick={() => run(commit)}
              >
                Import approved ({approved.length})
              </button>
            </div>
          )}
          {list.length > 15 && (
            <div className="contact-controls">
              <button disabled={!offset} onClick={() => go(offset - 1)}>
                Previous
              </button>
              <span>
                {list.length ? offset * 15 + 1 : 0}–
                {offset * 15 + visible.length} of {list.length}
              </span>
              <button
                disabled={(offset + 1) * 15 >= list.length}
                onClick={() => go(offset + 1)}
              >
                Next
              </button>
            </div>
          )}
          {visible.map((r) => {
            const reason = issue(r, workspace);
            return (
              <article
                key={r.id}
                className="record"
                style={{ overflowWrap: "anywhere" }}
              >
                <strong>
                  {r.sheet} · row {r.row} · column {r.column} · {r.kind}
                </strong>
                <h4>
                  {name(r)} {r.company}{" "}
                  {r.company && companies.some((c) => same(c.name, r.company))
                    ? "· Existing company"
                    : ""}
                </h4>
                <p>
                  {r.why || r.warning} · {r.type} · {r.workspace} {r.events}{" "}
                  {r.matches.length ? " · Possible duplicate" : ""}
                </p>
                {r.emailCandidates?.some((a) => a !== r.email) && (
                  <div className="contact-controls">
                    <span>Found in this row</span>
                    {r.emailCandidates.map((a) => (
                      <button
                        key={a}
                        disabled={busy || a === r.email}
                        className="secondary"
                        onClick={() =>
                          change(r, { email: a, link: "", separate: false })
                        }
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                )}
                {r.type === "Contact" &&
                  workspace === r.workspace &&
                  r.last_name &&
                  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) &&
                  r.matches.filter((m) => m.crm).length === 1 &&
                  r.matches
                    .filter(
                      (m) =>
                        m.crm &&
                        !m.email &&
                        same(r.first_name, m.first_name) &&
                        same(r.last_name, m.last_name),
                    )
                    .map((m) => (
                      <button
                        disabled={busy}
                        key={m.id}
                        onClick={() => run(() => fillEmail(r, m))}
                      >
                        Add missing email to {name(m)}
                      </button>
                    ))}
                <details>
                  <summary>Review and edit</summary>
                  <p>{r.original.join(" | ")}</p>
                  <fieldset disabled={busy || !!r.done}>
                    <label>
                      Record type
                      <select
                        value={r.type}
                        onChange={(e) =>
                          change(r, {
                            type: e.target.value,
                            link: "",
                            separate: false,
                            createTask: false,
                            createDeal: false,
                          })
                        }
                      >
                        {types
                          .filter((t) => t !== "Excluded")
                          .map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                      </select>
                    </label>
                    {r.workspace !== workspace && (
                      <button onClick={() => change(r, { workspace })}>
                        Assign to {workspace}
                      </button>
                    )}
                    <div className="form-grid">
                      {fields.map((k) => (
                        <label key={k}>
                          {k.replace("_", " ")}
                          {[
                            "history",
                            "notes",
                            "task",
                            "deal",
                            "relationship",
                          ].includes(k) ? (
                            <textarea
                              value={r[k]}
                              onChange={(e) =>
                                change(r, { [k]: e.target.value })
                              }
                            />
                          ) : (
                            <input
                              value={r[k]}
                              onChange={(e) =>
                                change(r, {
                                  [k]: e.target.value,
                                  link: "",
                                  separate: false,
                                })
                              }
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    {(r.matches.length > 0 || r.link) && (
                      <label>
                        Match decision
                        <select
                          value={r.link || (r.separate ? "new" : "")}
                          onChange={(e) =>
                            change(r, {
                              link:
                                e.target.value === "new" ? "" : e.target.value,
                              separate: e.target.value === "new",
                              approved:
                                e.target.value === "new" &&
                                !issue(
                                  { ...r, link: "", separate: true },
                                  workspace,
                                ),
                            })
                          }
                        >
                          <option value="">Choose match</option>
                          {r.matches.map((m) => (
                            <option key={linkId(m)} value={linkId(m)}>
                              {m.crm ? "CRM" : m.id} · {name(m)} {m.company}
                            </option>
                          ))}
                          <option value="new">Different person</option>
                        </select>
                        {r.separate && r.email && (
                          <small>
                            If the address is already in use, this lead keeps it
                            under Additional emails. The original contact stays
                            unchanged.
                          </small>
                        )}
                      </label>
                    )}
                    {r.task && r.type === "Contact" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!r.createTask}
                          onChange={(e) =>
                            change(r, { createTask: e.target.checked })
                          }
                        />
                        Create follow-up task
                      </label>
                    )}
                    {r.deal && ["Contact", "Company"].includes(r.type) && (
                      <label>
                        <input
                          type="checkbox"
                          checked={!!r.createDeal}
                          onChange={(e) =>
                            change(r, { createDeal: e.target.checked })
                          }
                        />
                        Create deal
                      </label>
                    )}
                    {r.type === "Lost & Found" && (
                      <button
                        disabled={r.workspace !== workspace}
                        onClick={() =>
                          run(async () => {
                            if (
                              !confirm(
                                "Send original to Lost & Found in " +
                                  workspace +
                                  "?",
                              )
                            )
                              return;
                            await api("create", {
                              original_data: {
                                sheet: r.sheet,
                                column: r.column,
                                cells: r.original,
                              },
                              source_file: r.file,
                              source_row: r.row,
                              reason: "ListCleaner review",
                            });
                            change(r, { done: "Sent to Lost & Found" });
                          })
                        }
                      >
                        Send to Lost &amp; Found
                      </button>
                    )}
                  </fieldset>
                </details>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => change(r, { done: "Skipped" })}
                >
                  Skip
                </button>
                {reason && <p>{reason}</p>}
                <label>
                  <input
                    type="checkbox"
                    disabled={busy || (!!reason && !r.approved)}
                    checked={r.approved}
                    onChange={(e) => change(r, { approved: e.target.checked })}
                  />
                  Approve record
                </label>
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}

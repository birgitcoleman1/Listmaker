import ReviewOption from './ReviewOption.jsx';
import ContactEditor from './ContactEditor.jsx';
import WorkbookClassification from './WorkbookClassification.jsx';
import { clientId, loadGoogle, readGoogle } from "./google-sheet.js";
import React, { useMemo, useState } from "react";
import { readSpreadsheet } from "./import-model.js";
import { analyzeBook, matchRows, classify, cleanLeads } from "./cleaner.js";
import { parkingStore, releaseGroups } from "./parking.js";
import { planRun } from "./autopilot.js";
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
  if (
    workspace &&
    workspace === r.workspace &&
    r.queuedLost &&
    r.type === "Lost & Found"
  )
    return "";
  if (
    r.fillId &&
    workspace === r.workspace &&
    r.email &&
    r.matches.some((m) => m.crm && m.id === r.fillId && !m.email)
  )
    return "";
  if (r.fillId) return "Recheck existing contact";
  if (!types.slice(0, 3).includes(r.type)) return "Outside import";
  if (!workspace || workspace !== r.workspace) return "Confirm workspace";
  if (r.type === "Event" && !r.events.trim()) return "Enter an event";
  if (r.type === "Company" && !r.company.trim()) return "Enter a company";
  if (r.type === "Contact") {
    const d=r.classification;
    if(d?.approved&&d.kind==='lead'&&[d.long,d.warm].some(v=>v&&(!Number.isInteger(+v)||+v<1||+v>120)))return "Use 1–120 whole months";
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
function reviewCheck(rows,workspace){
  const readyIds = new Set();
  for (const r of rows) {
    if (!r.approved || issue(r, workspace)) continue;
    if (r.link && !r.link.startsWith("crm:") && !readyIds.has(r.link)) continue;
    if (!r.fillId && !r.queuedLost) readyIds.add(r.id);
  }
  return (r) =>
    r.fillId || r.queuedLost
      ? !r.approved || !!issue(r, workspace)
      : !readyIds.has(r.id);
}
export default function WorkbookReview({
  db,
  renderHistory,
  owner,
  parking,
  storage,
  org,
  workspace,
  companies = [],
  events = [],
  contacts = [],
  api,
  onImported,
}) {
  const [partners,setPartners]=useState([]),[canClassify,allow]=useState(false);
  React.useEffect(()=>{
    if(!db?.from)return;
    let current=true;
    async function read(){
      const schema=await db.from('relationships').select('brand').eq('organization_id',org).limit(1);
      if(schema.error)return;
      if(current)allow(true);
      const rows=[];
      while(current){
        const {data,error}=await db.from('partners').select('id,name,industry').eq('organization_id',org).order('id').range(rows.length,rows.length+499);
        if(error)throw error;
        rows.push(...data);
        if(data.length<500)break;
      }
      if(current)setPartners(rows);
    }
    read().catch(e=>{if(current)tell('Partner suggestions unavailable. '+e.message)});
    return ()=>{current=false};
  },[db,org]);
  const [mode, setMode] = useState("file"),
    [link, setLink] = useState(""),
    [privateSheet, setPrivate] = useState(false),
    [ready, setReady] = useState(false);
  const [file, choose] = useState(null),
    [items, set] = useState([]),
    [sheets, inventory] = useState([]),
    [sheet, select] = useState(""),
    [filter, show] = useState("Needs review"),
    [query, search] = useState(""),
    [page, go] = useState(0),
    [busy, lock] = useState(false),
    [message, tell] = useState("");
  const store = useMemo(
    () => storage || parkingStore(owner, org),
    [storage, owner, org],
  );
  const [batches, index] = useState([]),
    [batchId, setBatch] = useState(""),
    [loaded, load] = useState(false),
    [saving, status] = useState("");
  const pending = React.useRef(Promise.resolve());
  function openBatch(batch) {
    focusRow(null);editRow(null);feedback(null);
    setBatch(batch?.id || "");
    set(batch?.items || []);
    inventory(batch?.sheets || []);
    go(0);
    select("");
    show("Needs review");
    search("");
    tell("");
  }
  React.useEffect(() => {
    let active = true;
    store
      .list()
      .then((list) => {
        if (active) {
          list.sort((a, b) => b.created - a.created);
          index(list);
          openBatch(list[0]);
          load(true);
        }
      })
      .catch(() => {
        if (active)
          tell("Parking lot unavailable. Enable browser storage and reload.");
      });
    return () => {
      active = false;
    };
  }, [store]);
  React.useEffect(() => {
    if (!batchId || !loaded) return;
    const batch = batches.find((b) => b.id === batchId);
    if (!batch || batch.items === items) return;
    const updated = { ...batch, items };
    index((old) => old.map((b) => (b.id === batchId ? updated : b)));
    status("Saving…");
    const task = pending.current
      .catch(() => {})
      .then(() => store.save(updated));
    pending.current = task;
    task.then(
      () => {
        if (pending.current === task) status("");
      },
      () => {
        if (pending.current === task)
          status("Save failed. Export before leaving.");
      },
    );
  }, [items, batchId, loaded, store]);
  async function park(records, sheetNames) {
    if (!loaded) throw Error("Parking lot is still loading.");
    const batch = {
      id: crypto.randomUUID(),
      created: Date.now(),
      items: records,
      sheets: sheetNames,
    };
    await pending.current;
    await store.save(batch);
    index((old) => [batch, ...old]);
    openBatch(batch);
    status("");
  }
  React.useImperativeHandle(parking, () => ({
    async parkAI(data, file) {
      if (busy) throw Error("Wait for the current action to finish.");
      await park(
        data.map((d, i) => ({
          ...Object.fromEntries(fields.map((k) => [k, ""])),
          ...d,
          id: "AI:" + (i + 1),
          file,
          sheet: "AI",
          row: i + 1,
          column: 1,
          kind: "AI",
          type: "Contact",
          workspace,
          original: [d.notes],
          approved: true,
        })),
        ["AI"],
      );
    },
    async parkLost(r, file) {
      if (busy) throw Error("Wait for the current action to finish.");
      await park(
        [
          {
            ...Object.fromEntries(fields.map((k) => [k, ""])),
            id: r.id,
            file,
            sheet: "AI",
            row: r.row,
            column: 1,
            kind: "AI",
            type: "Lost & Found",
            workspace,
            original: [JSON.stringify(r.source)],
            queuedLost: true,
            approved: true,
          },
        ],
        ["AI"],
      );
    },
  }));
  async function discard() {
    if (!confirm("Delete this local batch? This leaves Listmaker unchanged."))
      return;
    await pending.current.catch(() => {});
    pending.current = Promise.resolve();
    await store.remove(batchId);
    const remaining = batches.filter((b) => b.id !== batchId);
    index(remaining);
    openBatch(remaining[0]);
    status("");
  }
  const rows = useMemo(
    () =>
      matchRows(
        items.filter((r) => !r.done && r.type !== "Excluded"),
        contacts,
        true,
      ),
    [items, contacts],
  );

  const excluded = items.filter(
    (r) => r.type === "Excluded" || r.done === "Skipped",
  ).length;
  const needsReview=reviewCheck(rows,workspace);
  const parked=useMemo(()=>()=>{
    const result=[];
    for(const batch of batches){
      const candidates=batch.id===batchId?rows:matchRows(batch.items.filter(r=>!r.done&&r.type!=="Excluded"),contacts,true);
      const check=reviewCheck(candidates,workspace);
      for(const row of candidates)result.push({batch,row,status:check(row)?"Needs review":"Ready"});
    }
    return result;
  },[batches,batchId,rows,contacts,workspace]);
  const [editing,editRow]=useState(null);
  const [result,feedback]=useState(null);
  const [target,focusRow]=useState(null);
  function openParked(batch,row){
    if(busy||saving)return;
    if(batch.id!==batchId)openBatch(batch);
    select("");show("All");search("");
    const index=batch.items.filter(r=>!r.done&&r.type!=="Excluded").findIndex(x=>x.id===row.id);
    go(Math.floor(Math.max(index,0)/15));
    focusRow({id:row.id});
  }
  React.useEffect(()=>{
    if(!target)return;
    const record=document.getElementById("parked-search-target");
    record?.scrollIntoView?.({block:"center"});
    record?.focus();
  },[target]);
  const unresolved = rows.filter(needsReview);
  const approved = rows.filter((r) => !needsReview(r));
  const filters = {
    "Needs review": needsReview,
    All: () => true,
    Approved: (r) => !needsReview(r),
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
      ((editing===r.id) || (filters[filter](r) &&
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
          .includes(query.toLowerCase())))),
  );
  const offset = Math.min(page, Math.max(0, Math.ceil(list.length / 15) - 1));
  const visible = list.slice(offset * 15, offset * 15 + 15);
  function change(row, patch) {
    feedback(null);
    if(row.classification?.approved&&['link','type','separate','first_name','last_name','company','email'].some(k=>k in patch)){
      patch={...patch,classification:undefined,approved:false};
    }
    set((old) =>
      old.map((x) =>
        x.id === row.id
          ? { ...x, approved: false, fillId: null, queuedLost: false, ...patch }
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
    if (mode === "file" ? !file : !link.trim()) return;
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
    const plan = planRun(result, contacts, companies, workspace);
    await park(
      plan.map((r) => ({ ...r, approved: !!r.automatic })),
      book.map((s) => s.name),
    );
    choose(null);
    setLink("");
    tell("Saved in the parking lot. Nothing was sent to Listmaker.");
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
  async function fillEmail(r) {
    const { data, error } = await db
      .from("contacts")
      .update({ email: r.email })
      .eq("organization_id", org)
      .eq("id", r.fillId)
      .eq("first_name", r.fillFirst)
      .eq("last_name", r.fillLast)
      .is("quarantined_at", null)
      .or('email.is.null,email.eq.""')
      .select("id");
    if (error) throw error;
    if (!data?.length)
      throw Error("This contact changed. Refresh before trying again.");
  }
  async function saveOne(row){
    if(busy||saving||issue(row,workspace))return;
    lock(true);tell("");feedback({id:row.id,progress:true});
    try{
      await commit(row);
      feedback(null);
    }catch(e){
      feedback({id:row.id,error:e.message});
      tell(e.message);
    }finally{lock(false)}
  }
  async function commit(single=null) {
    const approved=single?[{...single,approved:true}]:rows.filter(r=>!needsReview(r));
    if (!loaded || !batchId || !approved.length || saving) return;
    const chunks = releaseGroups(
      approved.filter((r) => !r.fillId && !r.queuedLost),
    );
    const updates = approved.filter((r) => r.fillId),
      lost = approved.filter((r) => r.queuedLost);
    tell("Moving " + approved.length + " records to " + workspace + "…");
    await pending.current;
    let current = items,
      processed = 0,
      skipped = 0;
    const batch = batches.find((b) => b.id === batchId);
    async function finish(group) {
      const ids = new Set(group.map((r) => r.id));
      current = current.filter((r) => !ids.has(r.id));
      processed += group.length;
      if (current.length) await store.save({ ...batch, items: current });
      else await store.remove(batchId);
      tell("Moved " + processed + " of " + approved.length);
    }
    try {
      for (const group of chunks) {
        const { data, error } = await db.rpc(group.some(r=>r.type==="Contact"&&r.classification?.approved)?"import_reviewed_workbook":"import_listcleaner", {
          p_org: org,
          p_rows: group.map(({ matches, ...r }) => ({
            ...r,
            parkingRelease: batchId,
          })),
        });
        if (error) throw error;
        if (data?.imported + data?.skipped !== group.length)
          throw Error("Listmaker did not confirm the full group.");
        if(single && data.skipped)throw Error("This row was already transferred. Edit the saved contact in Find a lead. Your draft has been kept.");
        skipped += data.skipped;
        await finish(group);
      }
      for (const r of updates) {
        await fillEmail(r);
        await finish([r]);
      }
      for (const r of lost) {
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
        await finish([r]);
      }
      tell(
        single?"Saved "+name(single)+" to "+workspace+".":processed - skipped + " imported · " + skipped + " already processed",
      );
    } catch (e) {
      if(single)throw e;
      throw Error(
        "Transfer stopped after " +
          processed +
          " records. Check the remaining batch. " +
          e.message,
      );
    } finally {
      if (processed) {
        if (current.length) {
          index(
            batches.map((b) =>
              b.id === batchId ? { ...batch, items: current } : b,
            ),
          );
          set(current);
        } else {
          index(batches.filter((b) => b.id !== batchId));
          setBatch("");
          set([]);
          inventory([]);
        }
        editRow(null);
        if(!single){go(0);select("");show("Needs review");search("");}
        try{await onImported?.()}catch{tell("Saved to Listmaker. Refresh to update the contact list.")}

      }
    }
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
  return (<>
    {renderHistory?.({parked,openParked,locked:busy||!!saving||!loaded})}
    <section className="panel workbook-panel">
      <h3>ListCleaner 2.0</h3>
      <p>
        Click Move to Listmaker once to send ready records to{" "}
        <strong>{workspace}</strong>. Moved leads
        leave ListCleaner. Leads needing review stay parked.
      </p>
      <h4>Parking lot · {batches.length} batches</h4>
      <p>
        Saved in this browser for this account and workspace. Clearing site data
        removes local drafts. {saving}
      </p>
      {!!batches.length && (
        <div className="contact-controls">
          <label>
            Parked batch
            <select
              value={batchId}
              disabled={busy || !!saving}
              onChange={(e) =>
                openBatch(batches.find((b) => b.id === e.target.value))
              }
            >
              {!batchId && <option value="">Choose a parked batch</option>}
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.items[0].file} · {new Date(b.created).toLocaleString()}
                </option>
              ))}
            </select>
          </label>
          <button
            className="secondary"
            disabled={busy || !batchId}
            onClick={() => run(discard)}
          >
            Delete local batch
          </button>
        </div>
      )}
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
            Reads all tabs once, even if the link opens a single tab. Use the
            same source for repeat imports to avoid duplicates.
          </p>
          {clientId ? (
            <label className="review-option">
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
          !loaded ||
          !!saving ||
          !workspace ||
          !org
        }
        onClick={() => run(() => upload(file))}
      >
        {busy ? "Working…" : "Start ListCleaner"}
      </button>
      {busy && <p>Keep this page open until the run finishes.</p>}
      {message && <p role="status">{message}</p>}
      {!!items.length && (
        <div inert={busy||undefined}>
          <h4>
            {unresolved.length
              ? unresolved.length + " need your attention"
              : approved.length
                ? "Review complete · ready to move"
                : "Nothing left to move"}
          </h4>
          <p>
            {items[0].file} · {sheets.length} sheets · {approved.length} ready ·{" "}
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
          <p>
            Move all ready records from {items[0].file} to <strong>{workspace}</strong>,
            including {approved.filter(r => r.fillId).length} email updates,{" "}
            {approved.filter(r => r.queuedLost).length} Lost &amp; Found entries,
            listed events and selected tasks or deals. No outreach will start.
            {" "}{unresolved.length} records will stay parked.
          </p>
          <div className="contact-controls">
            <button
              type="button"
              disabled={busy || !approved.length || !!saving}
              onClick={() => run(commit)}
            >
              Move to Listmaker ({approved.length})
            </button>
            <button
              className="secondary"
              onClick={() => {
                show("Needs review");
                select("");
                search("");
                go(0);
              }}
            >
              Needs review ({unresolved.length})
            </button>
            <button
              className="secondary"
              onClick={() => {
                show("Approved");
                select("");
                search("");
                go(0);
              }}
            >
              Ready ({approved.length})
            </button>
          </div>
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
            const linked=r.link?.startsWith("crm:")&&contacts.find(c=>linkId({...c,crm:true})===r.link);
            const dependent=(r.link&&!linked)||items.some(other=>other.link===r.id&&!other.done);
            const sameAddress=r.email&&contacts.some(c=>[c.email,...(c.additional_emails||[])].some(a=>same(a,r.email)));
            const block=reason||(dependent?"Move linked rows together using the batch transfer.":sameAddress&&!r.fillId?"An existing contact uses this email. Open it in Find a lead or use the batch transfer for a shared address.":"");
            return (
              <article
                key={r.id}
                id={target?.id===r.id?"parked-search-target":undefined}
                tabIndex={-1}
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
                        onClick={() =>
                          change(r, {
                            approved: true,
                            fillId: m.id,
                            fillFirst: m.first_name,
                            fillLast: m.last_name,
                          })
                        }
                      >
                        Queue email update for {name(m)}
                      </button>
                    ))}
                <details className="row-editor" onToggle={e=>{
                  if(e.target!==e.currentTarget)return;
                  const open=e.currentTarget.open;
                  editRow(id=>open?r.id:id===r.id?null:id);
                }}>
                  <summary onClick={e=>editRow(e.currentTarget.parentElement.open?null:r.id)}>Review and edit</summary>
                  <p>{r.original.join(" | ")}</p>
                  <fieldset className="row-fields" disabled={busy || !!r.done}>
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
                    {canClassify&&r.type==="Contact"&&!r.fillId&&<WorkbookClassification row={r} {...{change,partners,companies,events}}/>}
                    {r.task&&r.type==="Contact"&&<ReviewOption title="Assign to a shared task" hint={r.task} checked={!!r.createTask} onChange={e=>change(r,{createTask:e.target.checked})}/>}
                    {r.deal&&["Contact","Company"].includes(r.type)&&<ReviewOption title="Create deal" hint={r.deal} checked={!!r.createDeal} onChange={e=>change(r,{createDeal:e.target.checked})}/>}
                    {r.type==="Contact"&&linked&&<div className="linked-editor">
                      <strong>Existing contact · {name(linked)}</strong>
                      <p>Edit the saved contact below. The workbook row stays parked for transfer.</p>
                      <ContactEditor key={linked.id} contact={linked} companies={companies} db={db} org={org} busy={busy} embedded onDone={async msg=>{tell(msg);await onImported?.()}}/>
                    </div>}
                    {r.type==="Contact"&&!linked&&<div className="save-contact-row">
                      <div><strong>{r.fillId?"Update the matched email":"Save to "+workspace}</strong>
                      <small>{block||(r.fillId?"Only the missing email will be updated.":"Approves and transfers this contact and its selected options. Other rows stay parked.")}</small></div>
                      <button type="button" disabled={!!saving||!!block||busy} onClick={()=>saveOne(r)}>
                      {result?.id===r.id&&result.progress?"Saving…":r.fillId?"Save email":"Save contact"}</button>
                    </div>}
                    {result?.id===r.id&&result.error&&<p role="alert">{result.error}</p>}
                    {r.type === "Lost & Found" && (
                      <button
                        disabled={r.workspace !== workspace}
                        onClick={() =>
                          change(r, { queuedLost: true, approved: true })
                        }
                      >
                        Queue for Lost &amp; Found
                      </button>
                    )}
                  </fieldset>
                </details>
                {reason && <p>{reason}</p>}
                <div className="row-review-actions">
                  <ReviewOption title="Approve record" hint="Include this row in the next batch transfer." disabled={busy||!!reason&&!r.approved} checked={!!r.approved} onChange={e=>{editRow(null);change(r,{approved:e.target.checked})}}/>
                  <button type="button" className="secondary" disabled={busy} onClick={()=>change(r,{done:"Skipped"})}>Skip</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section></>
  );
}

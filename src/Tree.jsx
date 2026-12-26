import React, { useState, useEffect } from "react";
import "./tree.css";
const roots = {
  Leads: "long_term",
  Prospects: "qualified",
  Deals: "new",
  Clients: "active",
  Partnerships: "identified",
  Investors: "identified",
};
const signals = [
  "elapsed",
  "interested",
  "no reply",
  "out of office",
  "rejected",
  "unsubscribe",
  "task completed",
  "inactive",
  "reactivated",
];
const key = () => crypto.randomUUID();
const title = (c) =>
  [c?.first_name, c?.last_name].filter(Boolean).join(" ") ||
  c?.email ||
  "Contact";
const date = (x) => (x ? new Date(x).toLocaleDateString() : "No limit");
const option = (x) =>
  typeof x === "string" ? (
    <option key={x} value={x}>
      {x.replaceAll("_", " ")}
    </option>
  ) : (
    <option key={x.id} value={x.id}>
      {x.label || x.email}
    </option>
  );
async function checked(q) {
  const r = await q;
  if (r.error) throw r.error;
  return r.data || [];
}
async function rows(db, org, table, contact) {
  let all = [];
  for (;;) {
    let q = db.from(table).select("*").eq("organization_id", org).order("id");
    if (contact) q = q.eq("contact_id", contact);
    const part = await checked(q.range(all.length, all.length + 499));
    all.push(...part);
    if (part.length < 500) return all;
  }
}
function controls(c, set) {
  const patch = (v) => set({ ...c, ...v });
  const field = (k, label, type = "text", attrs = {}) => (
    <label>
      {label}
      <input
        type={type}
        value={c[k] ?? ""}
        onChange={(e) =>
          patch({
            [k]:
              type === "number"
                ? e.target.value
                  ? +e.target.value
                  : null
                : e.target.value,
          })
        }
        {...attrs}
      />
    </label>
  );
  const flag = (k, label) => (
    <label>
      <input
        type="checkbox"
        checked={!!c[k]}
        onChange={(e) => patch({ [k]: e.target.checked })}
      />
      {label}
    </label>
  );
  const select = (k, label, values, blank) => (
    <label>
      {label}
      <select
        value={c[k] || ""}
        onChange={(e) => patch({ [k]: e.target.value || null })}
      >
        {blank && <option value="">{blank}</option>}
        {values.map(option)}
      </select>
    </label>
  );
  return { field, flag, select, patch };
}
function Actions({ close, label }) {
  return (
    <div className="tree-bar">
      <button>{label}</button>
      <button type="button" className="secondary" onClick={close}>
        Cancel
      </button>
    </div>
  );
}
function Editor({ row, lanes, save, versions, close }) {
  const [l, set] = useState(row),
    { field, select, flag, patch } = controls(l, set);
  const steps = l.steps,
    others = lanes.filter(
      (x) => x.pipeline === l.pipeline && x.id !== l.id && !x.archived,
    );
  const next = { hot: "Prospects", deal_ready: "Deals", won: "Clients" }[l.id];
  return (
    <form
      className="tree-editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(l);
      }}
    >
      <h3>{l.pipeline} · Stage settings</h3>
      <div className="tree-grid">
        {field("label", "Stage name", "text", { required: true })}
        {field("position", "Order", "number", { required: true })}
        {field("colour", "Colour", "color")}
        {field("duration", "Duration · blank for no limit", "number", {
          min: 1,
          max: 3650,
        })}
        {select("unit", "Unit", ["days", "weeks", "months"])}
        {select("mode", "Autopilot", ["manual", "assisted", "automatic"])}
        {select("signal", "Trigger", signals)}
        {select(
          "destination",
          "Move to",
          next ? [...others, next] : others,
          "Stay here",
        )}
        {select("fallback", "If time runs out first", others, "Stay here")}
      </div>
      {flag("approval", "Require approval")}
      <small>
        Handovers always require confirmation. Record signals other than elapsed
        time on the card.
      </small>
      <h4>Stage workflow</h4>
      {flag("enabled", "Run steps on active cards, including existing cards")}
      {steps.map((s, i) => {
        const f = controls(s, (v) =>
          patch({ steps: steps.map((x, j) => (i === j ? v : x)) }),
        );
        return (
          <div key={s.id || i} className="tree-grid">
            {f.field("days", "Days after entry", "number", {
              required: true,
              min: 0,
              max: 3650,
            })}
            {f.select("when", "When", ["always", ...signals.slice(1)])}
            {f.select("type", "Action", ["task", "suggestion"])}
            {f.field("title", "Instructions", "text", { required: true })}
            <button
              type="button"
              disabled={!i}
              onClick={() => {
                const a = [...steps];
                a.splice(i, 1);
                a.splice(i - 1, 0, s);
                patch({ steps: a });
              }}
            >
              Move up
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => patch({ steps: steps.filter((_, j) => i !== j) })}
            >
              Remove step
            </button>
          </div>
        );
      })}
      <div className="tree-bar">
        <button
          type="button"
          className="secondary"
          onClick={() =>
            patch({
              steps: [
                ...steps,
                { id: key(), type: "task", title: "", days: 0, when: "always" },
              ],
            })
          }
        >
          + Step
        </button>
        <select
          aria-label="Copy workflow"
          value=""
          onChange={(e) => {
            let x = lanes.find(
              (x) => x.pipeline + "/" + x.id === e.target.value,
            );
            if (x) patch({ steps: x.steps, enabled: false });
          }}
        >
          <option value="">Copy workflow from…</option>
          {lanes
            .filter((x) => x.steps.length)
            .map((x) => (
              <option key={x.pipeline + x.id} value={x.pipeline + "/" + x.id}>
                {x.pipeline} · {x.label}
              </option>
            ))}
        </select>
      </div>
      <details>
        <summary>Preview without running</summary>
        {steps.map((s, i) => (
          <p key={i}>
            Day {s.days} · {s.when} → {s.type} · {s.title}
          </p>
        ))}
      </details>
      <details>
        <summary>Previous versions</summary>
        {versions
          .filter(
            (v) =>
              v.snapshot?.id === l.id && v.snapshot?.pipeline === l.pipeline,
          )
          .map((v) => (
            <button
              type="button"
              className="secondary"
              key={v.id}
              onClick={() => set({ ...v.snapshot, enabled: false })}
            >
              Load {new Date(v.happened).toLocaleString()}
            </button>
          ))}
      </details>
      {flag("archived", "Archive empty custom stage")}
      <Actions close={close} label="Save stage" />
    </form>
  );
}
function CardForm({ row, team, lanes, save, close }) {
  const [c, set] = useState({
    ...row,
    days: row.override_days ?? "",
    clock: "",
    extend: 0,
  });
  const { field, select, patch } = controls(c, set),
    owners = c.owners || [];
  const pipes = [
    row.pipeline,
    ...(row.pipeline === "Leads" && row.lane === "hot"
      ? ["Prospects"]
      : row.pipeline === "Prospects"
        ? ["Leads", "Deals"]
        : []),
  ];
  return (
    <form
      className="tree-editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(c);
      }}
    >
      <div className="tree-grid">
        <label>
          Classification
          <select
            value={c.pipeline}
            onChange={(e) =>
              patch({
                pipeline: e.target.value,
                lane: roots[e.target.value],
                days: "",
                decision: "",
              })
            }
          >
            {pipes.map(option)}
          </select>
        </label>
        <label>
          Stage
          <select
            disabled={c.pipeline !== row.pipeline && c.pipeline !== "Leads"}
            value={c.lane}
            onChange={(e) =>
              patch({ lane: e.target.value, days: "", decision: "" })
            }
          >
            {lanes
              .filter((l) => !l.archived && l.pipeline === c.pipeline)
              .map(option)}
          </select>
        </label>
        {c.pipeline === "Deals" && !c.deal_id && (
          <>
            {field("title", "Opportunity name", "text", { required: true })}
            {field("value", "Value", "number", { min: 0, step: 0.01 })}
          </>
        )}
        <label>
          Primary partner
          <select
            required={["Prospects", "Deals"].includes(c.pipeline)}
            value={owners[0] || ""}
            onChange={(e) =>
              patch({
                owners: e.target.value
                  ? [
                      e.target.value,
                      ...owners.slice(1).filter((x) => x !== e.target.value),
                    ]
                  : [],
              })
            }
          >
            <option value="">Unassigned</option>
            {team.map(option)}
          </select>
        </label>
        {owners.length > 0 && (
          <fieldset>
            <legend>Co-owners</legend>
            {team
              .filter((u) => u.id !== owners[0])
              .map((u) => (
                <label key={u.id}>
                  <input
                    type="checkbox"
                    checked={owners.includes(u.id)}
                    onChange={(e) =>
                      patch({
                        owners: e.target.checked
                          ? [...owners, u.id]
                          : owners.filter((x) => x !== u.id),
                      })
                    }
                  />
                  {u.email}
                </label>
              ))}
          </fieldset>
        )}
        {field("handover", "Handover and responsibilities")}
        {field("task", "New follow-up task")}
        {field("due", "Task due", "datetime-local")}
        {select("decision", "Reviewed signal", signals.slice(1), "None")}
        {select(
          "clock",
          "Timer",
          [row.paused_at ? "resume" : "pause", "reset"],
          row.paused_at ? "Keep paused" : "Keep running",
        )}
        {field("days", "Override days · 0 for no limit", "number", {
          min: 0,
          max: 36500,
          placeholder: "Use stage duration",
        })}
        {field("extend", "Extend by days", "number", { min: 0, max: 36500 })}
      </div>
      <small>
        A move starts the destination stage and its enabled rules. Reset
        restarts the workflow.
      </small>
      <Actions
        close={close}
        label={c.pipeline !== row.pipeline ? "Confirm handover" : "Save card"}
      />
    </form>
  );
}
export default function Tree({
  db,
  org,
  page,
  contacts = [],
  contact,
  companies = [],
  user,
  canManage,
  onNavigate,
  history,
  legacy,
  installed,
  onClassified,
}) {
  const anchor = React.useRef(null);

  const [data, set] = useState(null),
    [error, fail] = useState(""),
    [busy, work] = useState(false),
    [pipe, choose] = useState(roots[page] ? page : "Leads"),
    [editor, edit] = useState(null),
    [card, open] = useState(null),
    [query, find] = useState(""),
    [mine, filter] = useState(false),
    [tab, select] = useState(false),
    [notice, say] = useState("");
  useEffect(() => {
    if (card || editor) anchor.current?.scrollIntoView?.({ block: "start" });
  }, [card, editor]);
  const settings = page === "Settings",
    campaign = page === "Campaigns",
    config = settings || page === "Workflows";
  async function load() {
    const [lanes, cards, team, logs, deals, tasks, flows] = await Promise.all([
      rows(db, org, "tree_lanes"),
      rows(db, org, "tree_schedule", contact?.id),
      checked(db.rpc("tree_team", { p_org: org })),
      checked(
        db
          .from("tree_history")
          .select("*")
          .eq("organization_id", org)
          .order("happened", { ascending: false })
          .limit(500)
          [contact ? "eq" : "is"]("contact_id", contact?.id || null),
      ),
      rows(db, org, "deals", contact?.id),
      rows(db, org, "tasks", contact?.id),
      rows(db, org, "workflows"),
    ]);
    if (!lanes.length) throw Error("Workspace stages are not installed yet.");
    installed?.(org);
    set({
      lanes: lanes.sort((a, b) => a.position - b.position),
      cards,
      team,
      logs,
      deals,
      tasks,
      flows,
    });
  }
  useEffect(() => {
    if (org) load().catch((e) => fail(e.message));
  }, [org]);
  async function run(fn) {
    work(true);
    fail("");
    say("");
    try {
      await fn();
      await load();
      onClassified?.();
      open(null);
      edit(null);
      say("Saved");
    } catch (e) {
      fail(e.message);
    } finally {
      work(false);
    }
  }
  if (!data)
    return (
      <>
        {error && (
          <p role="status">
            {/schema cache|does not exist|function.*not found/i.test(error)
              ? "Tree setup pending. Run the Listmaker tree migration in Supabase."
              : error}
          </p>
        )}
        {error && legacy}
        {history}
      </>
    );
  const { lanes, cards, team, logs, deals, tasks, flows } = data;
  const pipes = [...new Set(lanes.map((l) => l.pipeline))].filter(
    (p) => !campaign || p.startsWith("Campaign · "),
  );
  const active = campaign && !pipes.includes(pipe) ? pipes[0] : pipe;
  const stages = lanes.filter(
    (l) => l.pipeline === active && (!l.archived || config),
  );
  const people = new Map(
    (contact ? [contact] : contacts).map((c) => [c.id, c]),
  );
  const list = cards.filter(
    (c) =>
      people.has(c.contact_id) &&
      (contact || c.pipeline === active) &&
      (!mine || c.owners.includes(user)) &&
      [
        title(people.get(c.contact_id)),
        people.get(c.contact_id).email,
        c.handover,
        deals.find((d) => d.id === c.deal_id)?.title,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const lead = cards.find(c=>c.pipeline==="Leads");
  const save = (c) =>
    run(async () => {
      if (
        c.decision === "unsubscribe" &&
        !window.confirm(
          "Block future automated outreach for this contact across the workspace?",
        )
      )
        throw Error("Change cancelled.");
      await checked(
        db.rpc("save_tree_card", {
          p_org: org,
          p_card: {
            ...c,
            due: c.due ? new Date(c.due).toISOString() : undefined,
          },
        }),
      );
    });
  const newStage = (
    pipeline,
    label = "",
    position = stages.length * 10 + 10,
  ) => ({
    organization_id: org,
    pipeline,
    id: key(),
    label,
    position,
    colour: "#287967",
    unit: "days",
    mode: "manual",
    signal: "elapsed",
    steps: [],
  });
  function show(c) {
    const person = people.get(c.contact_id),
      task = tasks
        .filter((t) => t.contact_id === person.id && t.status !== "done")
        .sort((a, b) => (a.due_at || "z").localeCompare(b.due_at || "z"))[0];
    const deal = deals.find((d) => d.id === c.deal_id);
    return (
      <article
        key={c.id}
        draggable={!contact && !busy}
        onDragStart={(e) => e.dataTransfer.setData("text/plain", c.id)}
      >
        {contact ? (
          <strong>
            {c.pipeline} · {c.label}
          </strong>
        ) : (
          <button
            type="button"
            className="text-button"
            onClick={() => onNavigate?.("Contacts", person.id)}
          >
            {title(person)}
          </button>
        )}
        <small>{companies.find((x) => x.id === person.company_id)?.name}</small>
        {deal && (
          <b>
            {deal.title} · {deal.currency} {deal.value}
          </b>
        )}
        <small>
          {c.owners
            .map(
              (id) => team.find((t) => t.id === id)?.email || "Former member",
            )
            .join(" · ") || "Unassigned"}
        </small>
        <span>Entered {date(c.entered)}</span>
        <span
          className={
            !c.paused_at && c.due && Date.parse(c.due) < Date.now()
              ? "tree-late"
              : ""
          }
        >
          {c.paused_at
            ? "Paused"
            : c.due
              ? "Due " +
                date(c.due) +
                " · " +
                Math.ceil((Date.parse(c.due) - Date.now()) / 86400000) +
                " days"
              : "No time limit"}
        </span>
        {c.decision && <small>Reviewed · {c.decision}</small>}
        {c.destination && (
          <small>
            {c.mode} →{" "}
            {lanes.find(
              (l) => l.pipeline === c.pipeline && l.id === c.destination,
            )?.label || c.destination}
          </small>
        )}
        {task && (
          <span>
            {task.title} · {date(task.due_at)}
          </span>
        )}
        {flows.some((f) => f.enabled) &&
          !c.paused_at &&
          c.lane !== "dormant" && (
            <details>
              <summary>Start sequence</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const flow = flows.find(
                    (f) => f.id === e.currentTarget.elements.sequence.value,
                  );
                  if (
                    flow &&
                    window.confirm(
                      "Queue all steps, including emails, in " +
                        flow.name +
                        " for " +
                        title(person) +
                        "?",
                    )
                  )
                    run(() =>
                      checked(
                        db.rpc("tree_launch", {
                          p_org: org,
                          p_id: c.id,
                          p_revision: c.revision,
                          p_flow: flow.id,
                        }),
                      ),
                    );
                }}
              >
                <select aria-label="Sequence" name="sequence" required>
                  <option value="">Select workflow</option>
                  {flows
                    .filter((f) => f.enabled)
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
                <button>Review and queue</button>
              </form>
            </details>
          )}
        {c.pipeline === "Deals" &&
          c.lane === "lost" &&
          !cards.some(
            (x) =>
              x.contact_id === c.contact_id &&
              ["Leads", "Prospects"].includes(x.pipeline),
          ) && (
            <button
              type="button"
              onClick={() =>
                save({
                  contact_id: c.contact_id,
                  pipeline: "Leads",
                  lane: "dormant",
                  clock: "pause",
                  owners: c.owners,
                })
              }
            >
              Reassess as dormant lead
            </button>
          )}
        {c.handover && <small>{c.handover}</small>}
        {(c.suggestion || c.blocked) && (
          <b>{c.blocked || "Review · " + c.suggestion}</b>
        )}
        <button
          type="button"
          className="secondary"
          onClick={() => {
            open(c);
            edit(null);
          }}
        >
          Edit or move
        </button>
        {c.pipeline === "Deals" &&
          c.lane === "won" &&
          !cards.some(
            (x) => x.contact_id === c.contact_id && x.pipeline === "Clients",
          ) && (
            <button
              type="button"
              onClick={() =>
                save({
                  contact_id: c.contact_id,
                  pipeline: "Clients",
                  lane: "active",
                  owners: c.owners,
                })
              }
            >
              Add Client
            </button>
          )}
      </article>
    );
  }
  return (
    <section className="panel tree">
      <fieldset disabled={busy}>
        {contact ? (
          <div className="tree-bar">
            <button
              type="button"
              className={tab ? "secondary" : ""}
              onClick={() => select(false)}
            >
              Classification & relationships
            </button>
            <button
              type="button"
              className={tab ? "" : "secondary"}
              onClick={() => select(true)}
            >
              History
            </button>
          </div>
        ) : (
          <h3>
            {settings
              ? "Tree Configuration"
              : page === "Workflows"
                ? "Stage workflows"
                : page}
          </h3>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <small role="status">{notice}</small>}
        {tab ? (
          <>
            {logs.map((x) => (
              <p key={x.id}>
                {new Date(x.happened).toLocaleString()} ·{" "}
                {team.find((u) => u.id === x.actor)?.email || "System"} ·{" "}
                {x.description}
              </p>
            ))}
            {history}
          </>
        ) : (
          <>
            {contact && !card && !cards.some(c=>c.pipeline==="Prospects") && (
              <form key={lead?.revision || "new"} onSubmit={e=>{
                e.preventDefault();
                const lane=new FormData(e.currentTarget).get("lane");
                if(lead?.lane===lane)return say("Already saved");
                if(lead && !lead.paused_at && !window.confirm("Move this lead and start the destination stage’s enabled rules?"))return;
                save(lead?{id:lead.id,revision:lead.revision,lane}:{contact_id:contact.id,pipeline:"Leads",lane,clock:"pause"});
              }}>
                <div className="tree-bar">
                  <label>Lead stage<select name="lane" required defaultValue={lead?.lane||""}>
                    <option value="">Choose a stage…</option>
                    {lanes.filter(l=>l.pipeline==="Leads"&&!l.archived).map(option)}
                  </select></label>
                  <button>Save lead stage</button>
                </div>
                {!lead&&<small>New leads start paused. Saving a stage does not send email.</small>}
              </form>
            )}
            {campaign && (
              <p>
                Campaign stages are independent of the commercial pipeline.
                Start a sequence from a card after reviewing its recipient.
              </p>
            )}
            {campaign && canManage && (
              <form
                className="tree-bar"
                onSubmit={(e) => {
                  e.preventDefault();
                  const name =
                    "Campaign · " + e.target.elements.campaign.value.trim();
                  if (pipes.includes(name))
                    return fail("Choose another campaign name");
                  run(async () => {
                    await checked(
                      db
                        .from("tree_lanes")
                        .insert(
                          [
                            "New",
                            "Introduction sent",
                            "Interested",
                            "Details sent",
                            "Follow-up due",
                            "Finished",
                          ].map((l, i) => newStage(name, l, i * 10)),
                        ),
                    );
                    choose(name);
                  });
                }}
              >
                <input name="campaign" required placeholder="Campaign name" />
                <button>Create campaign</button>
              </form>
            )}
            {settings && <TreeMap lanes={lanes} editor={editor} manage={canManage} configure={edit} add={p=>edit(newStage(p,"",Math.max(0,...lanes.filter(l=>l.pipeline===p).map(l=>l.position))+10))}/>}
            {((config && !settings) || campaign) && active && (
              <div className="tree-bar">
                <select
                  aria-label="Pipeline"
                  value={active}
                  onChange={(e) => {
                    choose(e.target.value);
                    edit(null);
                    open(null);
                  }}
                >
                  {pipes.map(option)}
                </select>
              </div>
            )}
            {active && !contact && !config && (
              <div className="tree-bar">
                <input
                  type="search"
                  placeholder="Find a card"
                  value={query}
                  onChange={(e) => find(e.target.value)}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={mine}
                    onChange={(e) => filter(e.target.checked)}
                  />{" "}
                  My cards
                </label>
                {page === "Leads" && (
                  <small>
                    New leads start paused. Use Edit or move to select a stage
                    and resume.
                  </small>
                )}
                {page === "Prospects" && (
                  <small>Promote a Hot lead and assign a partner.</small>
                )}
                {page === "Deals" && (
                  <small>Create a deal from the Prospect card.</small>
                )}
              </div>
            )}
            {!config &&
              (contact ||
                (active && !["Prospects", "Deals"].includes(active))) && (
                <form
                  className="tree-bar"
                  onSubmit={(e) => {
                    e.preventDefault();
                    let f = new FormData(e.currentTarget);
                    let dest = contact ? f.get("pipe") : active;
                    let l =
                      lanes.find(
                        (x) => x.pipeline === dest && x.id === roots[dest],
                      ) ||
                      lanes.find((x) => x.pipeline === dest && !x.archived);
                    if (l)
                      save({
                        contact_id: contact?.id || f.get("person"),
                        pipeline: l.pipeline,
                        lane: l.id,
                        clock: l.pipeline === "Leads" ? "pause" : "",
                      });
                  }}
                >
                  {contact ? (
                    <select name="pipe" required aria-label="Add relationship">
                      <option value="">Add another relationship…</option>
                      {pipes
                        .filter(
                          (p) =>
                            !["Leads", "Prospects", "Deals"].includes(p) &&
                            !cards.some(
                              (c) =>
                                c.pipeline === p ||
                                (p === "Leads" && c.pipeline === "Prospects"),
                            ),
                        )
                        .map(option)}
                    </select>
                  ) : (
                    <select name="person" required aria-label="Add contact">
                      <option value="">Choose contact…</option>
                      {contacts
                        .filter(
                          (x) =>
                            !cards.some(
                              (c) =>
                                c.contact_id === x.id &&
                                (c.pipeline === active ||
                                  (active === "Leads" &&
                                    c.pipeline === "Prospects")),
                            ),
                        )
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {title(x)} · {x.email}
                          </option>
                        ))}
                    </select>
                  )}
                  <button>Add to board</button>
                </form>
              )}
            {canManage && active && !contact && !settings && (
              <button
                type="button"
                className="secondary"
                onClick={() => edit(newStage(active))}
              >
                + Stage
              </button>
            )}
            <div ref={anchor} style={{scrollMarginTop:"5rem"}} />{" "}
            {editor && (
              <Editor
                key={editor.pipeline+editor.id}
                row={editor}
                lanes={lanes}
                versions={logs}
                close={() => edit(null)}
                save={(l) =>
                  run(() => checked(db.from("tree_lanes").upsert(l)))
                }
              />
            )}
            {card && (
              <>
                <h4>
                  {title(people.get(card.contact_id))} · {card.pipeline}
                </h4>
                <CardForm
                  key={card.id + card.lane}
                  row={card}
                  team={team}
                  lanes={lanes}
                  save={save}
                  close={() => open(null)}
                />
              </>
            )}
            {campaign && active && (
              <p>
                {list.length} cards · {list.filter((c) => c.paused_at).length}{" "}
                paused ·{" "}
                {list.filter((c) => c.decision === "interested").length} marked
                interested · {list.filter((c) => c.suggestion).length} awaiting
                review
              </p>
            )}
            {contact ? (
              <div className="tree-grid">{list.map(show)}</div>
            ) : settings ? null : (
              <div className={config ? "tree-grid" : "tree-board"}>
                {stages.map((l) => {
                  const items = list.filter((x) => x.lane === l.id);
                  return (
                    <section
                      key={l.id}
                      style={{ borderTop: "4px solid " + l.colour }}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const c = list.find(
                          (x) => x.id === e.dataTransfer.getData("text/plain"),
                        );
                        if (
                          c &&
                          c.lane !== l.id &&
                          window.confirm(
                            "Move to " +
                              l.label +
                              " and start its enabled rules?",
                          )
                        )
                          save({ id: c.id, revision: c.revision, lane: l.id });
                      }}
                    >
                      <h4>
                        {l.label} · {items.length}
                        {l.archived ? " · Archived" : ""}
                      </h4>
                      <small>
                        {l.mode} ·{" "}
                        {l.duration ? l.duration + " " + l.unit : "No limit"} ·{" "}
                        {l.enabled ? l.steps.length + " steps" : "Workflow off"}
                      </small>
                      {canManage && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            edit(l);
                            open(null);
                          }}
                        >
                          Configure
                        </button>
                      )}
                      {!config && items.map(show)}
                    </section>
                  );
                })}
              </div>
            )}
          </>
        )}
      </fieldset>
    </section>
  );
}

export function Assignments({ db, org, user, contacts, onNavigate }) {
  const [items, set] = useState([]);
  useEffect(() => {
    let mounted = true;
    rows(db, org, "tree_schedule")
      .then((cards) => {
        if (mounted)
          set(
            cards.filter(
              (c) =>
                c.owners.includes(user) && !["won", "lost"].includes(c.lane),
            ),
          );
      })
      .catch(() => {
        if (mounted) set([]);
      });
    return () => {
      mounted = false;
    };
  }, [org, user]);
  const people = new Map(contacts.map((c) => [c.id, c]));
  const visible = items.filter((x) => people.has(x.contact_id));
  if (!visible.length) return null;
  return (
    <section className="panel tree">
      <h3>Assigned to you · {visible.length}</h3>
      {visible.map((c) => (
        <article key={c.id}>
          <button
            type="button"
            className="text-button"
            onClick={() => onNavigate?.("Contacts", c.contact_id)}
          >
            {title(people.get(c.contact_id))} · {c.pipeline} · {c.label}
          </button>
          <small>
            {c.handover}{" "}
            {c.paused_at ? "Paused" : c.due ? "Due " + date(c.due) : ""}{" "}
            {c.suggestion}
          </small>
        </article>
      ))}
    </section>
  );
}

function TreeMap({lanes,editor,manage,configure,add}) {
  const [branch,expand]=useState("Leads");
  const live=p=>lanes.filter(l=>l.pipeline===p&&!l.archived);
  const campaigns=[...new Set(lanes.filter(l=>l.pipeline.startsWith("Campaign · ")).map(l=>l.pipeline))];
  const node=l=>{
    const target=live(l.pipeline).find(x=>x.id===l.destination)?.label || l.destination;
    const selected=editor?.pipeline===l.pipeline&&editor?.id===l.id;
    return <button key={l.pipeline+l.id} type="button" className="tm-node" style={{'--ink':l.colour}} disabled={!manage} aria-pressed={selected} onClick={()=>configure(l)}>
      <span><b>{l.label}</b>{manage&&<span aria-hidden="true">⚙</span>}</span>
      <small>{l.duration?l.duration+' '+(l.duration===1?l.unit.replace(/s$/,''):l.unit):'No time limit'} · {l.mode}</small>
      {target&&<small>{l.signal==='elapsed'?'':l.signal+' '}→ {target}{l.approval?' · approval':''}</small>}
      {l.enabled&&<small>{l.steps.length} workflow steps</small>}
    </button>
  };
  const plus=p=>manage&&<button className="tm-add" type="button" onClick={()=>add(p)}>+ Stage in {p}</button>;
  const sales=branch==='Leads';
  const dormant=live("Leads").find(l=>l.id==='dormant');
  return <div className="tm">
    <p>{manage?'Select a branch, then a stage to edit its timing, triggers and workflow.':'Select a branch to see stage timing and triggers.'}</p>
    <div className="tm-root">Contacts</div>
    <div className="tm-branches">
      {['Leads','Clients','Partnerships','Investors'].map(p=><div key={p}><button type="button" aria-pressed={branch===p} onClick={()=>expand(p)}>{p}</button></div>)}
    </div>
    {sales?<div className="tm-path">
      <section><h4>Leads</h4>{live('Leads').filter(l=>l.id!=='dormant').map(node)}{plus('Leads')}</section>
      <aside><b>On hold</b>{dormant&&node(dormant)}<small>Reactivate when ready.</small></aside>
      <section><h4>Prospects</h4>{live('Prospects').map(node)}{plus('Prospects')}</section>
      <aside><b>Partners</b><small>Assign a Listmaker user as primary owner. Co-owners are optional.</small></aside>
      <section><h4>Deals</h4>{live('Deals').filter(l=>!['won','lost'].includes(l.id)).map(node)}{plus('Deals')}</section>
      <aside><b>Partners</b><small>Ownership carries over from the prospect.</small></aside>
      <section className="tm-end">{['won','lost'].map(id=>{
        const l=live('Deals').find(x=>x.id===id);
        return l&&<div key={id}>{node(l)}<strong>{id==='won'?'↓ Add Client':'↓ Reassess'}</strong></div>
      })}</section>
    </div>:<div className="tm-single"><h4>{branch}</h4>{live(branch).map(node)}{plus(branch)}</div>}
    {campaigns.map(p=><details key={p}><summary>{p}</summary><div className="tm-single">{live(p).map(node)}{plus(p)}</div></details>)}
    {lanes.some(l=>l.archived)&&<details><summary>Archived stages</summary>{lanes.filter(l=>l.archived).map(node)}</details>}
  </div>
}

import React, { useEffect, useState } from "react";

const stages = ["Noted", "Working on", "Deployed"];
export function useWorkspaceAdmin(db, org, user) {
  const [access, set] = useState(null);
  useEffect(() => {
    let active = true;
    set(null);
    if (org && user)
      (async () => {
        try {
          const { data, error } = await db
            .from("organization_members")
            .select("role")
            .eq("organization_id", org)
            .eq("user_id", user)
            .maybeSingle();
          if (active)
            set({
              org,
              user,
              allowed: !error && ["owner", "admin"].includes(data?.role),
            });
        } catch {
          if (active) set({ org, user, allowed: false });
        }
      })();
    return () => {
      active = false;
    };
  }, [db, org, user]);
  return access?.org === org && access?.user === user ? access.allowed : null;
}
export default function FeatureRequests({ db, org }) {
  const [rows, list] = useState([]),
    [headline, title] = useState(""),
    [description, describe] = useState(""),
    [bundle, group] = useState(""),
    [filter, show] = useState(""),
    [stage, view] = useState(""),
    [busy, lock] = useState(true),
    [error, report] = useState("");
  const bundles = [
    ...new Set(rows.map((r) => r.bundle).filter(Boolean)),
  ].sort();
  const visible = rows.filter(
    (r) => (!filter || r.bundle === filter) && (!stage || r.status === stage),
  );
  async function refresh() {
    const all = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await db
        .from("feature_requests")
        .select("*")
        .eq("organization_id", org)
        .order("created_at", { ascending: false })
        .order("id")
        .range(start, start + 499);
      if (error) throw error;
      all.push(...data);
      if (data.length < 500) break;
    }
    list(all);
  }
  async function run(fn) {
    lock(true);
    report("");
    try {
      await fn();
    } catch (e) {
      report(
        e.code === "PGRST205"
          ? "Install the Feature Requests SQL migration to enable this page."
          : e.message,
      );
    } finally {
      lock(false);
    }
  }
  useEffect(() => {
    run(refresh);
  }, []);
  function add(e) {
    e.preventDefault();
    if (!headline.trim() || !description.trim()) return;
    run(async () => {
      const { error } = await db
        .from("feature_requests")
        .insert({
          organization_id: org,
          headline: headline.trim(),
          description: description.trim(),
          bundle: bundle.trim(),
        });
      if (error) throw error;
      title("");
      describe("");
      show("");
      view("");
      await refresh();
    });
  }
  function change(row, patch) {
    if (
      !patch &&
      !window.confirm("Delete “" + row.headline + "”? This cannot be undone.")
    )
      return;
    run(async () => {
      const table = db.from("feature_requests");
      const { data, error } = await (
        patch ? table.update(patch) : table.delete()
      )
        .eq("organization_id", org)
        .eq("id", row.id)
        .select("id");
      if (error) throw error;
      if (!data?.length)
        throw Error("This request is unavailable. Refresh the page.");
      if (!patch || patch.bundle !== undefined) show("");
      await refresh();
    });
  }
  function updateBundle(status) {
    const target = rows.filter((r) => r.bundle === filter);
    if (
      !filter ||
      !status ||
      !window.confirm(
        "Set all " +
          target.length +
          " requests in “" +
          filter +
          "” to " +
          status +
          "?",
      )
    )
      return;
    run(async () => {
      const { error } = await db
        .from("feature_requests")
        .update({ status })
        .eq("organization_id", org)
        .eq("bundle", filter);
      if (error) throw error;
      view("");
      await refresh();
    });
  }
  return (
    <section className="panel">
      <h3>New feature request</h3>
      <form onSubmit={add}>
        <label>
          Headline
          <input
            required
            maxLength={140}
            value={headline}
            onChange={(e) => title(e.target.value)}
            placeholder="What should Listmaker do?"
          />
        </label>
        <label>
          Short description
          <textarea
            required
            maxLength={1000}
            value={description}
            onChange={(e) => describe(e.target.value)}
            placeholder="Describe the change and who it helps."
          />
        </label>
        <datalist id="request-bundles">
          {bundles.map((b) => (
            <option key={b} value={b} />
          ))}
        </datalist>
        <label>
          Release bundle (optional)
          <input
            list="request-bundles"
            maxLength={80}
            value={bundle}
            onChange={(e) => group(e.target.value)}
            placeholder="Choose or name a bundle"
          />
        </label>
        <button disabled={busy || !headline.trim() || !description.trim()}>
          Add request
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <h3>Request overview · {rows.length}</h3>
      <div className="contact-controls">
        {["", ...stages].map((s) => (
          <button
            key={s}
            className={stage === s ? "" : "secondary"}
            aria-pressed={stage === s}
            onClick={() => view(s)}
          >
            {s || "All"} (
            {
              rows.filter(
                (r) =>
                  (!s || r.status === s) && (!filter || filter === r.bundle),
              ).length
            }
            )
          </button>
        ))}
      </div>
      <div className="form-grid">
        <label>
          Filter by bundle
          <select value={filter} onChange={(e) => show(e.target.value)}>
            <option value="">All bundles</option>
            {bundles.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </label>
        {filter && (
          <label>
            Update entire bundle
            <select
              value=""
              disabled={busy}
              onChange={(e) => updateBundle(e.target.value)}
            >
              <option value="">Choose status</option>
              {stages.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!busy && !visible.length && (
        <p>
          {rows.length
            ? "No requests match this filter."
            : "No requests yet. New requests start as Noted."}
        </p>
      )}
      {visible.map((r) => (
        <article
          key={r.id}
          className="record"
          style={{ overflowWrap: "anywhere" }}
        >
          <h4>{r.headline}</h4>
          <small>
            {new Date(r.created_at).toLocaleDateString()} · {r.status}
          </small>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.description}</p>
          <div className="form-grid">
            <label>
              Status
              <select
                disabled={busy}
                value={r.status}
                onChange={(e) => change(r, { status: e.target.value })}
              >
                {stages.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <form
              key={r.bundle}
              onSubmit={(e) => {
                e.preventDefault();
                change(r, {
                  bundle: e.currentTarget.elements.bundle.value.trim(),
                });
              }}
            >
              <label>
                Release bundle
                <input
                  list="request-bundles"
                  name="bundle"
                  maxLength={80}
                  defaultValue={r.bundle}
                />
              </label>
              <button className="secondary" disabled={busy}>
                Save bundle
              </button>
            </form>
          </div>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => change(r, null)}
          >
            Delete
          </button>
        </article>
      ))}
    </section>
  );
}

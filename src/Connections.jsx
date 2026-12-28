import React, { useState } from "react";
const name = (c) =>
  [c?.first_name, c?.last_name].filter(Boolean).join(" ") ||
  c?.email ||
  "Unavailable contact";

export function Related({ links, person, contacts, open, active = false }) {
  const groups = [
    ["through", "Leads received"],
    ["to", "Leads referred"],
    ["investment", "Investors"],
  ];
  return groups.map(([kind, label]) => {
    const items = links.filter(
      (l) => l.target_id === person && l.kind === kind,
    );
    if (!items.length)
      return active && kind !== "investment" ? (
        <small key={kind}>{label} · 0</small>
      ) : null;
    return (
      <details key={kind}>
        <summary>
          {label} · {new Set(items.map((l) => l.contact_id)).size}
        </summary>
        {items.map((l) => (
          <Reference key={l.id} id={l.contact_id} {...{ contacts, open, l }} />
        ))}
      </details>
    );
  });
}
function Reference({ id, contacts, open, l }) {
  const c = contacts.find((x) => x.id === id);
  return (
    <div>
      <button
        type="button"
        className="text-button"
        disabled={!c}
        onClick={() => open("Contacts", id)}
      >
        {name(c)}
      </button>{" "}
      <small>{new Date(l.created_at).toLocaleDateString()}</small>
    </div>
  );
}
function Picker({ label, options, save }) {
  const [q, search] = useState(""),
    [id, choose] = useState("");
  const list = options.filter((c) =>
    [name(c), c.email].join(" ").toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <form
      className="tree-bar"
      onSubmit={(e) => {
        e.preventDefault();
        if (id) save(id);
      }}
    >
      {options.length > 8 && (
        <input
          type="search"
          value={q}
          placeholder={"Search · " + label}
          onChange={(e) => {
            search(e.target.value);
            choose("");
          }}
        />
      )}
      <label>
        {label}
        <select required value={id} onChange={(e) => choose(e.target.value)}>
          <option value="">Choose contact…</option>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {name(c)} {c.email}
            </option>
          ))}
        </select>
      </label>
      <button disabled={!id}>Save</button>
    </form>
  );
}
export default function Connections({
  contacts,
  contact,
  cards,
  all,
  links,
  open,
  link,
}) {
  const sales = cards.find((c) => ["Leads", "Prospects"].includes(c.pipeline));
  const investor = cards.find((c) => c.pipeline === "Investors");
  const network = cards.some(
    (c) => c.pipeline === "Network" && c.lane === "active",
  );
  const refs = links.filter((l) => l.contact_id === contact.id);
  return (
    <>
      <Related
        {...{ links, contacts, open }}
        person={contact.id}
        active={network}
      />
      {[
        ["through", "Referred through"],
        ["to", "Referred to"],
        ["investment", "Investment in"],
      ].map(([kind, label]) => {
        const inv = kind === "investment",
          card = inv ? investor : sales;
        const items = refs.filter((l) => l.kind === kind);
        if (!card && !items.length) return null;
        const targets = new Set(
          all
            .filter((c) =>
              inv
                ? c.pipeline === "Clients"
                : c.pipeline === "Network" && c.lane === "active",
            )
            .map((c) => c.contact_id),
        );
        const options = contacts.filter(
          (c) => c.id !== contact.id && targets.has(c.id),
        );
        return (
          <details key={kind} className="card-extra">
            <summary>
              {label} ·{" "}
              {items.length
                ? items
                    .map((l) =>
                      name(contacts.find((c) => c.id === l.target_id)),
                    )
                    .join(", ")
                : inv
                  ? "Client"
                  : "Network"}
            </summary>
            {items.map((l) => (
              <Reference
                key={l.id}
                id={l.target_id}
                {...{ contacts, open, l }}
              />
            ))}
            {card && !(kind === "to" && card.lane === "referred") && (
              <>
                <small>
                  {inv
                    ? "Select a Client before saving Investment committed."
                    : "Choose an active Network contact."}
                </small>
                {options.length > 0 && (
                  <Picker
                    key={items.length}
                    {...{ label, options }}
                    save={(id) => {
                      if (
                        kind === "to" &&
                        !window.confirm(
                          "Move this " +
                            (card.pipeline === "Prospects"
                              ? "Prospect"
                              : "Lead") +
                            " to Referred Lead and stop all automation for this contact?",
                        )
                      )
                        return;
                      link(kind, id, card.revision);
                    }}
                  />
                )}
              </>
            )}
          </details>
        );
      })}
    </>
  );
}

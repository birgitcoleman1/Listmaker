import { matchRows } from "./cleaner.js";

const norm = (v) =>
  String(v || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const person = (r) =>
  norm([r.first_name, r.last_name].filter(Boolean).join(" "));
const sameIdentity = (a, b) =>
  a.email && norm(a.email) === norm(b.email) && person(a) === person(b);
const plainName = /^[\p{L}][\p{L}’'.-]*(?: [\p{L}][\p{L}’'.-]*){1,3}$/u;

// A later conflict must also hold back the first occurrence.
export function planRun(rows, contacts, companies, workspace) {
  const matched = matchRows(rows, contacts);
  const conflicts = new Set();
  const firms = new Map();
  for (const c of companies) {
    const k = norm(c.name);
    firms.set(k, (firms.get(k) || 0) + 1);
  }
  for (const r of matched)
    for (const m of r.matches) {
      if (!m.crm) {
        conflicts.add(m.id);
        conflicts.add(r.id);
      }
    }
  return matched.map(({ matches, ...r }) => {
    if (r.type === "Excluded") return r;
    if (r.workspace === "Unassigned" && !/non-bb/i.test(r.sheet))
      r.workspace = workspace;
    const hold = (why) => ({ ...r, why });
    if (!workspace || r.workspace !== workspace) return hold("Check workspace");
    if (r.type === "Lost & Found") return hold("Incomplete record");
    const split = r.warning === "Split names" && r.matchedPersonalEmail;
    if (!r.header || (r.warning && !split))
      return hold(r.warning || "Check columns");
    if (conflicts.has(r.id)) return hold("Repeated in workbook");
    if (
      r.company &&
      (/@|https?:|->|[?\n]|\b(?:follow up|check with|send|todo|unknown|tbd)\b/i.test(
        r.company,
      ) ||
        r.company.length > 75 ||
        !/\p{L}|\p{N}/u.test(r.company) ||
        /^(?:na company|n\/a)$|\s!{2,}|\b(?:urgent|remind me|call back|do not contact)\b/i.test(
          r.company,
        ) ||
        firms.get(norm(r.company)) > 1)
    )
      return hold("Check company");
    if (r.type === "Company") {
      if (
        !r.company ||
        r.original.filter(Boolean).length !== 1 ||
        r.task ||
        r.deal
      )
        return hold("Check company details");
    } else if (r.type === "Contact") {
      const personalInbox =
        r.expanded &&
        r.fromEmail &&
        r.company &&
        r.email &&
        norm(r.first_name) === norm(r.email).split("@")[0];
      if (
        !r.first_name ||
        (!personalInbox && (!r.last_name || !plainName.test(person(r)))) ||
        /\b(?:vc|capital|ventures|partners|foods|brands|beverage|company|consulting|group|team|sales|marketing|admin|contact|unknown|info|support|manager|founder|assistant|llc|inc|follow|check|send|please|reach|outreach|email|tbd)\b/i.test(
          person(r),
        ) ||
        person(r) === norm(r.company)
      )
        return hold("Check name");
      if (
        !r.email &&
        ((/^[A-Z]{2,}$/.test(r.last_name) && r.last_name.length < 4) ||
          r.last_name.length < 2 ||
          r.first_name.length < 2)
      )
        return hold("Check initials");
      if (!r.email && !r.company) return hold("Missing company or email");
      if (r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))
        return hold("Check email");
      const addresses = r.notes.match(/[\w.%+'-]+@[\w.-]+\.[a-z]{2,}/gi) || [];
      if (
        !r.expanded &&
        !split &&
        addresses.some((a) => norm(a) !== norm(r.email))
      )
        return hold("Check email ownership");
      if (matches.length) {
        if (
          matches.length !== 1 ||
          !matches[0].crm ||
          !sameIdentity(r, matches[0]) ||
          /^(info|hello|office|vc|capital|ventures|partners|foods|brands|beverage|company|consulting|group|team|sales|contact)@/i.test(
            r.email,
          )
        )
          return hold("Confirm CRM match");
        r.link = "crm:" + matches[0].id;
      }
    } else return hold("Check event");
    return { ...r, automatic: true };
  });
}

// Only isolate record-level failures. Never retry network, permission or schema errors in a loop.
export async function executeRun(plan, write, progress = () => {}) {
  const clear = plan.filter((r) => r.automatic && !r.done);
  const totals = { imported: 0, skipped: 0 };
  async function batch(group) {
    const { data, error } = await write(
      group.map((r) => ({ ...r, approved: true })),
    );
    if (error) {
      if (
        !["23505", "22001", "23514"].includes(error.code) &&
        !(
          error.code === "P0001" &&
          /Email already exists|Check name or email|Invalid or unavailable match/.test(
            error.message,
          )
        )
      )
        throw error;
      if (group.length === 1) {
        group[0].automatic = false;
        group[0].why = "Check conflicting CRM details";
        return;
      }
      const mid = Math.floor(group.length / 2);
      await batch(group.slice(0, mid));
      await batch(group.slice(mid));
      return;
    }
    totals.imported += data.imported;
    totals.skipped += data.skipped;
    for (const r of group) r.done = "Processed";
    progress(totals.imported + totals.skipped, clear.length);
  }
  for (let i = 0; i < clear.length; i += 100)
    await batch(clear.slice(i, i + 100));
  return totals;
}

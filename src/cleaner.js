import {
  sharedInbox,
  coworkers,
  addresses,
  selectAddress,
  nameMatches,
} from "./lead-email.js";
import { normalizeHeader } from "./import-model.js";
const clean = (x) => String(x ?? "").trim();
const key = (x) => clean(x).toLowerCase().replace(/\s+/g, " ");
const mail = /[\w.%+'-]+@[\w.-]+\.[a-z]{2,}/gi;
const distinct = (xs) => [...new Set(xs.filter(Boolean))];
const labels = {
  company: "company",
  companyname: "company",
  organization: "company",
  business: "company",
  employer: "company",
  name: "first_name",
  fullname: "first_name",
  contactname: "first_name",
  first: "first_name",
  firstname: "first_name",
  person: "first_name",
  contact: "first_name",
  contacts: "first_name",
  last: "last_name",
  lastname: "last_name",
  surname: "last_name",
  email: "email",
  emailaddress: "email",
  workemail: "email",
  emails: "email",
  emailaddresses: "email",
  businessmail: "email",
  contactemail: "email",
  phone: "phone",
  mobile: "phone",
  telephone: "phone",
  phonenumber: "phone",
  title: "job_title",
  jobtitle: "job_title",
  role: "job_title",
  location: "location",
  city: "location",
  source: "source",
  leadsource: "source",
  notes: "notes",
  comments: "notes",
  event: "event",
  conference: "event",
  companies: "company",
  brands: "company",
  brand: "company",
  clients: "company",
  people: "first_name",
  names: "first_name",
  companycontact: "first_name",
  followups: "task",
  followup: "task",
  bbpartner: "partner_referrals",
  status: "outreach_status",
  opportunity: "deal",
};
export function eventsFor(text) {
  const match = clean(text).match(
    /^(bevnet|bcb|top\s*shelf|expo\s*west|newtopia|rooted\s*expo|grocer\s*popup|.+?conference|.+?meetup)[ +'-]*(\d{2,4})?(?:\+(\d{2,4}))?$/i,
  );
  if (!match)
    return /^(?:.+ summit|.+ festival(?: .+)?|BCBrooklyn)$/i.test(clean(text))
      ? [clean(text)]
      : [];
  const base =
    {
      bevnet: "BevNet",
      bcb: "BCB",
      topshelf: "Top Shelf",
      expowest: "Expo West",
    }[normalizeHeader(match[1])] || match[1];
  return match[2]
    ? match
        .slice(2)
        .filter(Boolean)
        .map((y) => base + " " + (y.length === 2 ? "20" : "") + y)
    : [base];
}
export function classify(name) {
  if (/^(log|lukas|admin|personal|instructions)$/i.test(name.trim()))
    return "Excluded";
  if (/^conf\b/i.test(name)) return "Event directory";
  if (eventsFor(name).length || /ffs|mistaconf/i.test(name))
    return "Conference";
  if (/partners|collective|collaborator/i.test(name)) return "Partners";
  if (/investor/i.test(name)) return "Investors";
  if (/pipeline/i.test(name)) return "Pipeline";
  if (/outreach|mailing/i.test(name)) return "Outreach";
  if (/leads/i.test(name)) return "Leads";
  return "Relationships";
}
const role =
  /^(?:co[ -]?)?(?:founder|fonder|owner|ceo|coo|cmo|cto|vp|sales|vertrieb|president|director|partner|brand ambassador|export manager|manager|distiller)\b/i;
function title(value) {
  return value
    .split(/[,()]/)
    .map(clean)
    .filter((v) => role.test(v))
    .join(", ");
}
function people(value) {
  const name = value
    .replace(mail, "")
    .replace(/:\s*(?=$|[+&,;])/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+[-–]\s+[^,]+/g, "")
    .replace(/[<>]/g, "")
    .split(/\s+(?:via\b|->|– | - )/i)[0]
    .trim();
  if (
    !name ||
    /\b(inc|llc|foods|brands|company|ventures|group|beverages|partners|gmbh)\b/i.test(
      name,
    )
  )
    return [];
  const parts = name
    .split(/\s*(?:[+;&\n]|\band\b|\s\/\s)\s*|,/i)
    .map(clean)
    .filter(Boolean);
  return parts.filter(
    (p) =>
      !role.test(p) &&
      p.length < 65 &&
      p.split(/\s+/).length <= 5 &&
      /^[\p{L}.'’ -]+$/u.test(p) &&
      !/^(unknown|tbd|none|sent|pending|yes|no|contact|name|n.a)$/i.test(p),
  );
}
function ranges(cells, map) {
  const starts = [0],
    seen = new Set();
  map.forEach((field, i) => {
    if (!["company", "first_name"].includes(field)) return;
    if (seen.has(field)) {
      starts.push(i);
      seen.clear();
    }
    seen.add(field);
  });
  return starts.map((start, i) => [start, starts[i + 1] ?? Infinity]);
}
function layout(sheet, kind) {
  if (kind === "Event directory") return [[0, Infinity, ["event", "location"]]];
  if (kind === "Investors")
    return [
      [0, 6, ["first_name", "company"]],
      [6, Infinity, ["first_name", "company"]],
    ];
  if (sheet === "ACF")
    return [
      [0, 6, ["company", "first_name"]],
      [6, Infinity, ["company", "first_name"]],
    ];
  if (sheet === "PaulRatner")
    return [
      [0, 4, ["company", "first_name"]],
      [4, 8, ["company", "first_name"]],
      [8, Infinity, ["first_name"]],
    ];
  if (sheet === "LILeads")
    return [[0, Infinity, ["", "company", "first_name", "email"]]];
  return [[0, Infinity, ["company", "first_name"]]];
}
export function analyzeBook(book, file) {
  const out = [];
  for (const { name: sheet, matrix, links = {} } of book) {
    const kind = classify(sheet);
    let blocks = layout(sheet, kind),
      header = 0;
    matrix.forEach((raw, i) => {
      const cells = raw.map(clean);
      if (!cells.some(Boolean) && !links[i]) return;
      const map = cells.map((v) =>
        Object.hasOwn(labels, normalizeHeader(v))
          ? labels[normalizeHeader(v)]
          : "",
      );
      if (
        kind === "Event directory" &&
        i === 0 &&
        /^(name|description)$/i.test(cells[0])
      )
        return;
      if (
        !cells.some((v) => v.includes("@")) &&
        !links[i] &&
        kind !== "Excluded" &&
        kind !== "Event directory" &&
        map.some((f) => ["first_name", "company", "email"].includes(f)) &&
        (map.filter(Boolean).length >= 2 ||
          (cells.filter(Boolean).length === 1 && map.includes("company")))
      ) {
        header = i + 1;
        blocks = ranges(cells, map).map(([a, b]) => [a, b, map.slice(a, b)]);
        return;
      }
      for (const [start, end, fields] of blocks) {
        const values = cells.slice(start, end);
        const targets = Object.entries(links[i] || {})
          .filter(([col]) => +col >= start && +col < end)
          .map(([, link]) => link);
        if (!values.some(Boolean) && !targets.length) continue;
        const get = (f) => values[fields.indexOf(f)] || "";
        const text = values.filter(Boolean).join(" · ");
        const emails = addresses(...values, ...targets);
        let company = get("company"),
          rawPerson = get("first_name"),
          shifted = false;
        const source = get("source"),
          directory = kind === "Event directory";
        // Some lists change column order without a new header.
        if (emails.length && !directory && kind !== "Excluded") {
          const emailIndex = values.findIndex((v) => addresses(v).length);
          const before = values
            .slice(0, emailIndex)
            .map((v, j) => ({ v, j }))
            .filter(({ v }) => v);
          const paired = before.slice(-2);
          const named = paired.filter(
            ({ v }) => nameMatches(v, emails) && people(v).length === 1,
          );
          if (
            named.length === 1 &&
            paired.length === 2 &&
            named[0].v !== rawPerson &&
            (!header || named[0].v === company) &&
            !nameMatches(rawPerson, emails)
          ) {
            rawPerson = named[0].v;
            company = paired.find((x) => x !== named[0]).v;
            shifted = true;
          }
          const embedded = values.find((v) => /^[^@<>]+<[^>]+@[^>]+>/.test(v));
          if (
            embedded &&
            (!header || !rawPerson) &&
            people(embedded).length === 1
          ) {
            rawPerson = embedded;
            if (company === embedded) company = "";
            shifted = true;
          }
        }
        const names = kind === "Excluded" ? [] : people(rawPerson);
        // A column containing only a list of addresses can lack a heading.
        const addressList = (v) =>
          addresses(v).length > 0 &&
          !v.replace(mail, "").replace(/\b(?:and|or)\b|[\s,;|&<>/]+/gi, "");
        const direct = addresses(
          ...values.filter(
            (v, j) =>
              fields[j] === "email" ||
              v === rawPerson ||
              (!fields[j] && addressList(v)),
          ),
          ...targets,
        );
        const history = values
          .filter((v) =>
            /\b(sent|emailed|met|called|replied|connected|messaged|spoke|meeting|outreach)\b/i.test(
              v,
            ),
          )
          .join(" · ");
        const task =
          get("task") ||
          values.find((v) =>
            /follow[ -]?up|reach out|schedule call/i.test(v),
          ) ||
          "";
        const deal =
          get("deal") ||
          values.find((v) =>
            /\b(proposal|negotiation|contract|opportunity)\b/i.test(v),
          ) ||
          "";
        const relation =
          get("partner_referrals") ||
          values.find((v) =>
            /\b(via|intro\w*|referred|referral|partner)\b|->/i.test(v),
          ) ||
          "";
        const events = distinct([
          ...(kind === "Conference" ? eventsFor(sheet) : []),
          ...eventsFor(source),
          get("event"),
        ]);
        const workspace =
          /ListMaker_BS/i.test(file) || /\bBS lead\b/i.test(text)
            ? "BeyondSpirits"
            : /ClientsOverview/i.test(file) && sheet !== "Non-BB"
              ? "BeyondBrands"
              : "Unassigned";
        const excluded =
          kind === "Excluded" ||
          /internship|volunteering|do not contact|unsubscribe/i.test(text);
        const ambiguous = eventsFor(sheet).length > 1;
        const choices = names.length ? [...names] : [""];
        // In a pair like "Alex & June Smith", share the one supplied surname.
        const supplied = names.filter((name) => /\s/.test(name));
        const family =
          names.length === 2 && supplied.length === 1 && !get("last_name")
            ? supplied[0].split(/\s+/).slice(1).join(" ")
            : "";
        const assigned = choices.map((_, n) =>
          selectAddress(
            names,
            n,
            emails,
            /[+&;]|\band\b/i.test(rawPerson.replace(/\([^)]*\)/g, ""))
              ? []
              : direct,
          ),
        );
        const commonInbox =
          names.length > 1 &&
          emails.length === 1 &&
          addresses(get("email")).includes(emails[0]) &&
          sharedInbox.test(emails[0].split("@")[0]);
        if (commonInbox) assigned.fill(emails[0]);
        const verifiedSplit =
          commonInbox ||
          (names.length > 1 &&
            emails.length === names.length &&
            direct.length === emails.length &&
            new Set(assigned).size === names.length &&
            assigned.every((address, index) => {
              const first = key(names[index].split(/\s+/)[0]);
              return (
                address && first.length >= 3 && address.split("@")[0] === first
              );
            }));
        // A missing address is not ambiguous when all available addresses
        // have unique owners and the remaining people have explicit full names.
        const partialGroup =
          names.length > 1 &&
          emails.length < names.length &&
          !commonInbox &&
          names.every((name) => /\s/.test(name)) &&
          emails.every(
            (a) =>
              direct.includes(a) &&
              assigned.filter((x) => x === a).length === 1 &&
              nameMatches(names[assigned.indexOf(a)], [a]),
          );
        const extras =
          excluded || directory
            ? []
            : coworkers(values, emails, names, assigned, company);
        const expanded =
          extras.length > 0 &&
          new Set([...assigned, ...extras.map((x) => x.email)]).size ===
            emails.length;
        for (const extra of extras) {
          choices.push(extra.first);
          assigned.push(extra.email);
        }
        choices.forEach((name, n) => {
          const fromEmail =
            extras.length > 0 && n >= choices.length - extras.length;
          const [first_name, ...rest] = name.split(/\s+/);
          const email = assigned[n];
          const inferredSurname = !fromEmail && !rest.length && !!family;
          const type = excluded
            ? "Excluded"
            : directory && get("event")
              ? "Event"
              : name
                ? "Contact"
                : company &&
                    !get("first_name") &&
                    company.length < 95 &&
                    !/@|https?:|->|^go through/i.test(company)
                  ? "Company"
                  : "Lost & Found";
          out.push({
            id: [sheet, i + 1, start + 1, n].join(":"),
            file,
            sheet,
            row: i + 1,
            column: start + 1,
            header,
            kind,
            workspace,
            type,
            original: values,
            first_name,
            last_name: fromEmail
              ? ""
              : get("last_name") || rest.join(" ") || family,
            fromEmail,
            expanded,
            inferredSurname,
            missingGroupEmail: partialGroup && !email,
            matchedPersonalEmail:
              names.length > 1 &&
              !!email &&
              direct.includes(email) &&
              (commonInbox || nameMatches(name, [email])),
            company,
            email,
            emailCandidates: emails,

            phone: fromEmail ? "" : get("phone"),
            job_title: fromEmail
              ? ""
              : get("job_title") ||
                (names.length === 1 ? title(get("first_name")) : ""),
            location: get("location"),
            source: source || sheet,
            events: ambiguous ? "" : events.join("; "),
            editions: ambiguous ? events.join("; ") : "",
            relationship:
              relation ||
              (["Partners", "Investors", "Relationships"].includes(kind)
                ? kind + " · " + sheet
                : ""),
            history,
            task,
            deal,
            notes: text,
            status: get("outreach_status"),
            approved: false,
            warning: [
              values.some((v) => /[^\s@]+@[^\s@]+@[^\s@]+/.test(v))
                ? "Malformed email"
                : "",
              inferredSurname && !verifiedSplit
                ? "Confirm shared surname and email"
                : "",
              shifted ? "Check changed columns" : "",
              !expanded && email && !direct.includes(email)
                ? "Check email in notes"
                : "",
              !expanded &&
              emails.length > 1 &&
              (extras.length || names.length === 1)
                ? "Check multiple addresses"
                : "",
              !header && !directory ? "Inferred columns" : "",
              ambiguous ? "Choose edition · " + events.join(" or ") : "",
              emails.length && !email && !partialGroup
                ? "Check unassigned email"
                : "",
              names.length > 1 ? "Split names" : "",
              !name && get("first_name") ? "Unclear person" : "",
            ]
              .filter(Boolean)
              .join(" · "),
          });
        });
      }
    });
  }
  return out;
}
export function matchRows(rows, contacts, separateEmails = false) {
  const index = new Map();
  function keys(r) {
    const full = [key(r.first_name), key(r.last_name)].join(" ");
    return distinct([
      ...(r.additional_emails || []).map((e) => "mail:" + key(e)),
      r.email && "mail:" + key(r.email),
      r.last_name && "name:" + full,
      r.phone &&
        r.phone.replace(/\D/g, "").length >= 8 &&
        "tel:" + r.phone.replace(/\D/g, ""),
      r.first_name && r.company && "firm:" + full + "|" + key(r.company),
    ]);
  }
  function add(r) {
    for (const k of keys(r)) {
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(r);
    }
  }
  contacts.forEach((c) => add({ ...c, crm: true }));
  return rows.map((r) => {
    if (r.type !== "Contact") return { ...r, matches: [] };
    const matches = distinct(keys(r).flatMap((k) => index.get(k) || []));
    add(r);
    if (separateEmails && r.email) {
      const other = matches.filter(
        (m) =>
          ![m.email, ...(m.additional_emails || [])].some(
            (a) => key(a) === key(r.email),
          ),
      );
      if (other.length !== matches.length)
        return {
          ...r,
          matches: other,
          separate: (other.length === 0 && !r.link) || r.separate,
        };
    }
    return { ...r, matches };
  });
}

export function cleanLeads(items) {
  return items
    .filter(
      (r) => r.type === "Contact" && (r.done === "Processed" || r.approved),
    )
    .map((r) => ({
      first_name: r.first_name,
      last_name: r.last_name,
      email: r.email,
      company: r.company,
      phone: r.phone,
      job_title: r.job_title,
      location: r.location,
      source: r.source,
      events: r.events,
      follow_up: r.task,
      notes: r.notes,
      sheet: r.sheet,
      row: r.row,
      workspace: r.workspace,
    }));
}

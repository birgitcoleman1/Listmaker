// Scan a single table segment, never the adjacent table on the same row.
const pattern =
  /(?<![\w@.%+'-])[\w%+'-]+(?:\.[\w%+'-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?![\w@-]|\.[a-z0-9])/gi;
export function addresses(...values) {
  return [
    ...new Set(
      values
        .flatMap(
          (value) =>
            String(value || "")
              .replace(/[\u200b\ufeff]/g, "")
              .replace(/\s*@\s*(?=[a-z0-9-]+\.[a-z])/gi, "@")
              .match(pattern) || [],
        )
        .map((x) => x.toLowerCase()),
    ),
  ];
}
const norm = (s) =>
  s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
function score(name, address) {
  const parts = name.trim().split(/\s+/).map(norm);
  const first = parts[0],
    last = parts.length > 1 ? parts.at(-1) : "";
  const local = address.split("@")[0].split("+")[0];
  const stem = norm(local);
  if (
    !first ||
    /^(sales|info|contact|office|admin|team|support|hello|cheers)$/.test(stem)
  )
    return 0;
  if (
    last.length >= 2 &&
    [first + last, last + first, first[0] + last, first + last[0]].includes(
      stem,
    )
  )
    return 5;
  if (first.length >= 3 && stem === first) return 4;
  // A prefix competes against every other name. Ties remain unassigned.
  if (
    /^[a-z]{4,}$/.test(local) &&
    !sharedInbox.test(local) &&
    first.startsWith(local)
  )
    return 3;
  if (first.length >= 3 && local.split(/[._-]/).includes(first)) return 3;
  // A handle can end in a shortened given name plus the family initial.
  // Score all people before assigning it, so a tie never selects by position.
  if (
    last &&
    first.length >= 4 &&
    !sharedInbox.test(local) &&
    /^[a-z]+$/.test(local)
  ) {
    for (let size = first.length; size >= 4; size--) {
      const suffix = first.slice(0, size) + last[0];
      if (local.endsWith(suffix) && local.length - suffix.length <= 4) return 3;
    }
  }
  if (last.length >= 4 && stem === last) return 2;
  return 0;
}
export function selectAddress(names, index, emails, direct) {
  if (!names[index]) return "";
  const ranked = emails
    .map((email) => ({ email, points: score(names[index], email) }))
    .filter(
      (x) =>
        x.points &&
        names.every(
          (name, i) => i === index || score(name, x.email) < x.points,
        ),
    )
    .sort((a, b) => b.points - a.points);
  if (ranked.length && ranked[0].points !== ranked[1]?.points)
    return ranked[0].email;
  if (names.length === 1 && direct.length === 1) return direct[0];
  return "";
}
export function nameMatches(name, emails) {
  return emails.some((email) => score(name, email) >= 3);
}

// Infer coworkers only from an address list anchored by a known person.
// Never use a role mailbox, a different domain or the named person's aliases.
export const sharedInbox =
  /^(?:abuse|accounts?|accounting|admin|admissions|advertising|billing|bookings?|business|care|careers?|ceo|cheers|club|compliance|connect|contact|customerservice|customers|customer|delivery|distribution|enquiries|events?|export|finance|founders?|general|hello|help|hospitality|hq|hr|import|info|inquiries|jobs|legal|mail|management|marketing|media|news|newsletter|noreply|office|operations|ops|orders?|partners?|partnerships|people|pr|press|reception|reservations|retail|sales|service|shipping|shop|social|staff|store|support|team|trade|webmaster|wholesale|wine|wines|winery)$/i;
export function coworkers(values, emails, names, assigned, company) {
  if (
    !company ||
    !names.length ||
    emails.length <= names.length ||
    assigned.some((a) => !a)
  )
    return [];
  const anchor = assigned.find(
    (a, i) => a.split("@")[0] === norm(names[i].split(/\s+/)[0]),
  );
  if (!anchor) return [];
  const domain = anchor.split("@")[1];
  if (
    /^(gmail|googlemail|outlook|hotmail|icloud|live|yahoo|aol|me|msn|protonmail|proton|gmx)\./i.test(
      domain,
    )
  )
    return [];
  const grouped = new Set();
  for (const value of values) {
    const list = addresses(value);
    if (!list.includes(anchor)) continue;
    // Only expand contiguous lists. Ignore people mentioned later in prose.
    const parts = String(value)
      .toLowerCase()
      .split(/[,;|&\n]+|\s+(?:and|or|\/)\s+/i)
      .map((t) => t.trim())
      .filter(Boolean);
    const at = parts.indexOf(anchor);
    if (at < 0) continue;
    for (const dir of [-1, 1]) {
      for (
        let j = at + dir;
        j >= 0 && j < parts.length && list.includes(parts[j]);
        j += dir
      )
        grouped.add(parts[j]);
    }
  }
  return emails.flatMap((email) => {
    const [local, host] = email.split("@");
    if (
      !grouped.has(email) ||
      assigned.includes(email) ||
      host !== domain ||
      sharedInbox.test(local) ||
      !/^[a-z]{3,16}$/.test(local)
    )
      return [];
    if (
      norm(company) === local ||
      norm(domain.split(".")[0]) === local ||
      names.some(
        (n) => score(n, email) || n.split(/\s+/).some((p) => norm(p) === local),
      )
    )
      return [];
    return [{ email, first: local[0].toUpperCase() + local.slice(1) }];
  });
}

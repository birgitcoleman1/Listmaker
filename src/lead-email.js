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
  if (first.length >= 3 && local.split(/[._-]/).includes(first)) return 3;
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

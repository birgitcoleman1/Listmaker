import { parseCard } from "./lib.js";
import { normalizeContact } from "./import-case.js";

const address = /[\w.!#$%&'*+/=?^_`{|}~-]+@[\w.-]+\.[a-z]{2,}/i;
const canonical = (s) =>
  String(s || "")
    .trim()
    .toLowerCase();
export function knownAddresses(contacts) {
  return new Set(
    contacts
      .flatMap((c) => [c.email, ...(c.additional_emails || [])])
      .filter(Boolean)
      .map(canonical),
  );
}
const forward =
  /^(?:[-_ ]*(?:begin forwarded message|forwarded message|weitergeleitete nachricht|weitergeleitete e-mail|message transféré|mensaje reenviado)\b)/i;
const subject = /^\s*(?:fw|fwd|wg|tr|rv)\s*:/i;
const from = /^(?:From|Von|De|Da)\s*:\s*(.*)$/i;
export function mailDraft(message, own, known, folder) {
  const sender = canonical(message.sender_email);
  const lines = String(message.body || "")
    .slice(0, 200000)
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s>]+/, "").trim());
  let email = sender,
    display = message.sender_name || "",
    start = 0,
    marker = -1,
    forwarded = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (forward.test(line)) {
      marker = i;
      continue;
    }
    if (/^On .+ wrote:$/i.test(line) && marker < 0) break;
    const header = from.exec(line);
    if (
      !header ||
      !(
        (marker >= 0 && i - marker < 8) ||
        (subject.test(message.subject || "") && start === 0)
      )
    )
      continue;
    const match = address.exec(header[1].slice(0, 512));
    if (!match) continue;
    email = canonical(match[0]);
    display = header[1]
      .slice(0, match.index)
      .replace(/(?:mailto:)?[<\s"\[]*$/i, "")
      .replace(/^[\s"]+|[\s"<\[]+$/g, "");
    start = i + 1;
    forwarded = true;
    marker = -1;
  }
  if (
    message.direction !== "inbound" &&
    !(
      forwarded &&
      sender === canonical(own) &&
      (folder === "INBOX" ||
        String(message.recipient_email || "")
          .toLowerCase()
          .split(/,\s*/)
          .includes(canonical(own)))
    )
  )
    return null;
  if (!forwarded && (marker >= 0 || subject.test(message.subject || ""))) {
    email = "";
    display = "";
  }
  if (email && (email === canonical(own) || known.has(email))) return null;
  const body = [];
  for (const line of lines.slice(start)) {
    if (
      /^(On .+ wrote:|Am .+ schrieb|[- ]*Original Message[- ]*$|From:|Von:)/i.test(
        line,
      )
    )
      break;
    if (
      !line ||
      /^(?:Sent|Date|Subject|To|Cc|Bcc|An|Betreff|Datum|Gesendet):/i.test(line)
    )
      continue;
    body.push(line);
  }
  const signoff = body.findLastIndex((l) =>
    /^(?:(?:best|kind|warm) regards|thanks|thank you|best|regards|sincerely|cheers|mit freundlichen grüßen|--)[,! .]*$/i.test(
      l,
    ),
  );
  const signature = body
    .slice(signoff >= 0 ? signoff + 1 : -9)
    .slice(0, 10)
    .map((l) => l.slice(0, 200))
    .join("\n");
  const parsed = parseCard(
    email + "\n" + signature.replace(/\s+[|•]\s+/g, "\n"),
  );
  const local = email.split("@")[0];
  if (
    !display &&
    parsed.first_name &&
    local.includes(parsed.first_name.toLowerCase())
  )
    display = [parsed.first_name, parsed.last_name].join(" ");
  if (
    !display &&
    /^[a-z]+[._][a-z]+$/i.test(local) &&
    !/^(?:no|do|customer|info|sales|support|team|office|mail)[._]/i.test(local)
  )
    display = local
      .split(/[._]/)
      .map((x) => x[0].toUpperCase() + x.slice(1))
      .join(" ");
  const [first_name = "", ...last] = display
    .replace(/^([^,]+),\s*(.+)$/, "$2 $1")
    .trim()
    .split(/\s+/);
  const job = parsed.job_title || "";
  const [job_title, company] = job.split(/\s+(?:at|@)\s+/i);
  return {
    forwarded,
    signature,
    values: normalizeContact({
      email,
      first_name,
      last_name: last.join(" "),
      phone: parsed.phone || "",
      company: company || parsed.company || "",
      job_title,
    }),
  };
}

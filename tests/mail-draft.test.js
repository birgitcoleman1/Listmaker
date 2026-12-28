import test from "node:test";
import assert from "node:assert/strict";
import { mailDraft, knownAddresses } from "../src/mail-draft.js";
const own = "me@example.org";
const known = knownAddresses([
  { email: "known@example.org", additional_emails: ["other@example.org"] },
]);
const message = {
  sender_email: "ava@example.org",
  sender_name: "Ava Smith",
  direction: "inbound",
  recipient_email: "someone@example.org",
  body: "Hi there!\nBest,\nAva Smith\nSales Director\nAcme Inc\n+1 415 555 0123",
};
test("BCC does not require our address in To, signature stays out of contact notes", () => {
  const d = mailDraft(message, own, known);
  assert.deepEqual(d.values, {
    email: "ava@example.org",
    first_name: "Ava",
    last_name: "Smith",
    company: "Acme Inc",
    job_title: "Sales Director",
    phone: "+1 415 555 0123",
  });
  for (const sender_email of ["KNOWN@example.org", "other@example.org", own])
    assert.equal(mailDraft({ ...message, sender_email }, own, known), null);
  assert.equal(
    mailDraft({ ...message, direction: "outbound" }, own, known),
    null,
  );
});
test("use original forward headers and signature rather than the forwarding sender", () => {
  const f = {
    ...message,
    sender_email: "known@example.org",
    subject: "Fwd: meeting",
    body:
      "Forwarding\nPhone 123456789\n---------- Forwarded message ---------\nFrom: Ava Smith <ava@example.org>\nTo: Me\n" +
      message.body,
  };
  const d = mailDraft(f, own, known);
  assert.equal(d.forwarded, true);
  assert.equal(d.values.email, "ava@example.org");
  assert.equal(d.values.phone, "+1 415 555 0123");
  assert.equal(
    mailDraft(
      { ...f, direction: "outbound", sender_email: own, recipient_email: own },
      own,
      known,
    ).values.first_name,
    "Ava",
  );
  assert.equal(mailDraft(f, own, new Set(["ava@example.org"])), null);
});

import { randomUUID } from "node:crypto";
import { admin, data, response } from "../lib/shared.mjs";
import { withMailbox, syncFolder, refreshFolders } from "../lib/mailbox.mjs";
import { safeMailError } from "../lib/mail-security.mjs";

export async function pollFolders(db, account, client) {
  const folders = await refreshFolders(db, account, client);
  const sent =
    folders.find((f) => f.specialUse === "\\Sent" || f.flags?.has("\\Sent")) ||
    folders.find((f) =>
      /^(?:inbox[./])?sent(?: items| messages| mail)?$/i.test(f.path),
    );
  let failure;
  for (const path of ["INBOX", sent?.path]) {
    if (!path) {
      failure = Error("Missing Sent folder");
      failure.code = "SENT_FOLDER_MISSING";
      continue;
    }
    try {
      await syncFolder(db, account, client, path, {
        automatic: true,
        folders,
        sent: path === sent?.path,
      });
    } catch (e) {
      failure = e;
    }
  }
  if (failure) throw failure;
}
async function poll(db, account) {
  const token = randomUUID();
  const member = await data(
    db
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", account.organization_id)
      .eq("user_id", account.user_id)
      .maybeSingle(),
  );
  if (
    !member ||
    !(await data(
      db.rpc("claim_mailbox", { p_account: account.id, p_token: token }),
    ))
  )
    return;
  let status = {};
  try {
    const secret = await data(
      db
        .from("mail_credentials")
        .select("ciphertext")
        .eq("account_id", account.id)
        .single(),
    );
    await withMailbox(account, secret.ciphertext, (client) =>
      pollFolders(db, account, client),
    );
    status = { last_synced_at: new Date().toISOString(), last_error: null };
  } catch (e) {
    status = {
      last_error:
        e.code === "SENT_FOLDER_MISSING"
          ? "Sent folder not found. Check your mailbox folders."
          : safeMailError(e),
    };
    throw Error("Scheduled mail sync failed");
  } finally {
    await data(
      db
        .from("mail_accounts")
        .update({ ...status, lease_token: null, lease_until: null })
        .eq("id", account.id)
        .eq("lease_token", token),
    );
  }
}
export async function handler() {
  const db = admin();
  const accounts = await data(
    db
      .from("mail_accounts")
      .select("id,email,user_id,organization_id")
      .eq("auto_sync", true)
      .not("verified_at", "is", null),
  );
  const results = await Promise.allSettled(accounts.map((a) => poll(db, a)));
  const failed = results.filter((r) => r.status === "rejected").length;
  if (failed) console.error("Mailbox sync failures", failed);
  return response(failed ? 500 : 200, { failed });
}

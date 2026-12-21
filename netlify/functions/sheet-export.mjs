import { authorize, response } from "../lib/shared.mjs";

// Accept only an opaque ID. Never fetch a caller-supplied URL or pass auth headers to Google.
export async function sheetExport({ id, resourceKey = "" }, request = fetch) {
  if (
    typeof id !== "string" ||
    !/^[-\w]{10,200}$/.test(id) ||
    typeof resourceKey !== "string" ||
    !/^[-\w]{0,200}$/.test(resourceKey)
  )
    return response(400, { error: "Invalid spreadsheet link." });
  let url = new URL(
    "https://docs.google.com/spreadsheets/d/" + id + "/export?format=xlsx",
  );
  if (resourceKey) url.searchParams.set("resourcekey", resourceKey);
  const denied = () =>
    response(403, {
      error:
        "Google did not allow link access. Use Google sign-in for a restricted sheet or upload a downloaded workbook.",
    });
  const limit = 4 * 1024 * 1024;
  const large = () =>
    response(413, {
      error:
        "This Google export exceeds 4 MB. Download the workbook and use file upload.",
    });
  const signal = AbortSignal.timeout(18000);
  for (let hop = 0; hop < 5; hop++) {
    const res = await request(url, { redirect: "manual", signal });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      const location = res.headers.get("location");
      if (!location) return denied();
      url = new URL(location, url);
      if (
        url.protocol !== "https:" ||
        url.port ||
        url.username ||
        url.password ||
        !(
          url.hostname === "docs.google.com" ||
          url.hostname.endsWith(".googleusercontent.com")
        )
      )
        return denied();
      continue;
    }
    if (
      !res.ok ||
      !res.body ||
      res.headers.get("content-type")?.includes("text/html")
    )
      return denied();
    if (Number(res.headers.get("content-length")) > limit) {
      await res.body.cancel();
      return large();
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > limit) return large();
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    if (bytes.length < 4 || bytes.readUInt32BE(0) !== 0x504b0304)
      return denied();
    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      body: bytes.toString("base64"),
    };
  }
  return denied();
}
export async function handler(event) {
  let auth;
  try {
    auth = await authorize(event);
  } catch {
    return response(403, {
      error: "Sign in to Listmaker with workspace write access.",
    });
  }
  try {
    return await sheetExport(auth.body);
  } catch {
    return response(502, {
      error: "Google export failed. Retry or upload a workbook.",
    });
  }
}

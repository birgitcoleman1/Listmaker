import { readSpreadsheet } from "./import-model.js";

export const clientId = import.meta.env?.VITE_GOOGLE_SHEETS_CLIENT_ID;
export function sheetLink(value) {
  const invalid = () =>
    Error(
      "Paste a Google Sheets link starting with https://docs.google.com/spreadsheets/d/",
    );
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw invalid();
  }
  const match = url.pathname.match(
    /^\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{10,200})(?:\/|$)/,
  );
  if (
    url.origin !== "https://docs.google.com" ||
    url.username ||
    url.password ||
    !match
  )
    throw invalid();
  return {
    id: match[1],
    resourceKey: url.searchParams.get("resourcekey") || "",
  };
}

let loading;
export function loadGoogle() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => {
        loading = null;
        reject(
          Error("Google sign-in is unavailable. Try uploading an Excel file."),
        );
      };
      document.head.appendChild(script);
    });
  return loading;
}
function token() {
  return new Promise((resolve, reject) => {
    const fail = () =>
      reject(
        Error("Google sign-in was not completed. Allow pop-ups and try again."),
      );
    window.google.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
        include_granted_scopes: false,
        callback: (r) => (r.access_token ? resolve(r.access_token) : fail()),
        error_callback: fail,
      })
      .requestAccessToken();
  });
}
export function googleBook(data) {
  return (data.sheets || []).map((s) => {
    const matrix = [],
      links = {};
    for (const block of s.data || []) {
      const start = block.startRow || 0;
      if (start + (block.rowData?.length || 0) > 5020)
        throw Error("Split tabs with more than 5,020 rows before importing.");
      for (const [i, row] of (block.rowData || []).entries()) {
        const r = i + start;
        const cells = (matrix[r] ??= []);
        for (const [j, v] of (row.values || []).entries()) {
          const col = (block.startColumn || 0) + j;
          cells[col] = v.formattedValue ?? "";
          if (/^mailto:/i.test(v.hyperlink || "")) {
            let to = v.hyperlink.slice(7).split("?")[0];
            try {
              to = decodeURIComponent(to);
            } catch {}
            (links[r] ??= {})[col] = to;
          }
        }
      }
    }
    return { name: s.properties.title, matrix, links };
  });
}
export async function readGoogle(
  link,
  org,
  db,
  privateSheet,
  request = fetch,
  authorizeGoogle = token,
) {
  const { id, resourceKey } = sheetLink(link);
  const name = "Google-" + id + ".xlsx";
  let book;
  if (privateSheet) {
    const access = await authorizeGoogle();
    const fields =
      "sheets(properties(title),data(startRow,startColumn,rowData(values(formattedValue,hyperlink))))";
    const res = await request(
      "https://sheets.googleapis.com/v4/spreadsheets/" +
        id +
        "?fields=" +
        encodeURIComponent(fields),
      {
        headers: { Authorization: "Bearer " + access },
        redirect: "error",
        cache: "no-store",
      },
    );
    if (!res.ok)
      throw Error(
        "Google could not read this sheet. Check the Google account, sheet permissions and Sheets API setup.",
      );
    book = googleBook(await res.json());
  } else {
    const session = (await db.auth.getSession()).data?.session;
    if (!session) throw Error("Sign in to Listmaker again.");
    const res = await request("/.netlify/functions/sheet-export", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + session.access_token,
      },
      body: JSON.stringify({ id, resourceKey, organization_id: org }),
    });
    if (!res.ok)
      throw Error(
        (await res.json().catch(() => ({}))).error ||
          "Could not read Google Sheets.",
      );
    const bytes = await res.arrayBuffer();
    if (new Uint8Array(bytes, 0, Math.min(1, bytes.byteLength))[0] !== 80)
      throw Error(
        "Google Sheets export is unavailable. Try uploading the workbook.",
      );
    book = await readSpreadsheet(bytes, name, { emailLinks: true });
  }
  return { book, name };
}

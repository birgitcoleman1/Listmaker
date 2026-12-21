// Local only. A batch is scoped to both the signed-in user and active workspace.
let opening;
function database() {
  if (!opening)
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open("listmaker-cleaner", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("drafts", {
          keyPath: ["owner", "org", "id"],
        });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return opening;
}
export function parkingStore(owner, org) {
  async function access(mode, fn) {
    if (!owner || !org) throw Error("Sign in and select a workspace.");
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("drafts", mode);
      const req = fn(tx.objectStore("drafts"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error || Error("Could not save this draft"));
    });
  }
  return {
    list: () =>
      access("readonly", (store) =>
        store.getAll(
          IDBKeyRange.bound([owner, org, ""], [owner, org, "\uffff"]),
        ),
      ),
    save: (draft) =>
      access("readwrite", (store) => store.put({ ...draft, owner, org })),
    remove: (id) =>
      access("readwrite", (store) => store.delete([owner, org, id])),
  };
}

// Keep linked people and their dependent rows together in a single RPC.
export function releaseGroups(rows) {
  const roots = new Map(),
    groups = new Map();
  for (const r of rows) {
    const root =
      r.link && !r.link.startsWith("crm:") ? roots.get(r.link) : r.id;
    if (!root)
      throw Error("Resolve the linked person before moving this batch.");
    roots.set(r.id, root);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(r);
  }
  const chunks = [];
  for (const group of groups.values()) {
    if (group.length > 1000)
      throw Error("A linked group exceeds the 1,000-record limit.");
    if (!chunks.length || chunks.at(-1).length + group.length > 500)
      chunks.push([]);
    chunks.at(-1).push(...group);
  }
  return chunks;
}

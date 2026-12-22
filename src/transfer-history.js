export function groupTransfers(rows) {
  const batches = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.file, row.batch || row.created_at]);
    if (!batches.has(key)) batches.set(key, {
      key, batch: row.batch, evidence:new Map(), file: row.file, date: row.created_at, total: 0,
      contacts: new Set(), companies: 0, events: 0, missing: 0
    });
    const batch = batches.get(key);
    batch.total++;
    if (row.type === 'Company') batch.companies++;
    else if (row.type === 'Event') batch.events++;
    else if (row.contact_id) {
      batch.contacts.add(row.contact_id);
      batch.evidence.set(row.contact_id,row);
    }
    else batch.missing++;
  }
  return [...batches.values()];
}

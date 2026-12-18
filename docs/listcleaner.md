# ListCleaner 2.0

Deploy the existing Listmaker migrations including spreadsheet fields, lead review and Lost & Found first. Run supabase/migrations/202612180001_listcleaner.sql in the target project's Supabase SQL Editor before using approved import. It adds a tenant-protected receipt table and an invoker-rights RPC. No existing leads are changed. The regular importer and single-sheet AI flow remain available.

Open /lm/listcleaner in the intended workspace. Analysis runs locally. The filename and row content suggest BeyondBrands or BeyondSpirits for the two source formats. Unknown or conflicting assignments require a decision. Review inferred columns, names, email ownership, event editions and activity text against the original cells. Multiple years are suggestions only. Type the applicable edition into Events. Select a CRM match or an approved earlier candidate to attach history and event links without rewriting the existing contact. Each task and deal requires a separate opt-in. Review queues are temporary. Export before navigating away. The review workbook includes originals and exclusions, so treat it as private.

Imports accept up to 1000 approvals per transaction. A receipt identifies an unchanged file name, source position, candidate index and original cells. A repeat skips that source even after review edits. Use CRM editing for later corrections. Changes in file name, order or source data can result in new receipts. Empty sheets produce no candidates. Uploads use the existing 10 MB limit and require fewer than 5021 rows per sheet.

Run npm test and npm run build. To include the private workbook checks, set LC_SPIRITS and LC_CLIENTS to the original local workbook paths before running npm test. Keep workbooks out of source control.

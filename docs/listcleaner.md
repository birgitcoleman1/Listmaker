# ListCleaner 2.0

Deploy the existing Listmaker migrations including spreadsheet fields, lead review and Lost & Found first. Run supabase/migrations/202612180001_listcleaner.sql in the target project's Supabase SQL Editor before starting ListCleaner. It adds a tenant-protected receipt table and an invoker-rights RPC. No existing leads are changed. The regular importer and single-sheet AI flow remain available.

Open /lm/listcleaner in the destination workspace, choose a workbook and press Start ListCleaner. Keep this tab open. Starting authorizes automatic imports in batches of 100. Workbook analysis runs locally. Clear contacts, associated events, history and unambiguous company records go to the active workspace. An exact CRM email and full name can link an existing contact without overwriting it. No outreach, workflow enrollment, new tasks or deals start automatically. New leads retain the imported status.

The two known source formats suggest BeyondBrands or BeyondSpirits. Other files default to the active workspace. Conflicting assignments, multiple event editions, ambiguous names and uncertain matches stay out of automatic imports. Review only unresolved candidates after processing. Skip dismisses a candidate for this run. Filters and export includes the full review workbook with private originals. Export before leaving. If interrupted, rerun the same file to resume from the database receipts.

Imports accept up to 1000 approvals per transaction. A receipt identifies an unchanged file name, source position, candidate index and original cells. A repeat skips that source even after review edits. Use CRM editing for later corrections. Changes in file name, order or source data can result in new receipts. Empty sheets produce no candidates. Uploads use the existing 10 MB limit and require fewer than 5021 rows per sheet.

Run npm test and npm run build. To include the private workbook checks, set LC_SPIRITS and LC_CLIENTS to the original local workbook paths before running npm test. Keep workbooks out of source control.

Email detection scans the cells of each table segment and Excel mailto links. The review export includes emailCandidates. Use the Email found filter and select an address when ownership is uncertain. For one exact CRM name match with an empty email, Add missing email saves only that field after confirmation. It never overwrites a populated address. The tool does not search external directories or verify delivery.

Apply 202612180002_listcleaner_shared_email.sql after the original ListCleaner migration. Selecting Different person approves an otherwise valid lead. If the email is already used, the new contact stores it under Additional emails and leaves the primary email blank. Existing contacts are unchanged. Autopilot cannot make this decision.

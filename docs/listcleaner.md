# ListCleaner 2.0

Deploy the existing Listmaker migrations including spreadsheet fields, lead review and Lost & Found first. Run supabase/migrations/202612180001_listcleaner.sql in the target project's Supabase SQL Editor before starting ListCleaner. It adds a tenant-protected receipt table and an invoker-rights RPC. No existing leads are changed. The regular importer and single-sheet AI flow remain available.

Open /lm/listcleaner in the destination workspace, choose a workbook and press Start ListCleaner. Keep this tab open. Starting authorizes automatic imports in batches of 100. Workbook analysis runs locally. Clear contacts, associated events, history and unambiguous company records go to the active workspace. Each source entry with a repeated email is treated as a separate person, even if the full name matches. Unchanged source entries remain replay-safe. No outreach, workflow enrollment, new tasks or deals start automatically. New leads retain the imported status.

The two known source formats suggest BeyondBrands or BeyondSpirits. Other files default to the active workspace. Conflicting assignments, multiple event editions, ambiguous names and uncertain matches stay out of automatic imports. Review only unresolved candidates after processing. Skip dismisses a candidate for this run. Filters and export includes the full review workbook with private originals. Export before leaving. If interrupted, rerun the same file to resume from the database receipts.

Imports accept up to 1000 approvals per transaction. A receipt identifies an unchanged file name, source position, candidate index and original cells. A repeat skips that source even after review edits. Use CRM editing for later corrections. Changes in file name, order or source data can result in new receipts. Empty sheets produce no candidates. Uploads use the existing 10 MB limit and require fewer than 5021 rows per sheet.

Run npm test and npm run build. To include the private workbook checks, set LC_SPIRITS and LC_CLIENTS to the original local workbook paths before running npm test. Keep workbooks out of source control.

Email detection scans the cells of each table segment and Excel mailto links. The review export includes emailCandidates. Use the Email found filter and select an address when ownership is uncertain. For one exact CRM name match with an empty email, Add missing email saves only that field after confirmation. It never overwrites a populated address. The tool does not search external directories or verify delivery.

Apply 202612180002_listcleaner_shared_email.sql after the original ListCleaner migration. Selecting Different person approves an otherwise valid lead. If the email is already used, the new contact stores it under Additional emails and leaves the primary email blank. Existing contacts are unchanged. Then apply 202612180003_listcleaner_auto_shared_email.sql to enable this behavior in autopilot. The Clean leads export includes processed and approved contacts, retaining each person’s source email. A shared address is not a unique identifier.

## Google Sheets link

In ListCleaner select Google Sheets link, paste a standard docs.google.com/spreadsheets/d/ link and choose Start ListCleaner. This reads a snapshot of all tabs, including hidden ones. A gid in the link does not limit the run. Verify the active workspace before starting. The source is identified by spreadsheet ID instead of filename, so filename-based workspace hints do not apply. A file upload and its Google copy are distinct sources. Switching between them, changing the sheet or moving rows can create additional leads.

For a sheet already readable by link, the authenticated Netlify function sheet-export downloads an Excel export up to 4 MB. It accepts a spreadsheet ID and an optional resource key. It does not forward Listmaker credentials to Google. Keep confidential lists restricted.

### One-time setup for restricted sheets

1. In Google Cloud enable Google Sheets API for the project and configure the OAuth consent screen. Request https://www.googleapis.com/auth/spreadsheets.readonly and add test users if the app is in testing. This scope covers spreadsheets the signed-in user can read. ListCleaner requests only the pasted spreadsheet.
2. Create a Web application OAuth client. Add https://birgitcoleman.com and any other actual app origins to Authorized JavaScript origins. Use the origin without a path.
3. Set VITE_GOOGLE_SHEETS_CLIENT_ID to the web client ID in the Netlify build environment and rebuild. Never put a client secret in VITE variables.
4. Select Restricted sheet before starting. Allow the Google popup and choose an account with read access. The browser reads formatted values and email links directly. The access token is used for this request only. Until configured, private sheets can still be downloaded and uploaded as Excel.

Neither path schedules synchronization or edits Google Sheets. Before rollout, test each path using a non-sensitive two-tab spreadsheet in a test workspace, repeat unchanged to check receipts, then test denial with an account lacking access.

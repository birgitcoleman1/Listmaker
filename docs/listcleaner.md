# ListCleaner 2.0

Deploy the existing Listmaker migrations including spreadsheet fields, lead review and Lost & Found first. Run supabase/migrations/202612180001_listcleaner.sql in the target project's Supabase SQL Editor before starting ListCleaner. It adds a tenant-protected receipt table and an invoker-rights RPC. No existing leads are changed. The regular importer and single-sheet AI flow remain available.

## Parking lot

Open /lm/listcleaner, check your workspace and start cleaning. File uploads and Google Sheets snapshots create separate local batches. Cleaning does not call the CRM import function. Clear records go to Ready. Review the others, correct and approve them, skip them or queue them for Lost & Found. Select Ready to check or change proposed records. The AI section offers Park approved contacts for selected results. Its unfinished analysis is temporary until parked.

Drafts use IndexedDB on this browser and site, scoped by signed-in user and workspace. They are not synced or encrypted separately. Avoid shared browser profiles. Clearing site data removes local batches. Export before clearing storage. Delete local batch leaves CRM records alone. The separate Import records screen remains a direct importer.

Move to Listmaker becomes available as soon as the batch has ready records and local saving finishes. Confirmed records leave the parking lot after each successful transaction. Empty batches disappear. Unresolved and failed records stay parked. Confirm the workspace and count. Only then are contacts, companies, events, history and selected tasks and deals written. Queued email changes and Lost & Found entries run last. Large batches use multiple transactions. If interrupted, inspect the transfer summary and CRM before retrying. Import receipts skip unchanged rows by filename, source position and original cells. Moving rows or changing source formats can create new entries. No outreach starts automatically.

### Trial cleanup

Run supabase/maintenance/trial-import-cleanup.sql separately in the SQL Editor. It is a maintenance script, never a deployment migration. The empty selection previews receipt groups by workspace, source file and UTC day. The last column gives totals across the selected groups. Record the exact trial_code values only for groups consisting entirely of test imports. Back up the database before replacing array[]::text[] with array['first-code','second-code']::text[] and rerunning. Leave mixed groups untouched. Newly released parking batches are excluded. The script keeps linked or edited contacts and contacts with other CRM history. Previous updates to existing contacts cannot be reconstructed from import receipts. A protected record may keep its company or event in the CRM. Deleted rows are archived in listcleaner_recovery.deleted_rows with a run ID. This archive retains private information and is intended only for database administrators.

Run npm test and npm run build. To include the private workbook checks, set LC_SPIRITS and LC_CLIENTS to the original local workbook paths before running npm test. Keep workbooks out of source control.

Email detection scans the cells of each table segment and Excel mailto links. The review export includes emailCandidates. Use the Email found filter and select an address when ownership is uncertain. For one exact CRM name match with an empty email, Add missing email saves only that field after confirmation. It never overwrites a populated address. The tool does not search external directories or verify delivery.

Apply 202612180002_listcleaner_shared_email.sql after the original ListCleaner migration. Selecting Different person approves an otherwise valid lead. If the email is already used, the new contact stores it under Additional emails and leaves the primary email blank. Existing contacts are unchanged. Then apply 202612180003_listcleaner_auto_shared_email.sql to enable this behavior in autopilot. The Clean leads export includes processed and approved contacts, retaining each person’s source email. A shared address is not a unique identifier.

## Google Sheets link

In ListCleaner select Google Sheets link, paste a standard docs.google.com/spreadsheets/d/ link and choose Start ListCleaner. This parks a snapshot of all tabs, including hidden ones. A gid in the link does not limit the run. Verify the active workspace before starting. The source is identified by spreadsheet ID instead of filename, so filename-based workspace hints do not apply. A file upload and its Google copy are distinct sources. Switching between them, changing the sheet or moving rows can create additional leads.

For a sheet already readable by link, the authenticated Netlify function sheet-export downloads an Excel export up to 4 MB. It accepts a spreadsheet ID and an optional resource key. It does not forward Listmaker credentials to Google. Keep confidential lists restricted.

### One-time setup for restricted sheets

1. In Google Cloud enable Google Sheets API for the project and configure the OAuth consent screen. Request https://www.googleapis.com/auth/spreadsheets.readonly and add test users if the app is in testing. This scope covers spreadsheets the signed-in user can read. ListCleaner requests only the pasted spreadsheet.
2. Create a Web application OAuth client. Add https://birgitcoleman.com and any other actual app origins to Authorized JavaScript origins. Use the origin without a path.
3. Set VITE_GOOGLE_SHEETS_CLIENT_ID to the web client ID in the Netlify build environment and rebuild. Never put a client secret in VITE variables.
4. Select Restricted sheet before starting. Allow the Google popup and choose an account with read access. The browser reads formatted values and email links directly. The access token is used for this request only. Until configured, private sheets can still be downloaded and uploaded as Excel.

Neither path schedules synchronization or edits Google Sheets. Before rollout, test each path using a non-sensitive two-tab spreadsheet in a test workspace, repeat unchanged to check receipts, then test denial with an account lacking access.

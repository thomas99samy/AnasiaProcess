# Google Sheet — full app sync

`apps-script-all-data.gs` replaces the old `apps-script.gs`. It syncs every persisted app table:

| Google Sheet tab | App data |
|---|---|
| `Tracker` | Pipeline rows, including `PO #`, `Invoice #`, `OIM #`, `OIM Date` |
| `Event_Memory` | Event Memory rows |
| `Install_Base` | Installed components and their JSON links |
| `CRM_Contacts` | Contacts saved from OIM preparation or added manually |
| `OIM_Forms` | Every editable OIM form field, one row per Tracker job |
| `Chat_History` | Second Brain chat messages |
| `Lists` | All dropdown sources (Status, Follow Up, Account, Type, Event Types, Event Statuses, Install Status, Install Component Types) |
| `Summary` | Last-push counts/timestamp written by the script |

The script creates missing tabs on the first successful sync. It preserves existing formatting by
clearing row contents instead of deleting rows or tabs. `Chat_History` contains the messages the
app currently retains (the latest 24). Settings and secrets are not sheet data: the token stays in
Vercel/Sheets script properties, and other UI settings stay in browser `localStorage`.

## Deploy the script

1. Open the Google Sheet → **Extensions → Apps Script**.
2. Select everything inside `Code.gs` (Ctrl+A), delete it, then paste the entire contents of the
   project-root `Code.gs` file (identical to `apps-script-all-data.gs`). Do **not** add it below
   the old code, and do **not** keep the old and new `.gs` files together — duplicate function
   names will break the project. The first line should be `/**`; line 9 should be a comment
   containing `API_SECRET`, not a `return` statement.
3. Go to **Project Settings → Script properties** and add:
   - `API_SECRET` = the same value as the Vercel environment variable `SHEETS_TOKEN`
   - `DIGEST_EMAIL` = optional daily digest recipient
4. Go to **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Authorize the deployment. If the new `/exec` URL differs from the old one, update the Vercel
   environment variable `SHEETS_ENDPOINT` with the new URL and redeploy the site.
6. In the app, run **Pull Sheets** once, then **Push Sheets**. Check the Sync log for the full counts.

No token or secret is stored in this repository. The Apps Script secret lives in Script properties;
the proxy secret lives in Vercel environment variables.

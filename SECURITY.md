# Security remediation

## Completed 2026-11-29

- Vercel Authentication is enabled for **all deployments**, so the app and both
  proxies require a Vercel login.
- The sheet is no longer shared with "Anyone with the link" (export returns 401).
- `CONFIG.API_SECRET` is set in the Apps Script and enforced in `doGet`/`doPost`.
  The leaked `/exec` URL now returns `{"ok":false,"error":"Unauthorized token"}`
  for missing or wrong tokens.
- Both proxies have per-instance rate limits (Gemini 10/min, Sheets 30/min).
- Sync payloads now carry `rowNum`, so writes go back to the same sheet row.
  Apply the updated `writeTablePreserveFormatting_` from `apps-script.gs` to enable it.

## Findings that led to the above

Observed 2026-11-29 with primary sources:

| Finding | Evidence |
|---|---|
| The sheet `Commition` is shared **"Anyone with the link"**, no sign-in required | Google Sheets share button tooltip in the open document |
| The Apps Script endpoint returns the full sheet with **no token** | Unauthenticated `GET` returned `ok:true`, 22 tracker rows, 5 events |
| The old endpoint URL is still in git history and earlier Vercel deployments | `index.html` in commits `410cf9a`–`d99f326` |
| Environment variables now hold the URL on the server | `SHEETS_ENDPOINT` created on the Vercel project; new HTML calls `/api/sheets` |

The browser used for verification was **not signed into Google**, so sharing and the Apps
Script deployment could not be changed from here. These steps need a signed-in Google session:

## 1. Restrict the spreadsheet (5 minutes)

Google Sheet → **Share** → remove **"Anyone with the link"** → add only the accounts that
need access (Thomas, and whichever teammates use the tracker).

This alone stops anonymous reading of customer names, subjects and PO numbers.

## 2. Put a secret on the Apps Script (10 minutes)

Open the bound script from the sheet: **Extensions → Apps Script**. Keep your existing
`doGet` / `doPost` bodies; add the guard in front of them:

```javascript
const SECRET = 'PASTE-A-LONG-RANDOM-STRING';

function isAuthorized(e) {
  const fromQuery = e && e.parameter && e.parameter.token;
  let fromBody = null;
  try {
    fromBody = JSON.parse((e && e.postData && e.postData.contents) || '{}').token;
  } catch (_) {}
  return fromQuery === SECRET || fromBody === SECRET;
}

function doGet(e) {
  if (!isAuthorized(e)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'unauthorized' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  // ... your existing code unchanged
}

function doPost(e) {
  if (!isAuthorized(e)) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'unauthorized' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  // ... your existing code unchanged
}
```

Then **Deploy → Manage deployments → Edit → Version: New version → Deploy**. This issues a
**new `/exec` URL**; the leaked URL stops serving the script.

## 3. Update Vercel (2 minutes)

- `SHEETS_ENDPOINT` → the new `/exec` URL
- `SHEETS_TOKEN` → the same `SECRET` string  (the `/api/sheets` proxy already injects it)
- `GEMINI_API_KEY` → **configured 2026-11-29** (encrypted env var, never in client HTML).
  Verified end-to-end: `/log` extraction and `/brief` chat both returned grounded results.

Then create a new deployment. Environment variables only take effect on new deployments.

## 4. Verify

| Check | Expected |
|---|---|
| `GET /api/gemini` | `{"ok":true,"configured":true,...}` |
| `GET /api/sheets` | `{"ok":true,"tracker":[...],"events":[...]}` |
| Old `/exec` URL in a private window | unauthorized / not found |
| Sheet in a private window | sign-in required |

## Note on the proxy

`/api/sheets` hides the URL from the public HTML, but the proxy itself has no user login.
Until the sheet is restricted and the script is rotated, treat the data as public. Setting
Vercel Authentication to **all deployments** would gate the proxy behind a Vercel login, but
it does not fix the Apps Script URL directly.

# Anasia — Process Automation Cockpit

Single-file web app (HTML + Tailwind CDN + vanilla JS) for tracking the service/spares
pipeline, commission gates, event memory, and an AI "Second Brain" powered by the Gemini API.

## Live

- Production: https://anasiaprocess.vercel.app (protected by Vercel Authentication)
- Preview deployments: protected by Vercel Authentication
- Vercel project: `anasiaprocess`
- Deployed from commit `a7bbafc` (`Add reusable CRM contacts for OIM preparation`); local `index.html` includes the Version E Install Base UI and CRM Contacts.

## Fallback

A verified snapshot of the pre-change deployed version is in
`fallback/live-2026-11-29-commit-6a564d0/`. It contains the source from GitHub commit
`6a564d0d8dc0b0b5700f79d40121f69d4ff18f04`, the full source archive, restore instructions and a
hash verification script. See `fallback/live-2026-11-29-commit-6a564d0/RESTORE.md`.

## Structure

```
index.html      # full app + Version E Install Base UI + CRM Contacts; deployed in commit a7bbafc
api/gemini.js   # POST /api/gemini — Gemini proxy, key held in Vercel env
api/sheets.js   # GET/POST /api/sheets — Apps Script proxy, URL held in Vercel env
apps-script.gs  # reference copy of the bound Apps Script (secret + rowNum upsert)
install-base-preview.html       # original Install Base prototype (baseline)
install-base-versions.html      # menu of redesign options
install-base-variant-A.html     # flat table option
install-base-variant-B.html     # previous base: customer cards + accordion
install-base-variant-C.html     # customer rail + table option
install-base-variant-D.html     # dashboard + table option
install-base-variant-E.html     # preview source for the UI now merged into index.html
variant-E-dashboard.png         # screenshot of the Variant E dashboard/table
variant-E-detail.png            # screenshot of the Variant E detail drawer
index-install-base-applied.png  # screenshot of the applied UI in index.html
install-base-abu-qir-test.html  # data-driven preview built from Abu Qir IB.xlsx
install-base-abu-qir-review.html # searchable component-by-component review
abu-qir-review-overview.png     # screenshot of the review summary/table
abu-qir-review-detail.png       # screenshot of component detail inspection
INSTALL_BASE_PREVIEW.md         # preview handover notes
INSTALL_BASE_ABU_QIR_TEST.md    # Abu Qir mapping and audit notes
fallback/live-2026-11-29-commit-6a564d0/  # exact snapshot of the current live version
README.md
SECURITY.md    # security status and remaining remediation
```

Environment variables (Vercel → Settings → Environment Variables, Production):

| Name | Required | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | yes, for AI | Gemini key; never sent to the browser |
| `SHEETS_ENDPOINT` | yes, for sync | Apps Script `/exec` URL; never sent to the browser |
| `SHEETS_TOKEN` | no | Sent to Apps Script if that script requires one |

The Vercel project has **no root directory** and **no framework preset**, so the app must stay
at the repository root as `index.html`. Pushing to `main` triggers a production deployment.

> A previous deployment served the app from `src/.vercel/output/static/` as a *prebuilt*
> upload. That layout does not work with Git-connected deployments, which is why the site
> returned `404 NOT_FOUND` after the first push.

## Data

All state lives in the browser (`localStorage`) with optional Google Sheets push/pull and
local Excel (.xlsx) export via SheetJS. There is no backend. The pending full-sync client uses
`apps-script-all-data.gs` to sync Tracker, Event Memory, Install Base, CRM Contacts, OIM forms,
chat history and every dropdown list. See `GOOGLE_SHEET_SETUP.md`. The production site still
runs the previous deployment until a new site deployment is approved.

## Fixed

Commit `410cf9a` repaired two fatal `SyntaxError`s that prevented the app script from
parsing at all (the page rendered as a dead shell):

1. `normalizeDateDisplay()` returned a template literal containing literal backslashes
   (`` \`\${dd}/\${mm}/\${yyyy}\` ``), which is invalid JavaScript.
2. `getFilteredTracker()` closed `.filter(...)` before `.sort(...)`, leaving a stray `})`
   that produced `SyntaxError: Unexpected token ')'`.

## Notes

- **Gemini key.** Not stored in this file (`geminiApiKey: ''`). The app calls `/api/gemini`
  when no personal key is entered; that function reads `GEMINI_API_KEY` from the Vercel
  project's environment variables. A personal key typed into Settings is kept in
  `localStorage` and used directly only as a fallback for local/offline copies.
- **Sheets endpoint.** The Apps Script URL and token are no longer in the client source:
  `index.html` calls `/api/sheets`, which supplies them from the Vercel environment. Existing
  localStorage configs are migrated once (`cfgVersion: 2`).
- **Residual exposure.** The old Apps Script URL was public in earlier deployments and, when
  probed on 2026-11-29, returned the whole spreadsheet with **no token required**. Hiding it in
  the new build does not revoke it. The script's deployment must be rotated / given a secret
  check to actually close that hole. The Google Sheets ID is still present in the client for
  the "Open Google Sheet" link.
- Deployment protection (`ssoProtection: all_except_custom_domains`) exempts the production
  domain, so `anasiaprocess.vercel.app` is publicly reachable by design.

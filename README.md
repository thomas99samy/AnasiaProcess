# Anasia — Process Automation Cockpit

Single-file web app (HTML + Tailwind CDN + vanilla JS) for tracking the service/spares
pipeline, commission gates, event memory, and an AI "Second Brain" powered by the Gemini API.

## Live

- Production: https://anasiaprocess.vercel.app (behind Vercel Authentication)
- Vercel project: `anasiaprocess`

## Structure

```
index.html      # the entire application, served at /
api/gemini.js   # POST /api/gemini — Gemini proxy, key held in Vercel env
README.md
```

The Vercel project has **no root directory** and **no framework preset**, so the app must stay
at the repository root as `index.html`. Pushing to `main` triggers a production deployment.

> A previous deployment served the app from `src/.vercel/output/static/` as a *prebuilt*
> upload. That layout does not work with Git-connected deployments, which is why the site
> returned `404 NOT_FOUND` after the first push.

## Data

All state lives in the browser (`localStorage`) with optional Google Sheets push/pull and
local Excel (.xlsx) export via SheetJS. There is no backend.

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
- **Sheets endpoint.** `DEFAULT_SHEETS_ENDPOINT` (an Apps Script web app URL) and
  `GOOGLE_SHEET_URL` are both in the client source and therefore public. Anyone who reads
  the HTML can call the endpoint. `state.cfg.sheetsToken` is sent from the browser, so it is
  not a secret either. Treat the sheet as readable/writable by anyone with the link until the
  endpoint is moved behind a server-side proxy.
- Deployment protection (`ssoProtection: all_except_custom_domains`) exempts the production
  domain, so `anasiaprocess.vercel.app` is publicly reachable by design.

# Restore the current live version

This folder is a snapshot of the version deployed before any Install Base redesign preview work.

- GitHub commit: `6a564d0d8dc0b0b5700f79d40121f69d4ff18f04`
- Commit date: `2026-11-29T11:01:46Z`
- Commit message: `Add row identity, rate limits, and record completed hardening`
- Vercel project: `anasiaprocess`
- Production URL: `https://anasiaprocess.vercel.app`

Use this only if a later change breaks the live app.

## Option A — promote the old deployment in Vercel

This is the cleanest restore because it keeps the exact build and environment variables.

1. Open the Vercel dashboard for `anasiaprocess`.
2. Open **Deployments**.
3. Find the deployment for commit `6a564d0d8dc0b0b5700f79d40121f69d4ff18f04`.
4. Open its menu and choose **Promote to Production**.
5. Confirm the production domain is back on that deployment.

## Option B — restore the files and redeploy

1. Close or finish any work in `index.html` that should not be published.
2. Copy these files from this folder into the repository:
   - `index.html` -> repository root
   - `api/gemini.js` -> `api/gemini.js`
   - `api/sheets.js` -> `api/sheets.js`
3. Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File verify.ps1` from this folder. Snapshot checks must pass; the current-repository comparison is informational until the files are copied back.
4. Commit and push the restored files to `thomas99samy/AnasiaProcess`.
5. Redeploy in Vercel.
6. Keep Vercel Authentication enabled for the new deployment.

`apps-script.gs` in this folder is for reference only. Restoring that local file does not redeploy the Google Apps Script web app. If the Apps Script side also needs reverting, deploy the reference copy manually and update `SHEETS_ENDPOINT` only if the `/exec` URL changes.

## Environment variables

The snapshot does not contain secrets. Vercel must still have:

- `GEMINI_API_KEY`
- `SHEETS_ENDPOINT`
- `SHEETS_TOKEN`

`CONFIG.API_SECRET` in `index.html` must match `SHEETS_TOKEN`.

## Verification after restore

While signed in to Vercel:

1. Open `https://anasiaprocess.vercel.app`.
2. Confirm the page loads without browser console errors.
3. Confirm the existing Install Base view is the old one, not Version E.
4. Test one Gemini action and one authenticated Sheets action.
5. Open the production URL in a signed-out browser and confirm it shows the Vercel login gate, not the app.

If any check fails, stop and report the exact error before making further changes.

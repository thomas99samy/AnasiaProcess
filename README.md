# Anasia — Process Automation Cockpit

Single-file web app (HTML + Tailwind CDN + vanilla JS) for tracking the service/spares
pipeline, commission gates, event memory, and an AI "Second Brain" powered by the Gemini API.

## Live

- Production: https://anasiaprocess.vercel.app (behind Vercel Authentication)
- Vercel project: `anasiaprocess`

## Structure

```
index.html    # the entire application, served at /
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

- The Gemini API key is stored in `state.cfg.geminiApiKey` inside the HTML. Because the file
  is publicly fetchable once deployment protection is off, the key is readable by anyone who
  has the file. Move it behind a serverless proxy before making the site public.
- Deployment protection (`ssoProtection: all_except_custom_domains`) is currently enabled, so
  `*.vercel.app` URLs require a Vercel login.

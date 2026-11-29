# Anasia — Process Automation Cockpit

Single-file web app (HTML + Tailwind CDN + vanilla JS) for tracking the service/spares
pipeline, commission gates, event memory, and an AI "Second Brain" powered by the Gemini API.

## Live

- Production: https://anasiaprocess.vercel.app (behind Vercel Authentication)
- Vercel project: `anasiaprocess`
- Vercel root directory: `src`

## Structure

```
src/index.html    # the entire application
```

Vercel builds this as a static site. Pushing to `main` triggers a production deployment.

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

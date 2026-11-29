# Install Base — previews and applied UI

`install-base-preview.html` is a standalone copy of the live app with a new Install Base tab.
The approved Version E UI has been merged and deployed. The deployed site now includes it.

Open the file directly in Chrome/Edge. A banner at the top marks it as a preview. It uses
separate `localStorage` keys (`thomas_sb_data_v3_ibpreview` / `thomas_sb_cfg_v3_ibpreview`),
so nothing here can overwrite live workspace data.

## UI comparison versions

The original grouped layout is retained in `install-base-preview.html`. Four original redesign
options remain review-only; Version E was reviewed, merged and deployed:

| File | Layout |
|---|---|
| `install-base-versions.html` | Menu page linking to A/B/C/D/E |
| `install-base-variant-A.html` | Flat sortable table, Pipeline-like |
| `install-base-variant-B.html` | Customer cards + accordion |
| `install-base-variant-C.html` | Customer rail + sub-group filters + compact table |
| `install-base-variant-D.html` | Dark shutdown/health dashboard + simple component table |
| `install-base-variant-E.html` | Approved proposal: summary dashboard + 50-row paginated table + detail drawer |

Every preview variant keeps the same data model, CRUD, AI, Event suggestion, Excel tab, isolated
storage and disabled sheet sync. The banner in each variant switches between A/B/C/D and between
three scope treatments: **Only new tab**, **+ Watch card**, and **Whole preview**. The scope choice
is stored locally. Those preview banners and scope controls were removed from `index.html`.

**Previous base: Version B — customer cards + accordion.** Thomas found it unhelpful for the Abu
Qir file because one customer card held 313 rows. **Approved, applied and deployed: Version E —
dashboard + paginated table + detail drawer**, built directly from the Abu Qir mapping.

A separate data-driven preview is available at `install-base-abu-qir-test.html`, built from
`Abu Qir IB.xlsx`. Mapping rules and the zero-error audit are recorded in
`INSTALL_BASE_ABU_QIR_TEST.md`. Those 313 rows were intentionally **not** imported into
`index.html`; the production Install Base starts empty and is populated by manual entry, Excel
import or Sheets sync.

Revalidated layout: customer cards now use masonry-style columns instead of an equal-height grid.
A collapsed card shrinks to its header only, the remaining cards reflow immediately, and vertical
spacing is consistent. Final browser check confirmed ENPPI card height drops from 265px to 83px
when collapsed and the next card moves up from top 700px to 517px.

## What was added

| Area | Change |
|---|---|
| Navigation | New **Install Base** tab with a component-count badge |
| Data model | 19-column `INSTALL_HEADERS`, one row per physical component (Valve / Actuator / Positioner / Other) with generic any-to-any links |
| Storage | `state.installBase`, persisted and isolated from the live app |
| Row identity | `Install_ID` plus `rowNum` carried on every sync row (same protection as the Tracker) |
| Grouping | Customer → Factory → Site → Area/Line, each level optional; blank levels render as "Ungrouped". Regroup by Factory, Site, Area/Line or none |
| Diagnostics | Search, customer/component/status filters, and chips for Linked, shutdown ≤30d, shutdown passed, missing type code, missing serial, never serviced |
| Command Center | New "Install Base Watch" panel with active components, near-term and overdue shutdowns, incomplete-record counts, and next three shutdowns |
| CRUD | Add/edit/delete component, inline Status edit, component badge, link editor (relationship + Install_ID and/or tag/serial), optional illustrative sample loader |
| Dates | DD/MM/YYYY display, ISO internally; "in N days" / "N days ago" / "N days past" badges. No invented service intervals |
| Event Memory | "Suggest Event" button opens a **prefilled event for review** — it never writes automatically |
| AI | `/install` chat briefing; Install Base rows added to chat context; `/log` can detect components by tag/serial and **update by serial first, then tag**, or add as new, only after you click Apply/Add. Row-level drafting now requires an explicit click before Gemini is called |
| Excel | Export/import now has a fifth tab, `Install_Base` |
| Sheets sync | Production code sends an `installBase` array; this preview hard-disables all sheet reads/writes so it cannot touch the live sheet |
| Settings | Note explaining that an `Install_Base` tab is required in Apps Script before sheet sync can persist components |

## Column order (A–S)

`Install_ID`, `Customer`, `Factory`, `Site`, `Area_Line`, `Component_Type`,
`Object_Tag`, `Object_Description`, `Type_Code`, `Serial_Number`,
`Installed_Date`, `Last_Serviced`, `Last_Parts_Change`, `Parts_Changed`,
`Last_Shutdown`, `Next_Shutdown`, `Status`, `Notes`, `Links`

`Links` is a JSON string in the flat sheet row. Each entry has `Relation`, `Target_ID`,
`Target_Tag` and `Target_Serial`. A link may use an existing Install ID and/or a tag/serial,
so components can be recorded as connected even when the other component is not yet in the sheet.

## Deliberate decisions

- **Flat rows, grouped in the UI.** Spreadsheet rows stay flat; the hierarchy is a presentation
  choice so a customer with no factory/site/line is not forced to invent one.
- **One row per physical component.** Valve, actuator and positioner are separate rows because
  they are not always connected. A generic any-to-any `Links` field records the relationship
  explicitly; nothing is inferred from tag names or descriptions.
- **`Object_Tag` and `Object_Description` are separate** — a tag is not a description.
- **No invented thresholds.** "Overdue" is only applied to a stated date that has passed;
  the app does not decide when service is due.
- **Shutdown → Event is a suggestion only.** A human saves it.
- **Sample rows are explicitly labelled** `ILLUSTRATIVE PREVIEW DATA` — they reuse tags already
  present in your workspace and leave all other facts blank.

## Applied and deployed to index.html (2026-11-29)

After explicit approval, the Version E Install Base UI was merged into local `index.html`. The
preview banner, scope buttons, scope script, preview watch card, illustrative sample actions and
isolated preview storage keys were removed. Production keys (`thomas_sb_data_v3`,
`thomas_sb_cfg_v3`) and `PREVIEW_MODE = false` were restored. `PRELOADED_INSTALL_BASE` is empty:
the 313 Abu Qir rows were **not** imported.

Audit: no JavaScript errors; all inline scripts parse; no duplicate IDs; 22 tracker rows, 5 events
and 0 install components on a clean load; Install Base nav present; empty dashboard shows 0 rows;
manual add, customer filter, detail drawer, 5-tab Excel export and Sheets pull all passed; all 79
inline handlers resolve; no `/api/sheets` requests during normal local rendering. The only browser
console entry is a blocked Google Fonts request in the local `file://` preview. Screenshot:
`index-install-base-applied.png`.

Deployed from commit `48d2e79a03f91d3c9003469206bd165944dbef9a`. The Vercel check on that commit
reported success, and opening `https://anasiaprocess.vercel.app` still shows the Vercel
Authentication login gate.

## Version E audit (2026-11-29)

`install-base-variant-E.html` loads the same 313 Abu Qir components with isolated keys
(`thomas_sb_data_v3_ibe`, `thomas_sb_cfg_v3_ibe`, `ibVariantEScope`). It replaces the single long
customer card with KPI cards, lifecycle/component-mix summaries, a **Customer and plant** panel,
a **Needs human review** panel, and a table limited to 50 rows per page. The table now shows
Customer/Factory, has a Customer filter and sort option, and uses an **Inspect** button.

The detail drawer is organised for faster reading: **Customer and plant** (Customer, Factory, Site,
Area/Line), **Part history from Excel** (source row, source component column, source tag code,
source LCS status, tag age, technical age, size, accessories count), **Service history fields**
(installed, serviced, parts change, shutdown dates — shown as "not in source" when blank),
component identity fields, parsed links, source note and Edit / Suggest / Copy actions.

Audit: zero console errors; all inline scripts parse; no duplicate IDs; 313 components; 50 rows on
page 1 and 50 on page 2; 9 table columns; Customer card filter returns the Abu Qir group; detail
drawer shows 4 customer cells, 8 history cells, 6 service cells and 8 identity cells; Positioner
filter returns 143; Search `LV 305507A` returns 3; Obsolete status returns 15; Needs-attention
view returns 16; detail drawer opens and closes; Excel export still produces 5 tabs and 313 rows;
all inline handlers resolve; sheet sync made zero fetch calls. Screenshots: `variant-E-dashboard.png`
and `variant-E-detail.png`.

The Version E preview file remains review-only; its approved UI is the one now in `index.html`.

## Final pre-publish audit — Version B (2026-11-29)

- Fresh load: zero console errors; all 15 inline scripts parse; no duplicate element IDs; `XLSX` and `lucide` load; 22 tracker rows, 5 events, 6 install components and 19 `Install_Base` headers; no `/api/sheets` request; `PREVIEW_MODE = true`.
- Dynamic handlers: every inline handler in all six tabs and all eight modals resolves to a defined function. Clicking through every tab, both AI sub-tabs and every modal produced zero console errors.
- AI parser: a partial result containing only `draftReply` renders the draft plus a clear "Partial extraction result" notice, hides Tracker actions and throws no error. A complete schema renders Add to Tracker and Copy TSV. Stubbed Gemini parse, add-to-tracker, chat and row-draft paths all completed with zero console errors and no real network call.
- CRUD and persistence: add, edit, inline status change and delete all work; links survive edits; `saveDataLocal()` → `loadPersisted()` restores the added component and its link. The in-app file preview clears `localStorage` on browser reload, so live reload persistence still needs one authenticated check after deployment.
- Excel: the workbook has five tabs (`Tracker`, `Event_Memory`, `Summary`, `Lists`, `Install_Base`); import restores 22/5/6 rows with 19 headers and preserves both links on `IB-SAMPLE-03`; the export toast now names all five tabs.
- Filters and layout: component filter, Linked chip and search return expected counts. Scope selector persists `tab` / `card` / `whole` within the document. Collapsing ENPPI reduces its height 265px → 83px and moves the next card up 183px.
- Event hygiene: past-dated open events display **Overdue** with elapsed days (5/5/4/4/3 days in the sample). Stored `Status` is left unchanged for human review and sheet sync.
- Sheet-sync block: with `fetch` stubbed to fail if called, pull, push, `syncAllTargets()` and auto-push made zero fetch calls.

**Version B was not published.** Version E was applied to `index.html` and deployed instead.

## Remaining before Install Base Sheets sync persists components

The UI itself was copied into `index.html` and deployed in commit
`48d2e79a03f91d3c9003469206bd165944dbef9a`.

1. Confirm the grouping and filters with real units.
2. Add an `Install_Base` tab to the Google Sheet with the 19 headers above.
3. Extend the Apps Script `doGet` to return `installBase` and `syncAll` to write it using
   `writeTablePreserveFormatting_`. Test on a **copy** of the sheet first.

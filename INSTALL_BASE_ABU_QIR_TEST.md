# Abu Qir Install Base — preview test

Status: **data preview only**. The redesigned Version E UI was applied and deployed in commit
`48d2e79a03f91d3c9003469206bd165944dbef9a`, but the 313 Abu Qir rows were not imported.

## Source studied

- Input: `C:\Users\tsamy\Downloads\Abu Qir IB.xlsx`
- Sheet: `Export` — 17 columns.
- 175 data rows after excluding the `Total`, `Applied filters`, `Included`, `Market Area`, `Country` and `Plant Status` footer rows.
- 2 data rows had no component code in `Valve`, `Actuator`, `Positioner` or `LimitSwitch`; they were skipped rather than invented.
- Filter metadata in the file identifies Egypt, Abu Qir Fertilizers Co., Abu Qir Fertilizer Plant, and Plant Status not Passive. Those values were used for `Customer` / `Factory`.

## Mapping used in the preview

| Source field | Preview field | Rule |
|---|---|---|
| `Valve` | `Component_Type = Valve`, `Type_Code` | One preview row per filled component column. |
| `Actuator` | `Component_Type = Actuator`, `Type_Code` | Linked to the first filled component in the same source row. |
| `Positioner` | `Component_Type = Positioner`, `Type_Code` | Linked to the first filled component in the same source row. |
| `LimitSwitch` | `Component_Type = Other`, `Type_Code` | Linked to the first filled component in the same source row. |
| Matching `Valve LCS` / `Actuator LCS` / `Positioner LCS` / `Limit switch LCS` | `Status` | Copied as-is: `Active`, `Support`, `Obsolete`, `Unknown`. |
| `Tag` | `Object_Tag` | `N/A` was left blank; no tag was invented. |
| `tag code` | `Notes` | Preserved as source asset ID. It was **not** treated as a serial number. |
| `Size`, `Accessories`, ages, source row and LCS | `Notes` | Kept as provenance for human review. |

Result: **173 source rows produced 313 component rows** — Valve 72, Actuator 83, Positioner 143, Other 15. There are 140 same-row links. Status counts: Active 271, Support 26, Obsolete 15, Unknown 1. 202 components have a tag; 111 do not.

No dates, serial numbers, Site, Area_Line, service history or shutdown dates exist in the source file, so those fields are intentionally blank. They are counted as incomplete in the UI and were not invented.

## Preview file

`install-base-abu-qir-test.html` — a copy of Version B with this data loaded.

It uses isolated storage keys (`thomas_sb_data_v3_ibabuqir`, `thomas_sb_cfg_v3_ibabuqir`) and scope key `ibAbuQirScope`. `PREVIEW_MODE = true` hard-blocks every sheet read/write.

Open it directly in Chrome/Edge. Use **Reload source** in the Install Base toolbar to restore the mapped data.

## Component-by-component review

`install-base-abu-qir-review.html` is a standalone inspection page built from the same mapped rows.
It shows all 313 components in a searchable/filterable table with source row, Install ID, component
type, tag, type code, status, link count and provenance notes. Click any row to inspect all 18
visible fields, parsed links and the full source note. It also exports the filtered view to CSV.

Screenshots: `abu-qir-review-overview.png` and `abu-qir-review-detail.png`.

Review-page audit: zero console errors; 313 table rows; search returns 3 for `LV 305507A`;
component filter returns 143 Positioners; Linked filter returns 140; detail modal shows 18 fields
and closes correctly.

## Final preview audit — zero console errors

- Fresh load: all inline scripts parse; no duplicate element IDs; `XLSX` and `lucide` load; `PREVIEW_MODE = true`; 22 tracker rows, 5 events, 313 install components and 19 `Install_Base` headers.
- Mapping integrity: no duplicate `Install_ID`; no link points to a missing component; 140 links total.
- Filters: all 313; Valve 72, Actuator 83, Positioner 143, Other 15; Linked 140; search by tag and by source `tag code` both return 3 rows; no false shutdown filters.
- Card behaviour: one Abu Qir customer card; fully expanded it renders every component, and collapsing reduces the card to its 89px header.
- Modal: status dropdown includes `Active`, `Support`, `Obsolete`, `Unknown`, `Standby`, `Removed`.
- Lifecycle badge colours corrected: `Active` / `Support` green, `Standby` / `Unknown` amber, `Obsolete` rose, `Removed` slate. The same fix was applied to `install-base-variant-B.html`.
- Event suggestion: source rows have no `Next_Shutdown`, so suggestion buttons stay disabled and the direct function opens nothing. No event is saved automatically.
- Persistence: `saveDataLocal()` → `loadPersisted()` restores all 313 components.
- Excel: workbook has `Tracker`, `Event_Memory`, `Summary`, `Lists`, `Install_Base`; export/import restores 22/5/313 rows, 19 headers and all 140 links.
- Sheet sync block: with `fetch` stubbed to fail if called, pull, push, `syncAllTargets()` and auto-push made **zero** fetch calls. No `/api/sheets` request occurred on load.

## Not done

- The 313 preview rows were not imported into `index.html`.
- The preview data and preview files were not used in the deployed build; only the approved UI was.
- No Google Sheet or Apps Script changes.
- No source values were inferred beyond the file contents.

Before production use, Thomas should confirm how `Support`, `Obsolete` and `Unknown` should be treated operationally, and provide Site / Area / Line and shutdown data if the hierarchy needs sub-groups.

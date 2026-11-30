/**
 * Thomas's Second Brain — Live Google Sheets Endpoint & Daily Digest
 * Bound to: Commition (Tabs: Tracker, Event_Memory, Summary, Lists)
 *
 * SECURITY: CONFIG.API_SECRET must match SHEETS_TOKEN in Vercel (Production).
 * The /api/sheets proxy sends it as ?token= on GET and as "token" in the POST body.
 */

const CONFIG = {
  RECIPIENT_EMAIL: "thomas.samy@anasia.com", // Replace with your email for daily digest
  API_SECRET: "c5f0dcb018b964e74f1bf15d2fb88232880eeefb729f1202678facc985c68827",
  TRACKER_SHEET: "Tracker",
  EVENTS_SHEET: "Event_Memory",
  LISTS_SHEET: "Lists"
};

const TRACKER_HEADERS = [
  "RFQ/PR", "Opportunity", "Subject", "Customer", "Type",
  "Date Acquired", "Status", "Follow Up", "Follow Up Date",
  "Follow Up Comment", "Account", "PO #",
  "Invoice #", "OIM #", "OIM Date"
];

const EVENT_HEADERS = [
  "Event_ID", "Event_Date", "Event_Time", "Event_Type",
  "Title", "Linked_Ref", "Stakeholders", "Prep_or_Outcome", "Status"
];

/**
 * GET endpoint: Pulls live Tracker rows, Event_Memory rows, and Lists dropdowns.
 */
function doGet(e) {
  try {
    const token = (e && e.parameter && e.parameter.token) || "";
    if (!isAuthorized_(token)) {
      return jsonResponse_({ ok: false, error: "Unauthorized token" });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tracker = readTable_(ss.getSheetByName(CONFIG.TRACKER_SHEET), TRACKER_HEADERS);
    const events = readTable_(ss.getSheetByName(CONFIG.EVENTS_SHEET), EVENT_HEADERS);
    const lists = readLists_(ss.getSheetByName(CONFIG.LISTS_SHEET));

    return jsonResponse_({
      ok: true,
      spreadsheetTitle: ss.getName(),
      syncedAt: new Date().toISOString(),
      tracker: tracker,
      events: events,
      lists: lists
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

/**
 * POST endpoint: Receives updates from the Assistant UI.
 * Note: UI sends Content-Type: text/plain;charset=utf-8 to avoid browser CORS preflight blocks.
 */
function doPost(e) {
  let payload;
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    payload = JSON.parse(raw);
  } catch (err) {
    return jsonResponse_({ ok: false, error: "Invalid JSON body" });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse_({ ok: false, error: "Body must be a JSON object" });
  }

  // Authorize BEFORE taking the script lock so unauthenticated callers cannot hold it.
  if (!isAuthorized_(payload.token || (e && e.parameter ? e.parameter.token : ""))) {
    return jsonResponse_({ ok: false, error: "Unauthorized token" });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = payload.action || "syncAll";

    if (action === "syncAll") {
      let trackerCount = 0;
      let eventCount = 0;

      if (Array.isArray(payload.tracker)) {
        trackerCount = writeTablePreserveFormatting_(
          ss.getSheetByName(CONFIG.TRACKER_SHEET),
          TRACKER_HEADERS,
          payload.tracker
        );
      }

      if (Array.isArray(payload.events)) {
        eventCount = writeTablePreserveFormatting_(
          ss.getSheetByName(CONFIG.EVENTS_SHEET),
          EVENT_HEADERS,
          payload.events
        );
      }

      return jsonResponse_({
        ok: true,
        action: "syncAll",
        trackerCount: trackerCount,
        eventCount: eventCount,
        syncedAt: new Date().toISOString()
      });
    }

    if (action === "appendTrackerRow" && payload.row) {
      const sheet = ss.getSheetByName(CONFIG.TRACKER_SHEET);
      const rowArr = TRACKER_HEADERS.map(h => payload.row[h] !== undefined ? String(payload.row[h]) : "");
      const nextRow = Math.max(2, sheet.getLastRow() + 1);
      sheet.getRange(nextRow, 1, 1, TRACKER_HEADERS.length).setValues([rowArr]);
      return jsonResponse_({ ok: true, action: "appendTrackerRow", rowNum: nextRow, syncedAt: new Date().toISOString() });
    }

    return jsonResponse_({ ok: false, error: "Unsupported action: " + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/**
 * Daily 08:00 AM Digest: Commission Gate alerts + due/overdue follow-ups + next 7 days events.
 */
function sendDailyFollowUpDigest() {
  if (!CONFIG.RECIPIENT_EMAIL || CONFIG.RECIPIENT_EMAIL === "your.email@company.com") return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tracker = readTable_(ss.getSheetByName(CONFIG.TRACKER_SHEET), TRACKER_HEADERS);
  const events = readTable_(ss.getSheetByName(CONFIG.EVENTS_SHEET), EVENT_HEADERS);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

  const commissionAlerts = [];
  const urgentItems = [];

  tracker.forEach(r => {
    const status = (r["Status"] || "").trim();
    const customer = r["Customer"] || "(No Customer)";
    const subject = r["Subject"] || "(Missing Subject)";
    const owner = r["Follow Up"] || "UNASSIGNED";
    const po = (r["PO #"] || "").trim();
    const invoiceNo = (r["Invoice #"] || "").trim();
    const oimNo = (r["OIM #"] || "").trim();
    const oimDate = (r["OIM Date"] || "").trim();

    if (status === "Closed" && (!po || !invoiceNo || !oimNo || !oimDate)) {
      const gaps = [];
      if (!po) gaps.push("PO # MISSING");
      if (!invoiceNo) gaps.push("Invoice # MISSING");
      if (!oimNo) gaps.push("OIM # NOT ADDED YET");
      if (!oimDate) gaps.push("OIM Date MISSING");
      commissionAlerts.push(`[CLOSED GAP] ${customer} | ${subject} | ${gaps.join(" | ")}`);
    } else if (
      (status === "With Vendor" || status === "PO Received - Logistics" || status === "Service In Progress") &&
      !po
    ) {
      commissionAlerts.push(`[MISSING PO] ${customer} | ${subject} (Owner: ${owner})`);
    }

    if (status === "Closed" || status === "Lost / Cancelled" || status === "Out of Scope" || status === "On Hold") return;

    const fuDate = parseFlexibleDate_(r["Follow Up Date"]);
    if (fuDate && fuDate <= today) {
      urgentItems.push(`[${status.toUpperCase()}] ${customer} (${r["Type"]}) | Owner: ${owner} | Due: ${r["Follow Up Date"] || "NONE"} | ${r["Follow Up Comment"]}`);
    }
  });

  const upcomingEvents = [];
  events.forEach(ev => {
    if ((ev["Status"] || "").trim() !== "Upcoming") return;
    const d = parseFlexibleDate_(ev["Event_Date"]);
    if (d && d >= today && d <= nextWeek) {
      upcomingEvents.push(`${ev["Event_Date"]} ${ev["Event_Time"]} | ${ev["Event_Type"]}: ${ev["Title"]} (${ev["Stakeholders"]})`);
    }
  });

  if (!commissionAlerts.length && !urgentItems.length && !upcomingEvents.length) return;

  const body = [
    "=== 1. COMMISSION GATE ALERTS ===",
    commissionAlerts.length ? commissionAlerts.join("\n") : "None",
    "",
    "=== 2. DUE/OVERDUE FOLLOW-UPS ===",
    urgentItems.length ? urgentItems.join("\n") : "None",
    "",
    "=== 3. UPCOMING EVENTS (NEXT 7 DAYS) ===",
    upcomingEvents.length ? upcomingEvents.join("\n") : "None",
    "",
    "Open Master Sheet: " + ss.getUrl()
  ].join("\n");

  MailApp.sendEmail(CONFIG.RECIPIENT_EMAIL, "Daily Service Sales & Commission Digest", body);
}

/* ---------------- Internal Helpers ---------------- */

function isAuthorized_(token) {
  const expected = String(CONFIG.API_SECRET || "").trim();
  if (!expected) return false; // fail closed: an unconfigured endpoint must never be open
  return String(token || "").trim() === expected;
}

function readTable_(sheet, headers) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const numRows = sheet.getLastRow() - 1;
  const values = sheet.getRange(2, 1, numRows, headers.length).getDisplayValues();
  const rows = [];

  values.forEach((vals, idx) => {
    const hasData = vals.some(v => String(v).trim() !== "");
    if (!hasData) return;
    const obj = { rowNum: idx + 2 };
    headers.forEach((h, colIdx) => {
      obj[h] = vals[colIdx] !== undefined ? String(vals[colIdx]).trim() : "";
    });
    rows.push(obj);
  });
  return rows;
}

function writeTablePreserveFormatting_(sheet, headers, records) {
  if (!sheet) throw new Error("Target sheet tab not found.");
  const colCount = headers.length;
  const existingLastRow = sheet.getLastRow();

  if (existingLastRow >= 2) {
    // clearContent() preserves all dropdown validations, colors, and borders
    sheet.getRange(2, 1, existingLastRow - 1, colCount).clearContent();
  }

  if (!records || records.length === 0) return 0;

  // Write each record back to its original row when rowNum is supplied.
  // This keeps row identity stable if the local array order changes.
  // Records without a rowNum (new rows) are appended to the next free row.
  let nextFreeRow = Math.max(2, existingLastRow + 1);

  records.forEach(rec => {
    const rn = Number(rec.rowNum);
    let targetRow;
    if (Number.isInteger(rn) && rn >= 2) {
      targetRow = rn;
      nextFreeRow = Math.max(nextFreeRow, rn + 1);
    } else {
      targetRow = nextFreeRow++;
    }
    const rowArr = headers.map(h => (rec[h] !== undefined && rec[h] !== null) ? String(rec[h]) : "");
    sheet.getRange(targetRow, 1, 1, colCount).setValues([rowArr]);
  });

  return records.length;
}

function readLists_(sheet) {
  const fallback = {
    status: [
      "RFQ Received", "Technical Quote Prep", "Awaiting Technical Approval",
      "Priced Quote Prep", "Awaiting PO", "PO Received - Logistics", "With Vendor",
      "Service Request", "Service Quote Sent", "Awaiting Site Access",
      "Service Scheduled", "Service In Progress", "Service Report Sent", "Awaiting Completion",
      "Closed", "Lost / Cancelled", "Out of Scope", "On Hold"
    ],
    type: ["Spares", "Service", "Sales"]
  };
  if (!sheet) return fallback;

  const lastRow = sheet.getLastRow();
  const col = (c) => {
    const rows = Math.min(lastRow, 200) - 1;
    if (rows <= 0) return [];
    return sheet.getRange(2, c, rows, 1).getDisplayValues().map(r => r[0].trim()).filter(Boolean);
  };

  return {
    status: col(1).length ? col(1) : fallback.status,
    type: col(4).length ? col(4) : fallback.type
  };
}

function parseFlexibleDate_(str) {
  if (!str) return null;
  const s = String(str).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return null;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

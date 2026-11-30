/**
 * Anasia — All-Data Google Sheets Endpoint (v2)
 *
 * IMPORTANT: This file REPLACES the old apps-script.gs. Do not keep both files
 * in the same Apps Script project, or the function names will collide.
 *
 * Setup:
 * 1. In Apps Script → Project Settings → Script properties, add:
 *      API_SECRET   = the same value as Vercel SHEETS_TOKEN
 *      DIGEST_EMAIL = (optional) address for the daily digest
 * 2. Deploy → New deployment → Web app:
 *      Execute as: Me
 *      Who has access: Anyone
 * 3. If the /exec URL changes, update the Vercel env var SHEETS_ENDPOINT.
 *
 * The script creates any missing tabs on the first successful sync.
 */

const CONFIG = {
  API_SECRET_PROPERTY: 'API_SECRET',
  DIGEST_EMAIL_PROPERTY: 'DIGEST_EMAIL',
  TRACKER_SHEET: 'Tracker',
  EVENTS_SHEET: 'Event_Memory',
  INSTALL_SHEET: 'Install_Base',
  CRM_SHEET: 'CRM_Contacts',
  OIM_SHEET: 'OIM_Forms',
  CHAT_SHEET: 'Chat_History',
  LISTS_SHEET: 'Lists',
  SUMMARY_SHEET: 'Summary'
};

const TRACKER_HEADERS = [
  'RFQ/PR', 'Opportunity', 'Subject', 'Customer', 'Type',
  'Date Acquired', 'Status', 'Follow Up', 'Follow Up Date',
  'Follow Up Comment', 'Account', 'PO #',
  'Invoice #', 'OIM #', 'OIM Date'
];

const EVENT_HEADERS = [
  'Event_ID', 'Event_Date', 'Event_Time', 'Event_Type',
  'Title', 'Linked_Ref', 'Stakeholders', 'Prep_or_Outcome', 'Status'
];

const INSTALL_HEADERS = [
  'Install_ID', 'Customer', 'Factory', 'Site', 'Area_Line', 'Component_Type',
  'Object_Tag', 'Object_Description', 'Type_Code', 'Serial_Number',
  'Installed_Date', 'Last_Serviced', 'Last_Parts_Change', 'Parts_Changed',
  'Last_Shutdown', 'Next_Shutdown', 'Status', 'Notes', 'Links'
];

const CRM_HEADERS = [
  'Contact_ID', 'Factory', 'Company', 'Contact_Name', 'Address', 'Tel', 'Fax',
  'Source_OIM', 'Source_Ref', 'Source_UID', 'Updated_At', 'Last_Used_At', 'Created_At'
];

const OIM_FORM_HEADERS = [
  'Form_ID', 'Source_UID', 'OIM_Number', 'Updated_At',
  'oimNumber', 'mc', 'date', 'offerRef', 'supplier', 'principalHeader',
  'to', 'salesEngineer', 'company', 'contactName', 'address', 'tel', 'fax',
  'projectPrincipal', 'quantity', 'objectOfSupply', 'sampleForTrial',
  'poDate', 'exAmount', 'currency', 'sellingPrice', 'euroRate', 'finalDiscount',
  'commissionRate', 'deliveryTerms', 'weekOfDelivery', 'installationBy',
  'netCurrency', 'paymentTerms', 'remarks', 'preparedBy', 'managementApproval'
];

const CHAT_HEADERS = ['Chat_ID', 'Timestamp', 'Role', 'Text'];

const LIST_HEADERS = [
  'Status', 'Follow_Up', 'Account', 'Type',
  'Event_Types', 'Event_Statuses', 'Install_Status', 'Install_Component_Types'
];

const LIST_KEYS = [
  'status', 'followUp', 'account', 'type',
  'eventTypes', 'eventStatuses', 'installStatus', 'installComponentTypes'
];

const SUMMARY_HEADERS = ['Metric', 'Value', 'Updated_At'];

/**
 * GET: pulls every persisted app table plus dropdown lists.
 */
function doGet(e) {
  try {
    const token = (e && e.parameter && e.parameter.token) || '';
    if (!isAuthorized_(token)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized token' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tracker = readTable_(ensureSheet_(ss, CONFIG.TRACKER_SHEET, TRACKER_HEADERS), TRACKER_HEADERS);
    const events = readTable_(ensureSheet_(ss, CONFIG.EVENTS_SHEET, EVENT_HEADERS), EVENT_HEADERS);
    const installBase = readTable_(ensureSheet_(ss, CONFIG.INSTALL_SHEET, INSTALL_HEADERS), INSTALL_HEADERS);
    const contacts = readTable_(ensureSheet_(ss, CONFIG.CRM_SHEET, CRM_HEADERS), CRM_HEADERS);
    const oimForms = readTable_(ensureSheet_(ss, CONFIG.OIM_SHEET, OIM_FORM_HEADERS), OIM_FORM_HEADERS);
    const chatHistory = readTable_(ensureSheet_(ss, CONFIG.CHAT_SHEET, CHAT_HEADERS), CHAT_HEADERS);
    const lists = readLists_(ensureSheet_(ss, CONFIG.LISTS_SHEET, LIST_HEADERS));

    return jsonResponse_({
      ok: true,
      spreadsheetTitle: ss.getName(),
      syncedAt: new Date().toISOString(),
      tracker: tracker,
      events: events,
      installBase: installBase,
      contacts: contacts,
      oimForms: oimForms,
      chatHistory: chatHistory,
      lists: lists
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  }
}

/**
 * POST: writes every persisted app table back to its own tab.
 */
function doPost(e) {
  let payload;
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    payload = JSON.parse(raw);
  } catch (err) {
    return jsonResponse_({ ok: false, error: 'Invalid JSON body' });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return jsonResponse_({ ok: false, error: 'Body must be a JSON object' });
  }

  if (!isAuthorized_(payload.token || (e && e.parameter ? e.parameter.token : ''))) {
    return jsonResponse_({ ok: false, error: 'Unauthorized token' });
  }

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const action = payload.action || 'syncAll';

    if (action === 'syncAll') {
      const counts = {
        tracker: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.TRACKER_SHEET, TRACKER_HEADERS), TRACKER_HEADERS, payload.tracker),
        events: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.EVENTS_SHEET, EVENT_HEADERS), EVENT_HEADERS, payload.events),
        installBase: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.INSTALL_SHEET, INSTALL_HEADERS), INSTALL_HEADERS, payload.installBase),
        contacts: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.CRM_SHEET, CRM_HEADERS), CRM_HEADERS, payload.contacts),
        oimForms: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.OIM_SHEET, OIM_FORM_HEADERS), OIM_FORM_HEADERS, payload.oimForms),
        chatHistory: writeTablePreserveFormatting_(ensureSheet_(ss, CONFIG.CHAT_SHEET, CHAT_HEADERS), CHAT_HEADERS, payload.chatHistory)
      };

      if (payload.lists) {
        writeLists_(ensureSheet_(ss, CONFIG.LISTS_SHEET, LIST_HEADERS), payload.lists);
      }
      writeSummary_(ensureSheet_(ss, CONFIG.SUMMARY_SHEET, SUMMARY_HEADERS), counts);

      return jsonResponse_({
        ok: true,
        action: 'syncAll',
        counts: counts,
        syncedAt: new Date().toISOString()
      });
    }

    if (action === 'appendTrackerRow' && payload.row) {
      const sheet = ensureSheet_(ss, CONFIG.TRACKER_SHEET, TRACKER_HEADERS);
      const rowArr = TRACKER_HEADERS.map(h => payload.row[h] !== undefined ? String(payload.row[h]) : '');
      const nextRow = Math.max(2, sheet.getLastRow() + 1);
      sheet.getRange(nextRow, 1, 1, TRACKER_HEADERS.length).setValues([rowArr]);
      return jsonResponse_({ ok: true, action: 'appendTrackerRow', rowNum: nextRow, syncedAt: new Date().toISOString() });
    }

    return jsonResponse_({ ok: false, error: 'Unsupported action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/**
 * Daily 08:00 AM digest. Reads the same Tracker/Event tabs as before.
 */
function sendDailyFollowUpDigest() {
  const recipient = String(PropertiesService.getScriptProperties().getProperty(CONFIG.DIGEST_EMAIL_PROPERTY) || '').trim();
  if (!recipient) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tracker = readTable_(ensureSheet_(ss, CONFIG.TRACKER_SHEET, TRACKER_HEADERS), TRACKER_HEADERS);
  const events = readTable_(ensureSheet_(ss, CONFIG.EVENTS_SHEET, EVENT_HEADERS), EVENT_HEADERS);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000);

  const commissionAlerts = [];
  const urgentItems = [];

  tracker.forEach(r => {
    const status = (r['Status'] || '').trim();
    const customer = r['Customer'] || '(No Customer)';
    const subject = r['Subject'] || '(Missing Subject)';
    const owner = r['Follow Up'] || 'UNASSIGNED';
    const po = (r['PO #'] || '').trim();
    const invoiceNo = (r['Invoice #'] || '').trim();
    const oimNo = (r['OIM #'] || '').trim();
    const oimDate = (r['OIM Date'] || '').trim();

    if (status === 'Closed' && (!po || !invoiceNo || !oimNo || !oimDate)) {
      const gaps = [];
      if (!po) gaps.push('PO # MISSING');
      if (!invoiceNo) gaps.push('Invoice # MISSING');
      if (!oimNo) gaps.push('OIM # NOT ADDED YET');
      if (!oimDate) gaps.push('OIM Date MISSING');
      commissionAlerts.push('[CLOSED GAP] ' + customer + ' | ' + subject + ' | ' + gaps.join(' | '));
    } else if (
      (status === 'With Vendor' || status === 'PO Received - Logistics' || status === 'Service In Progress') &&
      !po
    ) {
      commissionAlerts.push('[MISSING PO] ' + customer + ' | ' + subject + ' (Owner: ' + owner + ')');
    }

    if (status === 'Closed' || status === 'Lost / Cancelled' || status === 'Out of Scope' || status === 'On Hold') return;

    const fuDate = parseFlexibleDate_(r['Follow Up Date']);
    if (fuDate && fuDate <= today) {
      urgentItems.push('[' + status.toUpperCase() + '] ' + customer + ' (' + r['Type'] + ') | Owner: ' + owner +
        ' | Due: ' + (r['Follow Up Date'] || 'NONE') + ' | ' + r['Follow Up Comment']);
    }
  });

  const upcomingEvents = [];
  events.forEach(ev => {
    if ((ev['Status'] || '').trim() !== 'Upcoming') return;
    const d = parseFlexibleDate_(ev['Event_Date']);
    if (d && d >= today && d <= nextWeek) {
      upcomingEvents.push(ev['Event_Date'] + ' ' + ev['Event_Time'] + ' | ' + ev['Event_Type'] + ': ' +
        ev['Title'] + ' (' + ev['Stakeholders'] + ')');
    }
  });

  if (!commissionAlerts.length && !urgentItems.length && !upcomingEvents.length) return;

  const body = [
    '=== 1. COMMISSION GATE ALERTS ===',
    commissionAlerts.length ? commissionAlerts.join('\n') : 'None',
    '',
    '=== 2. DUE/OVERDUE FOLLOW-UPS ===',
    urgentItems.length ? urgentItems.join('\n') : 'None',
    '',
    '=== 3. UPCOMING EVENTS (NEXT 7 DAYS) ===',
    upcomingEvents.length ? upcomingEvents.join('\n') : 'None',
    '',
    'Open Master Sheet: ' + ss.getUrl()
  ].join('\n');

  MailApp.sendEmail(recipient, 'Daily Service Sales & Commission Digest', body);
}

/* ---------------- Internal helpers ---------------- */

function isAuthorized_(token) {
  const expected = String(PropertiesService.getScriptProperties().getProperty(CONFIG.API_SECRET_PROPERTY) || '').trim();
  if (!expected) return false; // fail closed
  return String(token || '').trim() === expected;
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const current = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
  const matches = current && headers.every((h, i) => String(current[i] || '') === h);
  if (!matches) {
    // Updating row 1 keeps older tabs compatible without deleting any data or formatting.
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readTable_(sheet, headers) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const numRows = sheet.getLastRow() - 1;
  const values = sheet.getRange(2, 1, numRows, headers.length).getDisplayValues();
  const rows = [];

  values.forEach((vals, idx) => {
    const hasData = vals.some(v => String(v).trim() !== '');
    if (!hasData) return;
    const obj = { rowNum: idx + 2 };
    headers.forEach((h, colIdx) => {
      obj[h] = vals[colIdx] !== undefined ? String(vals[colIdx]).trim() : '';
    });
    rows.push(obj);
  });
  return rows;
}

function writeTablePreserveFormatting_(sheet, headers, records) {
  if (!sheet) throw new Error('Target sheet tab not found.');
  const colCount = headers.length;
  const existingLastRow = sheet.getLastRow();

  if (existingLastRow >= 2) {
    // clearContent() preserves validation, colours and borders.
    sheet.getRange(2, 1, existingLastRow - 1, colCount).clearContent();
  }

  if (!records || !records.length) return 0;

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
    const rowArr = headers.map(h => (rec[h] !== undefined && rec[h] !== null) ? String(rec[h]) : '');
    sheet.getRange(targetRow, 1, 1, colCount).setValues([rowArr]);
  });

  return records.length;
}

function readLists_(sheet) {
  const fallback = {
    status: [
      'RFQ Received', 'Technical Quote Prep', 'Awaiting Technical Approval',
      'Priced Quote Prep', 'Awaiting PO', 'PO Received - Logistics', 'With Vendor',
      'Service Request', 'Service Quote Sent', 'Awaiting Site Access',
      'Service Scheduled', 'Service In Progress', 'Service Report Sent', 'Awaiting Completion',
      'Closed', 'Lost / Cancelled', 'Out of Scope', 'On Hold'
    ],
    type: ['Spares', 'Service', 'Sales'],
    followUp: ['', 'Thomas', 'Antonious', 'Team'],
    account: ['Mark', 'Robert', 'Bassem', 'Mina'],
    eventTypes: ['Meeting', 'Site_Visit', 'Quote_Deadline', 'Delivery_ETA', 'Service_Window', 'Follow_Up_Call'],
    eventStatuses: ['Upcoming', 'Completed', 'Rescheduled', 'Cancelled'],
    installStatus: ['Active', 'Support', 'Obsolete', 'Unknown', 'Standby', 'Removed'],
    installComponentTypes: ['Valve', 'Actuator', 'Positioner', 'Other']
  };

  const out = {};
  LIST_KEYS.forEach((key, i) => {
    const values = readListColumn_(sheet, i + 1);
    out[key] = values.length ? values : (fallback[key] || []);
  });
  return out;
}

function readListColumn_(sheet, col) {
  if (!sheet || sheet.getLastRow() < 2) return [];
  const numRows = Math.min(sheet.getLastRow() - 1, 200);
  return sheet.getRange(2, col, numRows, 1).getDisplayValues()
    .map(r => String(r[0] || '').trim())
    .filter(Boolean);
}

function writeLists_(sheet, lists) {
  if (!sheet) throw new Error('Lists sheet not found.');
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, Math.max(lastRow - 1, 1), LIST_HEADERS.length).clearContent();
  }

  LIST_KEYS.forEach((key, i) => {
    const values = Array.isArray(lists[key]) ? lists[key] : [];
    if (!values.length) return;
    sheet.getRange(2, i + 1, values.length, 1).setValues(values.map(v => [String(v)]));
  });
}

function writeSummary_(sheet, counts) {
  const now = new Date().toISOString();
  const rows = [
    ['Tracker rows', counts.tracker || 0, now],
    ['Events', counts.events || 0, now],
    ['Install components', counts.installBase || 0, now],
    ['CRM contacts', counts.contacts || 0, now],
    ['OIM forms', counts.oimForms || 0, now],
    ['Chat messages', counts.chatHistory || 0, now],
    ['Last push', now, now]
  ];
  const lastRow = sheet.getLastRow();
  if (lastRow >= 2) {
    sheet.getRange(2, 1, Math.max(lastRow - 1, 1), SUMMARY_HEADERS.length).clearContent();
  }
  sheet.getRange(2, 1, rows.length, SUMMARY_HEADERS.length).setValues(rows);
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

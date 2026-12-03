'use strict';

// Shared mapping between the app's flat, sheet-shaped state and Supabase rows.
// Used by api/data.js and supabase/migrate.mjs. No credentials are stored here.

const crypto = require('crypto');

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

const CRM_HEADERS = [
  'Contact_ID', 'Factory', 'Company', 'Contact_Name', 'Address', 'Tel', 'Fax',
  'Source_OIM', 'Source_Ref', 'Source_UID', 'Updated_At', 'Last_Used_At', 'Created_At'
];

const INSTALL_HEADERS = [
  'Install_ID', 'Customer', 'Factory', 'Site', 'Area_Line', 'Component_Type',
  'Object_Tag', 'Object_Description', 'Type_Code', 'Serial_Number',
  'Installed_Date', 'Last_Serviced', 'Last_Parts_Change', 'Parts_Changed',
  'Last_Shutdown', 'Next_Shutdown', 'Status', 'Notes', 'Links'
];

const OIM_FIELD_KEYS = [
  'oimNumber', 'mc', 'date', 'offerRef', 'supplier', 'principalHeader', 'to',
  'salesEngineer', 'company', 'contactName', 'address', 'tel', 'fax',
  'projectPrincipal', 'quantity', 'objectOfSupply', 'sampleForTrial',
  'poDate', 'exAmount', 'currency', 'sellingPrice', 'euroRate',
  'finalDiscount', 'commissionRate', 'deliveryTerms', 'weekOfDelivery',
  'installationBy', 'netCurrency', 'paymentTerms', 'remarks', 'preparedBy',
  'managementApproval'
];

const SALES_STATUSES = [
  'RFQ Received', 'Technical Quote Prep', 'Awaiting Technical Approval',
  'Priced Quote Prep', 'Awaiting PO', 'PO Received - Logistics', 'With Vendor'
];
const SERVICE_STATUSES = [
  'Service Request', 'Service Quote Sent', 'Awaiting Site Access',
  'Service Scheduled', 'Service In Progress', 'Service Report Sent', 'Awaiting Completion'
];
const SHARED_STATUSES = ['Closed', 'Lost / Cancelled', 'Out of Scope', 'On Hold'];
const APPROVED_STATUSES = [...SALES_STATUSES, ...SERVICE_STATUSES, ...SHARED_STATUSES];
const APPROVED_ASSIGNEES = ['Thomas', 'Antonious', 'Team'];
const APPROVED_EVENT_STATUSES = ['Upcoming', 'Completed', 'Rescheduled', 'Cancelled'];

const DEFAULT_LISTS = {
  status: APPROVED_STATUSES.slice(),
  type: ['Spares', 'Service', 'Sales'],
  followUp: ['', ...APPROVED_ASSIGNEES],
  account: ['Mark', 'Robert', 'Bassem', 'Mina'],
  eventTypes: ['Meeting', 'Site_Visit', 'Quote_Deadline', 'Delivery_ETA', 'Service_Window', 'Follow_Up_Call'],
  eventStatuses: APPROVED_EVENT_STATUSES.slice(),
  installStatus: ['Active', 'Support', 'Obsolete', 'Unknown', 'Standby', 'Removed'],
  installComponentTypes: ['Valve', 'Actuator', 'Positioner', 'Other']
};

const DB_TABLES = [
  'tracker', 'events', 'install_base', 'crm_contacts',
  'oim_forms', 'chat_history', 'lists', 'tracker_comments'
];

const GENERATED_ID_PATTERN = /^(trk|evt|ib|crm|oimf|chat|cmt)_import_\d+$/;
const PRIMARY_KEY = {
  tracker: 'uid',
  events: 'id',
  install_base: 'install_id',
  crm_contacts: 'contact_id',
  oim_forms: 'uid',
  chat_history: 'chat_id',
  tracker_comments: 'id',
  lists: 'key'
};

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value, max = 20000) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/\r\n/g, '\n').slice(0, max);
}

function optionalText(value, max = 20000) {
  const out = text(value, max);
  return out || null;
}

function positiveInt(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Mirrors index.html migrateTrackerStatus() so older Sheet snapshots keep the
// same workflow meaning when they are imported into Supabase.
function migrateTrackerStatus(raw, po = '') {
  const st = text(raw.Status ?? raw.status, 100).trim();
  if (!st || APPROVED_STATUSES.includes(st)) return st;
  const type = text(raw.Type ?? raw.type, 100);
  const note = text(raw['Follow Up Comment'] ?? raw.legacy_comment_text, 100000).toLowerCase();
  const poValue = text(po || raw['PO #'] || raw['PO / Invoice No.'], 200).trim();
  const isService = type === 'Service';

  if (st === 'Closed') return 'Closed';
  if (st === 'Cancelled') return 'Lost / Cancelled';
  if (st === 'Out of Scope') return 'Out of Scope';
  if (st === 'Review') return isService ? 'Service Request' : 'RFQ Received';
  if (st === 'Proposal') return isService ? 'Service Quote Sent' : (poValue ? 'PO Received - Logistics' : 'Awaiting PO');

  if (st === 'Flag') {
    if (isService) return /report|document|sent/i.test(note) ? 'Service Report Sent' : 'Service Quote Sent';
    if (poValue) return 'PO Received - Logistics';
    if (/quotation|quote|discount/i.test(note)) return 'Priced Quote Prep';
    return 'Awaiting PO';
  }

  if (st === 'Waiting') {
    if (isService) {
      if (/permit|gate pass|access/i.test(note)) return 'Awaiting Site Access';
      if (/visit|arrange/i.test(note)) return 'Service Scheduled';
      if (/amount|purchas|\bpo\b/i.test(note)) return 'Awaiting PO';
      if (/completion|report|document/i.test(note)) return 'Awaiting Completion';
      if (/install|warehouse|work/i.test(note)) return 'Service In Progress';
      return 'Service Request';
    }
    if (/\bwaiting for (the )?po\b|recived the po|received the po/i.test(note)) return 'Awaiting PO';
    if (/technical|approval|approv/i.test(note)) return 'Awaiting Technical Approval';
    if (/discuss|quantit|budgetary/i.test(note)) return 'Technical Quote Prep';
    if (/quotation|quote|mail|followup|follow up/i.test(note)) return 'Awaiting PO';
    return 'Awaiting Technical Approval';
  }

  if (st === 'In Progress') {
    if (isService) {
      if (/site visit|visit/i.test(note)) return 'Service Scheduled';
      if (/completion/i.test(note)) return 'Awaiting Completion';
      return 'Service In Progress';
    }
    if (/recived the po|received the po|after we recived/i.test(note)) return 'Awaiting PO';
    if (poValue) return 'PO Received - Logistics';
    return 'With Vendor';
  }
  return st;
}

function compact(obj) {
  const out = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

function stableId(prefix, ...parts) {
  const hash = crypto.createHash('sha1').update(parts.map(p => String(p ?? '')).join('|')).digest('hex').slice(0, 16);
  return prefix + '_' + hash;
}

// Never allow an index-derived fallback ID into a write. A reordered row would
// otherwise upsert onto a different existing record.
function hasStableKey(table, row) {
  if (!row || typeof row !== 'object') return false;
  const key = PRIMARY_KEY[table];
  if (!key || !text(row[key])) return false;
  if (GENERATED_ID_PATTERN.test(text(row[key]))) return false;
  if (table === 'tracker_comments' && !text(row.tracker_uid)) return false;
  if (table === 'lists' && (row.value === undefined || row.value === null)) return false;
  return true;
}

const MONTH_NUMBER = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

function monthFromToken(token) {
  const raw = text(token, 12);
  if (/^\d{1,2}$/.test(raw)) {
    const n = Number(raw);
    return n >= 1 && n <= 12 ? n : 0;
  }
  return MONTH_NUMBER[raw.slice(0, 4).toLowerCase()] || MONTH_NUMBER[raw.slice(0, 3).toLowerCase()] || 0;
}

// Accepts DD/MM/YYYY (legacy) and DD/MMM/YYYY (current display, e.g. 22/Nov/2026).
function isoFromDdMmYyyy(value) {
  const m = /^\s*(\d{1,2})\/(\d{1,2}|[A-Za-z]{3,9})\/(\d{4})\s*$/.exec(text(value, 32));
  if (!m) return null;
  const day = Number(m[1]);
  const month = monthFromToken(m[2]);
  const year = Number(m[3]);
  if (!month) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function isoFromDateValue(value) {
  const raw = text(value, 40);
  if (!raw) return null;
  // Every Anasia slash date is DD/MM/YYYY: 29/11/2026 is 29 November and
  // 01/11/2026 is 1 November. Parse it before Date(), which would read
  // 01/11/2026 as 11 January under US-style MM/DD/YYYY rules.
  if (/^\d{1,2}\/(?:\d{1,2}|[A-Za-z]{3,9})\/\d{4}$/.test(raw)) {
    const day = isoFromDdMmYyyy(raw);
    return day ? day + 'T00:00:00.000Z' : null;
  }
  const direct = new Date(raw);
  if (!Number.isNaN(direct.getTime())) return direct.toISOString();
  return null;
}

function toDdMmYyyy(value) {
  if (!value) return '';
  const iso = isoFromDateValue(value);
  if (!iso) return text(value, 40);
  const d = new Date(iso);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return dd + '/' + mm + '/' + d.getUTCFullYear();
}

function parseInstallLinks(value) {
  if (Array.isArray(value)) {
    return value.map(link => {
      if (!link || typeof link !== 'object') return null;
      const out = {};
      for (const key of ['Relation', 'Target_ID', 'Target_Tag', 'Target_Serial']) {
        out[key] = text(link[key], 200);
      }
      return Object.values(out).some(Boolean) ? out : null;
    }).filter(Boolean);
  }
  if (typeof value === 'string' && value.trim()) {
    try {
      return parseInstallLinks(JSON.parse(value));
    } catch (_) {
      return [];
    }
  }
  return [];
}

function uniqueStrings(values) {
  const out = [];
  const seen = new Set();
  for (const value of values) {
    const v = text(value, 80).trim();
    if (seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function sanitizeList(key, input) {
  const fallback = DEFAULT_LISTS[key] || [];
  const raw = Array.isArray(input) ? input : fallback;
  const values = uniqueStrings(raw.map(v => (v === '' ? '' : text(v, 80))));

  if (key === 'status') {
    const safe = values.filter(v => APPROVED_STATUSES.includes(v));
    return safe.length ? safe : fallback.slice();
  }
  if (key === 'followUp') {
    const safe = values.filter(v => v === '' || APPROVED_ASSIGNEES.includes(v));
    const assignees = safe.filter(Boolean);
    if (!assignees.length) return fallback.slice();
    return (safe.includes('') ? [''] : []).concat(assignees);
  }
  if (key === 'eventStatuses') {
    const safe = values.filter(v => APPROVED_EVENT_STATUSES.includes(v));
    return safe.length ? safe : fallback.slice();
  }
  return values.length ? values : fallback.slice();
}

function normalizeLists(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const key of Object.keys(DEFAULT_LISTS)) out[key] = sanitizeList(key, src[key]);
  return out;
}

function listsToRows(input) {
  const lists = normalizeLists(input);
  const rows = [];
  for (const [key, values] of Object.entries(lists)) {
    values.forEach((value, idx) => rows.push({ key, value, sort_order: idx }));
  }
  return rows;
}

function rowsToLists(rows) {
  const grouped = {};
  for (const row of asArray(rows)) {
    const key = text(row.key, 80);
    if (!DEFAULT_LISTS[key]) continue;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push({ value: text(row.value, 80), sort_order: Number(row.sort_order) || 0 });
  }
  const out = {};
  for (const key of Object.keys(DEFAULT_LISTS)) {
    const values = (grouped[key] || [])
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(item => item.value);
    out[key] = sanitizeList(key, values);
  }
  return out;
}

function mapTrackerRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const uid = text(r._uid || r.uid, 200) || `trk_import_${idx}`;
  const legacyPo = text(r['PO / Invoice No.'], 200);
  const hasPoField = Object.prototype.hasOwnProperty.call(r, 'PO #');
  const poNo = hasPoField ? text(r['PO #'], 200) : legacyPo;
  const hasInvoiceField = Object.prototype.hasOwnProperty.call(r, 'Invoice #');
  const legacyInvoiceStatus = text(r['Invoice Status'] ?? r.invoice_status, 100);
  const invoiceNo = hasInvoiceField
    ? text(r['Invoice #'], 200)
    : (['Invoiced', 'Paid'].includes(legacyInvoiceStatus) ? legacyPo : '');
  const status = migrateTrackerStatus(r, poNo);
  const attentionRaw = r.Attention === 'Yes' || r.Status === 'Flag' ? 'Yes' : text(r.Attention, 20);

  return compact({
    uid,
    row_num: positiveInt(r.rowNum ?? r.row_num ?? r._rowNum),
    date_acquired: text(r['Date Acquired'] ?? r.date_acquired, 60),
    rfq_pr: text(r['RFQ/PR'], 500),
    opportunity: text(r.Opportunity, 500),
    subject: text(r.Subject, 2000),
    customer: text(r.Customer, 500),
    type: text(r.Type, 100),
    status,
    follow_up: text(r['Follow Up'], 100),
    follow_up_date: text(r['Follow Up Date'], 60),
    legacy_comment_text: text(r['Follow Up Comment'] ?? r.legacy_comment_text, 100000),
    attention: attentionRaw,
    account: text(r.Account, 100),
    po_no: poNo,
    invoice_no: invoiceNo,
    oim_no: text(r['OIM #'], 200),
    oim_date: text(r['OIM Date'], 60)
  });
}

function trackerRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  const out = {
    _uid: text(r.uid, 200),
    rowNum: positiveInt(r.row_num),
    Attention: text(r.attention, 20),
    'Date Acquired': text(r.date_acquired, 60),
    'RFQ/PR': text(r.rfq_pr, 500),
    Opportunity: text(r.opportunity, 500),
    Subject: text(r.subject, 2000),
    Customer: text(r.customer, 500),
    Type: text(r.type, 100),
    Status: text(r.status, 100),
    'Follow Up': text(r.follow_up, 100),
    'Follow Up Date': text(r.follow_up_date, 60),
    'Follow Up Comment': text(r.legacy_comment_text, 100000),
    Account: text(r.account, 100),
    'PO #': text(r.po_no, 200),
    'Invoice #': text(r.invoice_no, 200),
    'OIM #': text(r.oim_no, 200),
    'OIM Date': text(r.oim_date, 60)
  };
  out._rowNum = out.rowNum;
  return out;
}

function mapEventRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const id = text(r._uid || r.id || r.Event_ID, 200) || `evt_import_${idx}`;
  return compact({
    id,
    event_code: text(r.Event_ID || r.event_code, 200),
    tracker_uid: optionalText(r.Tracker_UID || r.tracker_uid || r._trackerUid, 200),
    event_date: text(r.Event_Date || r.event_date, 60),
    event_time: text(r.Event_Time || r.event_time, 60),
    event_type: text(r.Event_Type || r.event_type, 100),
    title: text(r.Title || r.title, 1000),
    linked_ref: text(r.Linked_Ref || r.linked_ref, 500),
    stakeholders: text(r.Stakeholders || r.stakeholders, 2000),
    prep_or_outcome: text(r.Prep_or_Outcome || r.prep_or_outcome, 10000),
    status: text(r.Status || r.status, 100)
  });
}

function eventRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    _uid: text(r.id, 200),
    Event_ID: text(r.event_code || r.id, 200),
    Event_Date: text(r.event_date, 60),
    Event_Time: text(r.event_time, 60),
    Event_Type: text(r.event_type, 100),
    Title: text(r.title, 1000),
    Linked_Ref: text(r.linked_ref, 500),
    Stakeholders: text(r.stakeholders, 2000),
    Prep_or_Outcome: text(r.prep_or_outcome, 10000),
    Status: text(r.status, 100)
  };
}

function mapInstallRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const id = text(r._uid || r.id, 200) || `ib_import_${idx}`;
  return compact({
    install_id: id,
    install_code: text(r.Install_ID || r.install_code, 200),
    customer: text(r.Customer || r.customer, 500),
    factory: text(r.Factory || r.factory, 500),
    site: text(r.Site || r.site, 500),
    area_line: text(r['Area_Line'] || r.area_line, 500),
    component_type: text(r.Component_Type || r.component_type, 100),
    object_tag: text(r.Object_Tag || r.object_tag, 200),
    object_description: text(r.Object_Description || r.object_description, 1000),
    type_code: text(r.Type_Code || r.type_code, 200),
    serial_number: text(r.Serial_Number || r.serial_number, 200),
    installed_date: text(r.Installed_Date || r.installed_date, 60),
    last_serviced: text(r.Last_Serviced || r.last_serviced, 60),
    last_parts_change: text(r.Last_Parts_Change || r.last_parts_change, 60),
    parts_changed: text(r.Parts_Changed || r.parts_changed, 2000),
    last_shutdown: text(r.Last_Shutdown || r.last_shutdown, 60),
    next_shutdown: text(r.Next_Shutdown || r.next_shutdown, 60),
    status: text(r.Status || r.status, 100),
    notes: text(r.Notes || r.notes, 10000),
    links_json: parseInstallLinks(r.Links ?? r.links_json)
  });
}

function installRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  const links = Array.isArray(r.links_json) ? r.links_json : [];
  return {
    _uid: text(r.install_id, 200),
    Install_ID: text(r.install_code || r.install_id, 200),
    Customer: text(r.customer, 500),
    Factory: text(r.factory, 500),
    Site: text(r.site, 500),
    Area_Line: text(r.area_line, 500),
    Component_Type: text(r.component_type, 100),
    Object_Tag: text(r.object_tag, 200),
    Object_Description: text(r.object_description, 1000),
    Type_Code: text(r.type_code, 200),
    Serial_Number: text(r.serial_number, 200),
    Installed_Date: text(r.installed_date, 60),
    Last_Serviced: text(r.last_serviced, 60),
    Last_Parts_Change: text(r.last_parts_change, 60),
    Parts_Changed: text(r.parts_changed, 2000),
    Last_Shutdown: text(r.last_shutdown, 60),
    Next_Shutdown: text(r.next_shutdown, 60),
    Status: text(r.status, 100),
    Notes: text(r.notes, 10000),
    Links: links.length ? JSON.stringify(links) : ''
  };
}

function mapContactRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const id = text(r.Contact_ID || r.id, 200) || `crm_import_${idx}`;
  return compact({
    contact_id: id,
    factory: text(r.Factory || r.factory, 500),
    company: text(r.Company || r.company, 500),
    contact_name: text(r.Contact_Name || r.contactName, 300),
    address: text(r.Address || r.address, 2000),
    tel: text(r.Tel || r.tel, 100),
    fax: text(r.Fax || r.fax, 100),
    source_oim: text(r.Source_OIM || r.sourceOim, 200),
    source_ref: text(r.Source_Ref || r.sourceRef, 500),
    source_uid: text(r.Source_UID || r.sourceUid, 200),
    source_updated_at: isoFromDateValue(r.Updated_At || r.source_updated_at || r.updated_at),
    last_used_at: isoFromDateValue(r.Last_Used_At || r.last_used_at),
    created_at: isoFromDateValue(r.Created_At || r.created_at)
  });
}

function contactRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  const id = text(r.contact_id, 200);
  return {
    id,
    Contact_ID: id,
    Factory: text(r.factory, 500),
    Company: text(r.company, 500),
    Contact_Name: text(r.contact_name, 300),
    Address: text(r.address, 2000),
    Tel: text(r.tel, 100),
    Fax: text(r.fax, 100),
    Source_OIM: text(r.source_oim, 200),
    Source_Ref: text(r.source_ref, 500),
    Source_UID: text(r.source_uid, 200),
    Updated_At: toDdMmYyyy(r.source_updated_at || r.updated_at),
    Last_Used_At: toDdMmYyyy(r.last_used_at),
    Created_At: toDdMmYyyy(r.created_at)
  };
}

function mapOimFormRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const uid = text(r.Form_ID || r.Source_UID || r.uid, 200) || `oimf_import_${idx}`;
  const formData = {};
  for (const key of OIM_FIELD_KEYS) formData[key] = text(r[key], 20000);
  return compact({
    uid,
    tracker_uid: optionalText(r.Source_UID || r.tracker_uid, 200),
    oim_number: text(r.OIM_Number || r.oimNumber || formData.oimNumber, 200),
    form_data_json: formData,
    source_updated_at: isoFromDateValue(r.Updated_At || r.source_updated_at || r.updated_at)
  });
}

function oimFormRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  const formData = r.form_data_json && typeof r.form_data_json === 'object' ? r.form_data_json : {};
  const out = { Form_ID: text(r.uid, 200), Source_UID: text(r.tracker_uid, 200), OIM_Number: text(r.oim_number, 200), Updated_At: toDdMmYyyy(r.source_updated_at || r.updated_at) };
  for (const key of OIM_FIELD_KEYS) out[key] = text(formData[key], 20000);
  return out;
}

function mapChatRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const id = text(r.Chat_ID || r.chat_id || r.id, 200) || `chat_import_${idx}`;
  return compact({
    chat_id: id,
    timestamp: text(r.Timestamp || r.timestamp, 200),
    role: text(r.Role || r.role || 'user', 50),
    text: text(r.Text ?? r.text, 100000),
    created_at: isoFromDateValue(r.Timestamp || r.timestamp)
  });
}

function chatRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  const role = text(r.role, 50);
  const value = text(r.text, 100000);
  return {
    Chat_ID: text(r.chat_id, 200),
    Timestamp: text(r.timestamp, 200),
    Role: role,
    Text: value,
    role,
    text: value
  };
}

function parseLegacyComments(value, trackerUid, author = '') {
  const source = text(value, 100000);
  if (!source.trim()) return [];
  const lines = source.split('\n');
  const entries = [];
  let prefix = '';
  let current = null;

  function pushCurrent() {
    if (current) {
      entries.push({ text: current.text.replace(/\s+$/, ''), day: current.day, author: current.author });
      current = null;
    }
  }

  for (const line of lines) {
    const m = /^\s*\[(\d{1,2}\/(?:\d{1,2}|[A-Za-z]{3,9})\/\d{4})\]\s*(.*)$/.exec(line);
    if (m) {
      pushCurrent();
      current = { day: m[1], text: m[2], author: '' };
    } else if (current) {
      current.text += '\n' + line;
    } else {
      prefix += line + '\n';
    }
  }
  pushCurrent();

  if (prefix.trim()) entries.unshift({ text: prefix.replace(/\s+$/, ''), day: '', author: '' });

  const usedIds = new Map();
  return entries.map(entry => {
    const day = isoFromDdMmYyyy(entry.day);
    const excerpt = entry.text.slice(0, 300);
    const baseId = stableId('cmt', trackerUid, day || 'legacy', excerpt);
    const occurrence = (usedIds.get(baseId) || 0) + 1;
    usedIds.set(baseId, occurrence);
    return compact({
      id: occurrence === 1 ? baseId : stableId('cmt', baseId, occurrence),
      tracker_uid: trackerUid,
      author: optionalText(entry.author || author, 100),
      comment_text: entry.text,
      created_at: day ? day + 'T00:00:00.000Z' : null,
      legacy_imported: true
    });
  });
}

function mapCommentRow(raw, idx = 0) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return compact({
    id: text(r.id, 200) || `cmt_import_${idx}`,
    tracker_uid: text(r.tracker_uid || r.trackerUid, 200) || null,
    author: optionalText(r.author, 100),
    comment_text: text(r.comment_text || r.commentText || r.text, 100000),
    created_at: isoFromDateValue(r.created_at || r.createdAt),
    legacy_imported: r.legacy_imported === true || r.legacyImported === true
  });
}

function commentRowToApp(row) {
  const r = row && typeof row === 'object' ? row : {};
  return {
    id: text(r.id, 200),
    trackerUid: text(r.tracker_uid, 200),
    author: text(r.author, 100),
    commentText: text(r.comment_text, 100000),
    createdAt: text(r.created_at, 40),
    legacyImported: r.legacy_imported === true
  };
}

function toDbPayload(snapshot, options = {}) {
  const src = snapshot && typeof snapshot === 'object' ? (snapshot.state || snapshot.data || snapshot) : {};
  const trackerRows = asArray(src.tracker).map(mapTrackerRow);
  const events = asArray(src.events).map(mapEventRow);
  const installBase = asArray(src.installBase || src.install_base).map(mapInstallRow);
  const contacts = asArray(src.contacts || src.crmContacts).map(mapContactRow);
  const oimForms = asArray(src.oimForms || src.oim_forms).map(mapOimFormRow);
  const chatHistory = asArray(src.chatHistory || src.chat_history).map(mapChatRow);

  // An empty array from GET /api/data is not an explicit "no comments" choice.
  // Only a non-empty array opts out of parsing legacy Follow Up Comment text.
  const explicitComments = src.tracker_comments || src.trackerComments || src.comments;
  let trackerComments;
  if (Array.isArray(explicitComments) && explicitComments.length > 0) {
    trackerComments = explicitComments.map(mapCommentRow);
  } else if (options.parseLegacyComments === false) {
    trackerComments = [];
  } else {
    const existingUids = new Set(asArray(options.existingCommentUids));
    trackerComments = [];
    for (const row of trackerRows) {
      if (!row.legacy_comment_text || existingUids.has(row.uid)) continue;
      trackerComments.push(...parseLegacyComments(row.legacy_comment_text, row.uid));
    }
  }

  const out = {
    tracker: trackerRows,
    events,
    install_base: installBase,
    crm_contacts: contacts,
    oim_forms: oimForms,
    chat_history: chatHistory,
    lists: listsToRows(src.lists),
    tracker_comments: trackerComments
  };

  if (options.requireStableKeys !== false) {
    const skippedKeys = {};
    for (const table of DB_TABLES) {
      const before = out[table].length;
      const seen = new Set();
      out[table] = out[table].filter(row => {
        if (!hasStableKey(table, row)) return false;
        // lists has a composite primary key; key alone is not unique.
        const key = table === 'lists'
          ? row.key + '\u0000' + row.value
          : String(row[PRIMARY_KEY[table]]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (out[table].length !== before) skippedKeys[table] = before - out[table].length;
    }
    out.skippedKeys = skippedKeys;
  }
  return out;
}

function fromDbPayload(tables) {
  const src = tables && typeof tables === 'object' ? tables : {};
  return {
    tracker: asArray(src.tracker).map(trackerRowToApp),
    events: asArray(src.events).map(eventRowToApp),
    installBase: asArray(src.install_base).map(installRowToApp),
    contacts: asArray(src.crm_contacts).map(contactRowToApp),
    oimForms: asArray(src.oim_forms).map(oimFormRowToApp),
    chatHistory: asArray(src.chat_history).map(chatRowToApp),
    lists: rowsToLists(src.lists),
    trackerComments: asArray(src.tracker_comments).map(commentRowToApp)
  };
}

module.exports = {
  TRACKER_HEADERS,
  EVENT_HEADERS,
  CRM_HEADERS,
  INSTALL_HEADERS,
  OIM_FIELD_KEYS,
  DEFAULT_LISTS,
  APPROVED_STATUSES,
  APPROVED_ASSIGNEES,
  APPROVED_EVENT_STATUSES,
  DB_TABLES,
  PRIMARY_KEY,
  asArray,
  text,
  compact,
  hasStableKey,
  positiveInt,
  stableId,
  migrateTrackerStatus,
  isoFromDdMmYyyy,
  isoFromDateValue,
  toDdMmYyyy,
  parseInstallLinks,
  sanitizeList,
  normalizeLists,
  listsToRows,
  rowsToLists,
  parseLegacyComments,
  toDbPayload,
  fromDbPayload
};

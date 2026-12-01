// Vercel Node function: GET/PUT /api/data
// Supabase is the source of truth; Google Sheets remains export/reporting only.
// Credentials stay in Vercel environment variables and are never sent to the browser.
//
// Required:  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATA_API_TOKEN
// Header:    x-data-api-token: <DATA_API_TOKEN> on every GET/PUT (probe excluded)
//
// GET  /api/data            -> current app-shaped state plus snapshot version
// GET  /api/data?probe=1    -> configuration probe, no table reads, no token
// PUT  /api/data            -> atomic upsert through one Supabase RPC, no deletes
//
// PUT requires { version } (or If-Match) to match the GET version. The API sends
// both the expected and new versions to the RPC; a stale write returns 409.

const crypto = require('crypto');
const {
  DB_TABLES,
  toDbPayload,
  fromDbPayload,
  asArray,
  text
} = require('../supabase/mapping.js');

const MAX_BODY_BYTES = 8 * 1024 * 1024;

function fail(res, status, message) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ ok: false, error: message });
}

function publicError(err) {
  const message = err && err.message ? String(err.message) : String(err || 'unknown error');
  if (message.includes('VERSION_MISMATCH')) return 'Snapshot version changed. Reload before saving again.';
  if (message.includes('Could not reach Supabase')) return message;
  return 'Supabase request failed. Check the Vercel function logs.';
}

// Browser sessions receive an HttpOnly cookie from /api/session so the token is
// never present in index.html, localStorage, or JavaScript. Direct clients such
// as the migration helper may still send the x-data-api-token header.
function cookiesFromRequest(req) {
  const raw = req && req.headers ? req.headers.cookie : '';
  const out = {};
  for (const part of String(raw || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch (_) {
      out[key] = value;
    }
  }
  return out;
}

function dataTokenFromRequest(req) {
  const header = text(req && req.headers ? req.headers['x-data-api-token'] : '', 500).trim();
  if (header) return header;
  return text(cookiesFromRequest(req).anasia_data_token, 500).trim();
}

function normalizeRpcResult(result) {
  if (Array.isArray(result)) return result[0] || {};
  return result && typeof result === 'object' ? result : {};
}

// Best-effort per-instance limit. Vercel functions are ephemeral.
const RATE_WINDOW_MS = 60 * 1000;
const hitsByIp = new Map();

function rateLimited(req, res, limit) {
  const raw = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown';
  const ip = String(raw).split(',')[0].trim() || 'unknown';
  const now = Date.now();
  let hits = hitsByIp.get(ip) || [];
  hits = hits.filter(t => now - t < RATE_WINDOW_MS);
  if (hits.length >= limit) {
    hitsByIp.set(ip, hits);
    res.setHeader('Retry-After', '60');
    fail(res, 429, 'Too many requests. Please try again in a minute.');
    return true;
  }
  hits.push(now);
  hitsByIp.set(ip, hits);
  if (hitsByIp.size > 2000) {
    for (const [k, v] of hitsByIp) {
      if (!v.length || now - v[v.length - 1] > RATE_WINDOW_MS) hitsByIp.delete(k);
    }
  }
  return false;
}

function sameOrigin(req, res) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  let originHost = '';
  try {
    originHost = new URL(origin).host;
  } catch (_) {
    fail(res, 403, 'Invalid Origin header.');
    return false;
  }
  if (originHost !== host) {
    fail(res, 403, 'Cross-origin requests are not allowed.');
    return false;
  }
  return true;
}

function supabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, key, configured: Boolean(url && key) };
}

async function rest(table, options = {}) {
  const { url, key } = supabaseConfig();
  const query = options.query ? '?' + options.query : '';
  const headers = {
    apikey: key,
    Authorization: 'Bearer ' + key,
    Accept: 'application/json',
    ...(options.headers || {})
  };
  let body;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(url + '/rest/v1/' + table + query, {
      method: options.method || 'GET',
      headers,
      body
    });
  } catch (err) {
    throw new Error('Could not reach Supabase: ' + (err && err.message ? err.message : 'network error'));
  }

  const raw = await response.text();
  if (!response.ok) {
    let detail = raw.slice(0, 300);
    try {
      const parsed = JSON.parse(raw);
      detail = parsed.message || parsed.error || parsed.hint || detail;
    } catch (_) {}
    throw new Error(table + ': ' + detail);
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (_) {
    throw new Error(table + ': invalid JSON response');
  }
}

// One RPC returns the version and all tables from the same database snapshot.
async function getSnapshot() {
  const result = normalizeRpcResult(await rest('rpc/anasia_get_snapshot', {
    method: 'POST',
    body: {}
  }));
  if (!result.tables || typeof result.tables !== 'object' || Array.isArray(result.tables)) {
    throw new Error('Invalid snapshot response from Supabase');
  }
  return {
    tables: result.tables,
    state: fromDbPayload(result.tables),
    version: text(result.version, 200) || ''
  };
}

// Accept either the flat state sent by migrate.mjs or a { state: ... } wrapper.
function appStateFromBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  if (body.state && typeof body.state === 'object' && !Array.isArray(body.state)) return body.state;
  if (body.data && typeof body.data === 'object' && !Array.isArray(body.data)) return body.data;
  return body;
}

// Reject an accidental DB-shaped payload, including one nested under state/data.
// It would otherwise be re-mapped as app state and silently write blank rows.
function looksLikeDbPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const state = appStateFromBody(body);
  const candidates = state === body ? [body] : [body, state];

  const dbOnlyTables = [
    'tables', 'install_base', 'crm_contacts', 'oim_forms',
    'chat_history', 'tracker_comments'
  ];
  const dbOnlyRowKeys = [
    'date_acquired', 'rfq_pr', 'legacy_comment_text', 'po_no',
    'install_id', 'contact_id', 'tracker_uid', 'form_data_json', 'links_json'
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    if (dbOnlyTables.some(key => Object.prototype.hasOwnProperty.call(candidate, key))) return true;

    const row = asArray(candidate.tracker)[0];
    if (!row || typeof row !== 'object') continue;
    const hasUid = Object.prototype.hasOwnProperty.call(row, 'uid');
    const hasAppUid = Object.prototype.hasOwnProperty.call(row, '_uid');
    if (hasUid && !hasAppUid && dbOnlyRowKeys.some(key => Object.prototype.hasOwnProperty.call(row, key))) {
      return true;
    }
  }
  return false;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!sameOrigin(req, res)) return;

  const cfg = supabaseConfig();
  if (req.method === 'GET' && String((req.query || {}).probe || '') === '1') {
    return res.status(200).json({ ok: true, configured: cfg.configured });
  }

  if (rateLimited(req, res, req.method === 'PUT' ? 10 : 60)) return;

  const expectedToken = (process.env.DATA_API_TOKEN || '').trim();
  if (!expectedToken) {
    return fail(res, 501, 'DATA_API_TOKEN is required. Add it in Vercel before using /api/data.');
  }
  if (dataTokenFromRequest(req) !== expectedToken) {
    return fail(res, 401, 'Invalid data API token.');
  }

  if (!cfg.configured) {
    return fail(res, 501, 'Supabase is not configured. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.');
  }

  if (req.method === 'GET') {
    try {
      const { state, tables, version } = await getSnapshot();
      const counts = {};
      for (const table of DB_TABLES) counts[table] = asArray(tables[table]).length;
      return res.status(200).json({
        ok: true,
        configured: true,
        version,
        state,
        counts,
        generatedAt: new Date().toISOString()
      });
    } catch (err) {
      return fail(res, 502, publicError(err));
    }
  }

  if (req.method !== 'PUT') {
    res.setHeader('Allow', 'GET, PUT');
    return fail(res, 405, 'Method not allowed. Use GET or PUT.');
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (_) {
      return fail(res, 400, 'Request body must be valid JSON.');
    }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return fail(res, 400, 'Request body must be a JSON object.');
  }
  if (looksLikeDbPayload(body)) {
    return fail(res, 400, 'DB-shaped payloads are not accepted. Send app-shaped state from GET /api/data.');
  }
  if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
    return fail(res, 413, 'Request body is too large.');
  }

  try {
    const snapshot = await getSnapshot();
    const currentVersion = snapshot.version;
    const suppliedVersion = text(body.version ?? req.headers['if-match'], 200).trim();
    if (suppliedVersion !== currentVersion) {
      return fail(res, 409, 'Snapshot version changed. Reload before saving again.');
    }

    const state = appStateFromBody(body);
    const hasExplicitComments = ['tracker_comments', 'trackerComments', 'comments']
      .some(key => Array.isArray(state[key]) && state[key].length > 0);
    let existingCommentUids = [];
    if (!hasExplicitComments) {
      existingCommentUids = asArray(snapshot.tables.tracker_comments)
        .map(row => text(row.tracker_uid, 200))
        .filter(Boolean);
    }

    const payload = toDbPayload(state, {
      parseLegacyComments: body.parseLegacyComments !== false && state.parseLegacyComments !== false,
      existingCommentUids
    });
    const skippedKeys = payload.skippedKeys || {};
    delete payload.skippedKeys;

    const nextVersion = crypto.randomUUID();
    const rpcResult = normalizeRpcResult(await rest('rpc/anasia_apply_snapshot', {
      method: 'POST',
      body: {
        p_payload: payload,
        p_expected_version: currentVersion,
        p_new_version: nextVersion
      }
    }));
    const authoritativeVersion = text(rpcResult.version, 200) || nextVersion;

    const written = {};
    for (const table of DB_TABLES) written[table] = asArray(payload[table]).length;
    return res.status(200).json({
      ok: true,
      version: authoritativeVersion,
      written,
      skippedKeys,
      parsedComments: asArray(payload.tracker_comments).length,
      rpc: { ok: true },
      savedAt: new Date().toISOString()
    });
  } catch (err) {
    return fail(res, err && err.message && err.message.includes('VERSION_MISMATCH') ? 409 : 502, publicError(err));
  }
};

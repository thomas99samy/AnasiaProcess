// Vercel Node function: GET/POST /api/sheets
// Proxies the Google Apps Script web app so the deployment URL and secret token
// stay in the server environment instead of the public HTML.
//
// Required:  SHEETS_ENDPOINT  (the /exec URL)
// Optional:  SHEETS_TOKEN     (sent as ?token= on GET and "token" on POST)

const MAX_BODY_BYTES = 4 * 1024 * 1024;

function fail(res, status, message) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json({ ok: false, error: message });
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // server-to-server or same-origin navigation
  try {
    return new URL(origin).host === req.headers.host;
  } catch (_) {
    return false;
  }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (!originAllowed(req)) {
    return fail(res, 403, "Cross-origin requests are not allowed.");
  }

  const endpoint = (process.env.SHEETS_ENDPOINT || "").trim();
  if (!endpoint) {
    return fail(res, 501, "Sheets endpoint is not configured. Add SHEETS_ENDPOINT in the Vercel project settings.");
  }
  const token = (process.env.SHEETS_TOKEN || "").trim();

  try {
    if (req.method === "GET") {
      const url =
        endpoint +
        (token ? (endpoint.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token) : "");
      const upstream = await fetch(url, { method: "GET", redirect: "follow" });
      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.send(text);
    }

    if (req.method === "POST") {
      let body = req.body;
      if (typeof body === "string") {
        try {
          body = JSON.parse(body);
        } catch (_) {
          return fail(res, 400, "Request body must be valid JSON.");
        }
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return fail(res, 400, "Request body must be a JSON object.");
      }
      if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) {
        return fail(res, 413, "Request body is too large.");
      }

      const payload = { ...body };
      delete payload.token;
      if (token) payload.token = token;

      const upstream = await fetch(endpoint, {
        method: "POST",
        redirect: "follow",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload)
      });
      const text = await upstream.text();
      res.status(upstream.status);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.send(text);
    }

    res.setHeader("Allow", "GET, POST");
    return fail(res, 405, "Method not allowed. Use GET or POST.");
  } catch (err) {
    return fail(res, 502, "Could not reach the Sheets endpoint: " + (err && err.message ? err.message : "network error"));
  }
};

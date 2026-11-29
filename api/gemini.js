// Vercel Node function: POST /api/gemini
// Proxies Gemini generateContent so the API key never reaches the browser.
// Set GEMINI_API_KEY in Vercel -> Project -> Settings -> Environment Variables.

const MODEL_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
const DEFAULT_MODEL = "gemini-3-flash-preview";
const MAX_BODY_BYTES = 256 * 1024;

function fail(res, status, message) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(status).json({ error: { message } });
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    // Configuration probe: never returns the key itself.
    return res.status(200).json({
      ok: true,
      configured: Boolean((process.env.GEMINI_API_KEY || "").trim()),
      model: DEFAULT_MODEL
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return fail(res, 405, "Method not allowed. Use POST.");
  }

  // Same-origin guard: blocks the endpoint from being used as a free proxy by
  // other sites. Not a substitute for rate limiting (see README).
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin) {
    let originHost = "";
    try {
      originHost = new URL(origin).host;
    } catch (_) {
      return fail(res, 403, "Invalid Origin header.");
    }
    if (originHost !== host) {
      return fail(res, 403, "Cross-origin requests are not allowed.");
    }
  }

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return fail(
      res,
      501,
      "Server Gemini key is not configured. Add GEMINI_API_KEY in Vercel project settings, or enter a personal key in Sync & AI Settings."
    );
  }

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

  const model = typeof body.model === "string" && MODEL_PATTERN.test(body.model) ? body.model : DEFAULT_MODEL;

  // Accept either { model, payload } or a raw Gemini request body.
  const payload = body.payload && typeof body.payload === "object" ? body.payload : { ...body };
  delete payload.model;

  const upstream =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) +
    ":generateContent?key=" +
    encodeURIComponent(apiKey);

  let upstreamRes;
  try {
    upstreamRes = await fetch(upstream, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
  } catch (err) {
    return fail(res, 502, "Could not reach Gemini: " + (err && err.message ? err.message : "network error"));
  }

  const text = await upstreamRes.text();
  res.status(upstreamRes.status);
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.send(text);
};

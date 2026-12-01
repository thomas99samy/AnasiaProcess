// Vercel function: issue an HttpOnly session cookie for /api/data.
// The DATA_API_TOKEN stays in Vercel; index.html never sees or stores it.
// Vercel Authentication still gates this endpoint before it runs.

const COOKIE_NAME = 'anasia_data_token';
const MAX_AGE_SECONDS = 24 * 60 * 60;

function fail(res, status, message) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json({ ok: false, error: message });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return fail(res, 405, 'Method not allowed. Use GET.');
  }

  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers.host;
    let originHost = '';
    try {
      originHost = new URL(origin).host;
    } catch (_) {
      return fail(res, 403, 'Invalid Origin header.');
    }
    if (originHost !== host) return fail(res, 403, 'Cross-origin requests are not allowed.');
  }

  const token = (process.env.DATA_API_TOKEN || '').trim();
  if (!token) {
    return fail(res, 501, 'DATA_API_TOKEN is required. Add it in Vercel before using /api/data.');
  }

  res.setHeader('Set-Cookie', [
    COOKIE_NAME + '=' + encodeURIComponent(token),
    'Max-Age=' + MAX_AGE_SECONDS,
    'Path=/',
    'HttpOnly',
    'Secure',
    'SameSite=Strict'
  ].join('; '));

  return res.status(200).json({ ok: true });
};

import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function pkceChallenge(value) {
  return createHash('sha256').update(value).digest('base64url');
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function secretDigest(value) {
  if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is required to hash authentication codes.');
  return createHmac('sha256', process.env.SESSION_SECRET).update(value).digest('hex');
}

export function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function assertSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return res.status(403).json({ error: 'Origin header required.' });
  let received;
  try { received = new URL(origin).origin; } catch { return res.status(403).json({ error: 'Invalid origin.' }); }
  if (received !== process.env.APP_URL) return res.status(403).json({ error: 'Cross-origin request blocked.' });
  next();
}

export function requireCsrf(req, res, next) {
  const supplied = req.get('x-csrf-token');
  if (!supplied || !req.session.csrfToken || !safeEqual(supplied, req.session.csrfToken)) {
    return res.status(403).json({ error: 'Invalid security token. Refresh and try again.' });
  }
  next();
}

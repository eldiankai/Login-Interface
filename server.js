import 'dotenv/config';
import 'express-async-errors';
import express from 'express';
import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { createAuthRouter } from './src/auth.js';
import { assertSameOrigin, requireCsrf } from './src/security.js';

const { Pool } = pg;
const required = ['APP_URL', 'DATABASE_URL', 'SESSION_SECRET'];
for (const key of required) if (!process.env[key]) throw new Error(`Missing required environment variable: ${key}`);
if (process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
const appUrl = new URL(process.env.APP_URL);
if (!['http:', 'https:'].includes(appUrl.protocol) || appUrl.origin !== process.env.APP_URL) throw new Error('APP_URL must be an origin only, without a path or trailing slash.');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});
pool.on('error', error => console.error('Unexpected database pool error:', error.message));

await pool.query(await readFile(new URL('./db/schema.sql', import.meta.url), 'utf8'));
const PgStore = connectPgSimple(session);
const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https://cdn.discordapp.com', 'https://lh3.googleusercontent.com', 'https://avatars.githubusercontent.com', 'https://media.licdn.com'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }
}));
app.use(express.json({ limit: '12kb', type: 'application/json' }));
app.use(session({
  name: 'login.sid',
  store: new PgStore({ pool, tableName: 'user_sessions', createTableIfMissing: true, pruneSessionInterval: 15 * 60 }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later.' }
});
const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many email requests. Please wait before trying again.' }
});


app.use(async (req, res, next) => {
  if (!req.session?.userId) return next();
  if (!req.path.startsWith('/api/') && req.path !== '/account' && req.path !== '/admin') return next();
  try {
    const result = await pool.query('SELECT suspended_at FROM users WHERE id = $1', [req.session.userId]);
    if (!result.rowCount || result.rows[0].suspended_at) {
      return req.session.destroy(() => {
        res.clearCookie('login.sid', { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
        if (req.path.startsWith('/api/')) return res.status(403).json({ error: 'This account is suspended or unavailable.' });
        return res.redirect('/');
      });
    }
    next();
  } catch (error) { next(error); }
});

app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/auth', authLimiter);
app.use('/api/email', authLimiter, assertSameOrigin, requireCsrf, emailLimiter);
app.use('/api/logout', assertSameOrigin, requireCsrf);
app.delete('/api/accounts/:provider', assertSameOrigin, requireCsrf);
app.patch('/api/admin/users/:id/role', assertSameOrigin, requireCsrf);
app.delete('/api/admin/users/:id/sessions', assertSameOrigin, requireCsrf);
app.patch('/api/admin/users/:id/status', assertSameOrigin, requireCsrf);
app.post('/api/sessions/revoke-others', assertSameOrigin, requireCsrf);
app.use('/api', createAuthRouter(pool));
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use(express.static('public', { index: 'index.html', dotfiles: 'deny', etag: true, maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 }));
app.get('/account', (_req, res) => res.sendFile(new URL('./public/account.html', import.meta.url).pathname));
app.get('/admin', (_req, res) => res.sendFile(new URL('./public/admin.html', import.meta.url).pathname));
app.get('*', (_req, res) => res.sendFile(new URL('./public/index.html', import.meta.url).pathname));
app.use((error, _req, res, _next) => {
  console.error('Request failed:', error.message);
  if (res.headersSent) return;
  res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Something went wrong. Please try again.' : error.message });
});

const port = Number(process.env.PORT || 3000);
const server = app.listen(port, () => console.log(`Login Interface listening on port ${port}`));
async function shutdown() {
  server.close(async () => { await pool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { getProvider } from './providers.js';
import { randomToken, secretDigest, safeEqual, pkceChallenge } from './security.js';
import { sendLoginCode, isEmailEnabled } from './email.js';

export function createAuthRouter(pool) {
  const router = Router();
  const ttlMinutes = Math.max(3, Math.min(20, Number(process.env.OTP_TTL_MINUTES || 10)));

  router.get('/csrf', (req, res) => {
    req.session.csrfToken ||= randomToken(24);
    res.json({ csrfToken: req.session.csrfToken });
  });

  router.get('/me', async (req, res) => {
    if (!req.session.userId) return res.json({ user: null });
    const result = await pool.query(
      'SELECT id, email, email_verified_at, display_name, avatar_url, created_at, role, suspended_at FROM users WHERE id = $1',
      [req.session.userId]
    );
    if (!result.rowCount) {
      req.session.destroy(() => {});
      return res.json({ user: null });
    }
    const user = result.rows[0];
    if (user.suspended_at) { req.session.destroy(() => {}); return res.status(403).json({ error: 'This account is suspended.' }); }
    if (user.email && adminEmails().includes(user.email.toLowerCase()) && user.role !== 'admin') {
      await pool.query("UPDATE users SET role = 'admin', updated_at = NOW() WHERE id = $1", [user.id]);
      user.role = 'admin';
    }
    res.json({ user });
  });

  router.get('/providers', (_req, res) => {
    const { enabledProviders } = awaitlessProviderList();
    res.json({ providers: enabledProviders, emailEnabled: isEmailEnabled() });
  });

  router.get('/auth/:provider', async (req, res) => {
    const provider = getProvider(req.params.provider);
    if (!provider) return res.status(404).send('This sign-in provider is not enabled.');
    const state = randomToken(32);
    const verifier = randomToken(48);
    const challenge = pkceChallenge(verifier);
    req.session.oauth = { provider: provider.name, state, verifier, createdAt: Date.now(), linkUserId: req.session.userId || null };
    const url = new URL(provider.authorize);
    url.searchParams.set('client_id', provider.clientId);
    url.searchParams.set('redirect_uri', callbackUrl(provider.name));
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', provider.scope);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    if (provider.name === 'google') url.searchParams.set('prompt', 'select_account');
    if (provider.name === 'github') url.searchParams.set('allow_signup', 'true');
    res.redirect(url.toString());
  });

  router.get('/auth/:provider/callback', async (req, res, next) => {
    try {
      const pending = req.session.oauth;
      const provider = getProvider(req.params.provider);
      delete req.session.oauth;
      if (!provider || !pending || pending.provider !== provider.name ||
          typeof req.query.state !== 'string' || req.query.state !== pending.state ||
          Date.now() - pending.createdAt > 10 * 60 * 1000 || typeof req.query.code !== 'string') {
        return res.status(400).send('Sign-in could not be verified. Please start again.');
      }
      const tokenResponse = await fetch(provider.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          client_id: provider.clientId,
          client_secret: provider.clientSecret,
          code: req.query.code,
          redirect_uri: callbackUrl(provider.name),
          grant_type: 'authorization_code',
          code_verifier: pending.verifier
        }),
        signal: AbortSignal.timeout(12000)
      });
      const token = await tokenResponse.json();
      if (!tokenResponse.ok || !token.access_token) throw new Error('The provider rejected the authorization code.');
      const profileResponse = await fetch(provider.profile, {
        headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/json', 'user-agent': 'Login-Interface' },
        signal: AbortSignal.timeout(12000)
      });
      if (!profileResponse.ok) throw new Error('Could not retrieve your provider profile.');
      let profile = provider.map(await profileResponse.json());
      if (provider.name === 'github') {
        const emailsResponse = await fetch('https://api.github.com/user/emails', {
          headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'Login-Interface' },
          signal: AbortSignal.timeout(12000)
        });
        if (emailsResponse.ok) {
          const emails = await emailsResponse.json();
          const primary = emails.find(item => item.primary && item.verified);
          if (primary) profile = { ...profile, email: primary.email, emailVerified: true };
        }
      }
      if (!profile.id) throw new Error('The provider returned an invalid account profile.');
      let userId;
      if (pending.linkUserId) {
        const result = await pool.query(
          'INSERT INTO accounts(user_id, provider, provider_account_id) VALUES($1, $2, $3) ON CONFLICT(provider, provider_account_id) DO NOTHING RETURNING user_id',
          [pending.linkUserId, provider.name, String(profile.id)]
        );
        if (!result.rowCount) return res.status(409).send('This provider account is already connected to another account.');
        userId = pending.linkUserId;
        await pool.query(
          'UPDATE users SET display_name = COALESCE(display_name, $2), avatar_url = COALESCE(avatar_url, $3), updated_at = NOW() WHERE id = $1',
          [userId, profile.name || null, profile.avatar || null]
        );
      } else {
        userId = await upsertOAuthUser(pool, provider.name, profile);
        const active = await pool.query('SELECT suspended_at FROM users WHERE id = $1', [userId]);
        if (!active.rowCount || active.rows[0].suspended_at) {
          await recordAudit(pool, req, 'login_blocked_suspended', { targetUserId: userId });
          return res.status(403).send('This account is suspended.');
        }
        await regenerateSession(req);
        req.session.userId = userId;
        await recordAudit(pool, req, 'login_success', { targetUserId: userId, details: { provider: provider.name, session_digest: secretDigest(req.sessionID) } });
      }
      res.redirect('/account');
    } catch (error) { next(error); }
  });

  router.post('/email/request', async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isEmailEnabled()) return res.status(503).json({ error: 'Email sign-in is not configured.' });
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
      const code = String(randomInt(100000, 1000000));
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const recent = await client.query('SELECT COUNT(*)::int AS count FROM email_codes WHERE email = $1 AND created_at > NOW() - INTERVAL \'15 minutes\'', [email]);
        if (recent.rows[0].count >= 3) { await client.query('ROLLBACK'); return res.status(429).json({ error: 'Too many codes requested. Try again in 15 minutes.' }); }
        await client.query('DELETE FROM email_codes WHERE email = $1 OR expires_at < NOW()', [email]);
        await client.query(
          'INSERT INTO email_codes(email, code_hash, expires_at) VALUES($1, $2, NOW() + ($3 * INTERVAL \'1 minute\'))',
          [email, secretDigest(code), ttlMinutes]
        );
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
      await sendLoginCode(email, code);
      res.json({ ok: true, message: 'If email delivery is configured, a sign-in code is on its way.' });
    } catch (error) { next(error); }
  });

  router.post('/email/verify', async (req, res, next) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const code = String(req.body?.code || '').trim();
      if (!isValidEmail(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: 'Enter your email and six-digit code.' });
      const client = await pool.connect();
      let userId;
      try {
        await client.query('BEGIN');
        const found = await client.query(
          'SELECT id, code_hash, attempts FROM email_codes WHERE email = $1 AND expires_at > NOW() ORDER BY created_at DESC LIMIT 1 FOR UPDATE',
          [email]
        );
        if (!found.rowCount || found.rows[0].attempts >= 5 || !safeEqual(found.rows[0].code_hash, secretDigest(code))) {
          if (found.rowCount) await client.query('UPDATE email_codes SET attempts = attempts + 1 WHERE id = $1', [found.rows[0].id]);
          await client.query('INSERT INTO auth_audit_events(event_type, email_digest, user_agent) VALUES($1, $2, $3)', ['login_failed_email_code', secretDigest(email), String(req.get('user-agent') || '').slice(0, 300)]);
          await client.query('COMMIT');
          return res.status(400).json({ error: 'That code is invalid or expired. Request a new one.' });
        }
        const existing = await client.query('SELECT id FROM users WHERE email = $1 FOR UPDATE', [email]);
        if (existing.rowCount) {
          userId = existing.rows[0].id;
          await client.query('UPDATE users SET email_verified_at = NOW(), updated_at = NOW() WHERE id = $1', [userId]);
        } else {
          const created = await client.query(
            'INSERT INTO users(email, email_verified_at) VALUES($1, NOW()) RETURNING id', [email]
          );
          userId = created.rows[0].id;
        }
        const active = await client.query('SELECT suspended_at FROM users WHERE id = $1', [userId]);
        if (active.rowCount && active.rows[0].suspended_at) {
          await client.query('INSERT INTO auth_audit_events(event_type, target_user_id, email_digest, user_agent) VALUES($1, $2, $3, $4)', ['login_blocked_suspended', userId, secretDigest(email), String(req.get('user-agent') || '').slice(0, 300)]);
          await client.query('COMMIT');
          return res.status(403).json({ error: 'This account is suspended.' });
        }
        await client.query('DELETE FROM email_codes WHERE email = $1', [email]);
        await client.query('INSERT INTO auth_audit_events(event_type, target_user_id, email_digest, user_agent) VALUES($1, $2, $3, $4)', ['login_success', userId, secretDigest(email), String(req.get('user-agent') || '').slice(0, 300)]);
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
      await regenerateSession(req);
      req.session.userId = userId;
      await recordAudit(pool, req, 'login_success', { targetUserId: userId, details: { provider: 'email', session_digest: secretDigest(req.sessionID) } });
      res.json({ ok: true, user: { id: userId, email } });
    } catch (error) { next(error); }
  });


  router.get('/admin/users', async (req, res) => {
    if (!await requireAdmin(pool, req)) return res.status(403).json({ error: 'Administrator access required.' });
    const result = await pool.query(
      'SELECT u.id, u.email, u.display_name, u.avatar_url, u.role, u.created_at, u.email_verified_at, u.suspended_at, (SELECT COUNT(*)::int FROM user_sessions s WHERE s.sess->>'userId' = u.id::text AND s.expire > NOW()) AS session_count FROM users u ORDER BY u.created_at DESC LIMIT 200'
    );
    res.json({ users: result.rows });
  });

  router.patch('/admin/users/:id/role', async (req, res) => {
    if (!await requireAdmin(pool, req)) return res.status(403).json({ error: 'Administrator access required.' });
    const role = req.body?.role;
    if (!['member', 'admin'].includes(role)) return res.status(400).json({ error: 'Role must be member or admin.' });
    const target = await pool.query('SELECT id, email FROM users WHERE id = $1', [req.params.id]);
    if (!target.rowCount) return res.status(404).json({ error: 'User not found.' });
    const protectedEmails = adminEmails();
    if (role === 'member' && target.rows[0].email && protectedEmails.includes(target.rows[0].email.toLowerCase())) {
      return res.status(409).json({ error: 'Configured administrators cannot be demoted here.' });
    }
    await pool.query('UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2', [role, req.params.id]);
    await recordAudit(pool, req, 'admin_role_changed', { targetUserId: req.params.id, details: { role } });
    res.json({ ok: true });
  });


  router.delete('/admin/users/:id/sessions', async (req, res) => {
    if (!await requireAdmin(pool, req)) return res.status(403).json({ error: 'Administrator access required.' });
    const target = await pool.query('SELECT id FROM users WHERE id = $1', [req.params.id]);
    if (!target.rowCount) return res.status(404).json({ error: 'User not found.' });
    const keepCurrent = req.session.userId === req.params.id;
    const result = keepCurrent
      ? await pool.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1 AND sid <> $2", [req.params.id, req.sessionID])
      : await pool.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1", [req.params.id]);
    await recordAudit(pool, req, 'admin_sessions_revoked', { targetUserId: req.params.id, details: { revoked: result.rowCount } });
    res.json({ ok: true, revoked: result.rowCount });
  });


  router.patch('/admin/users/:id/status', async (req, res) => {
    if (!await requireAdmin(pool, req)) return res.status(403).json({ error: 'Administrator access required.' });
    const suspended = req.body?.suspended;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : '';
    if (typeof suspended !== 'boolean') return res.status(400).json({ error: 'Suspended must be true or false.' });
    if (req.params.id === req.session.userId && suspended) return res.status(409).json({ error: 'You cannot suspend your own account.' });
    const target = await pool.query('SELECT id FROM users WHERE id = $1', [req.params.id]);
    if (!target.rowCount) return res.status(404).json({ error: 'User not found.' });
    await pool.query(
      'UPDATE users SET suspended_at = $1, suspension_reason = $2, updated_at = NOW() WHERE id = $3',
      [suspended ? new Date() : null, suspended ? (reason || 'Suspended by an administrator') : null, req.params.id]
    );
    if (suspended) await pool.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1", [req.params.id]);
    await recordAudit(pool, req, suspended ? 'admin_account_suspended' : 'admin_account_reactivated', { targetUserId: req.params.id, details: { reason: suspended ? (reason || 'Suspended by an administrator') : null } });
    res.json({ ok: true, suspended });
  });

  router.get('/admin/audit', async (req, res) => {
    if (!await requireAdmin(pool, req)) return res.status(403).json({ error: 'Administrator access required.' });
    const result = await pool.query(
      'SELECT e.id, e.event_type, e.created_at, e.user_agent, e.details, a.email AS actor_email, t.email AS target_email FROM auth_audit_events e LEFT JOIN users a ON a.id = e.actor_user_id LEFT JOIN users t ON t.id = e.target_user_id ORDER BY e.created_at DESC LIMIT 100'
    );
    res.json({ events: result.rows });
  });


  router.get('/sessions', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Sign in first.' });
    const [active, history] = await Promise.all([
      pool.query("SELECT sid, expire FROM user_sessions WHERE sess->>'userId' = $1 AND expire > NOW()", [req.session.userId]),
      pool.query("SELECT event_type, created_at, user_agent, details->>'provider' AS provider, details->>'session_digest' AS session_digest FROM auth_audit_events WHERE target_user_id = $1 AND event_type IN ('login_success','login_failed_email_code') ORDER BY created_at DESC LIMIT 25", [req.session.userId])
    ]);
    const digests = new Set(active.rows.map(row => secretDigest(row.sid)));
    const latestBySession = new Map();
    for (const event of history.rows) if (event.event_type === 'login_success' && event.session_digest && digests.has(event.session_digest) && !latestBySession.has(event.session_digest)) latestBySession.set(event.session_digest, event);
    const sessions = active.rows.map(row => { const event=latestBySession.get(secretDigest(row.sid)); return { current:row.sid===req.sessionID,lastSeenExpiresAt:row.expire,userAgent:event?.user_agent||'Unknown device',provider:event?.provider||'Unknown' }; }).sort((x,y)=>Number(y.current)-Number(x.current));
    res.json({ sessions, history: history.rows });
  });
  router.post('/sessions/revoke-others', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Sign in first.' });
    const result=await pool.query("DELETE FROM user_sessions WHERE sess->>'userId' = $1 AND sid <> $2",[req.session.userId,req.sessionID]);
    await recordAudit(pool,req,'user_sessions_revoked',{targetUserId:req.session.userId,details:{revoked:result.rowCount}});
    res.json({ok:true,revoked:result.rowCount});
  });

  router.get('/accounts', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Sign in first.' });
    const result = await pool.query('SELECT provider, created_at FROM accounts WHERE user_id = $1 ORDER BY created_at', [req.session.userId]);
    res.json({ accounts: result.rows });
  });

  router.delete('/accounts/:provider', async (req, res, next) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Sign in first.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const user = await client.query('SELECT email_verified_at FROM users WHERE id = $1 FOR UPDATE', [req.session.userId]);
      const accounts = await client.query('SELECT id FROM accounts WHERE user_id = $1 FOR UPDATE', [req.session.userId]);
      const target = await client.query('SELECT id FROM accounts WHERE user_id = $1 AND provider = $2', [req.session.userId, req.params.provider]);
      if (!target.rowCount) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Connected provider not found.' });
      }
      if (accounts.rowCount <= 1 && !user.rows[0]?.email_verified_at) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Add another sign-in method before disconnecting your only provider.' });
      }
      await client.query('DELETE FROM accounts WHERE id = $1', [target.rows[0].id]);
      await client.query('COMMIT');
      res.json({ ok: true });
    } catch (error) {
      await client.query('ROLLBACK');
      next(error);
    } finally {
      client.release();
    }
  });

  router.post('/logout', (req, res) => {
    req.session.destroy(error => {
      if (error) return res.status(500).json({ error: 'Could not end session.' });
      res.clearCookie('login.sid', { path: '/', sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
      res.json({ ok: true });
    });
  });

  return router;
}

function awaitlessProviderList() {
  // Imported lazily to keep the provider registry as the single source of truth.
  return { enabledProviders: providerList() };
}
import { enabledProviders as providerList } from './providers.js';

function callbackUrl(provider) {
  return new URL(`/api/auth/${provider}/callback`, process.env.APP_URL).toString();
}
function normalizeEmail(value) { return typeof value === 'string' ? value.trim().toLowerCase() : ''; }
function isValidEmail(value) { return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }

async function upsertOAuthUser(pool, provider, profile) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const linked = await client.query(
      'SELECT user_id FROM accounts WHERE provider = $1 AND provider_account_id = $2',
      [provider, String(profile.id)]
    );
    if (linked.rowCount) {
      const id = linked.rows[0].user_id;
      await client.query(
        'UPDATE users SET display_name = COALESCE($2, display_name), avatar_url = COALESCE($3, avatar_url), updated_at = NOW() WHERE id = $1',
        [id, profile.name || null, profile.avatar || null]
      );
      await client.query('COMMIT');
      return id;
    }
    // Only verified provider email addresses may be used to find an existing account.
    let userId;
    if (profile.email && profile.emailVerified) {
      const found = await client.query('SELECT id FROM users WHERE email = $1 FOR UPDATE', [normalizeEmail(profile.email)]);
      if (found.rowCount) userId = found.rows[0].id;
    }
    if (!userId) {
      const created = await client.query(
        'INSERT INTO users(email, email_verified_at, display_name, avatar_url) VALUES($1, $2, $3, $4) RETURNING id',
        [profile.email && profile.emailVerified ? normalizeEmail(profile.email) : null, profile.emailVerified ? new Date() : null, profile.name || null, profile.avatar || null]
      );
      userId = created.rows[0].id;
    }
    await client.query('INSERT INTO accounts(user_id, provider, provider_account_id) VALUES($1, $2, $3)', [userId, provider, String(profile.id)]);
    await client.query('COMMIT');
    return userId;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

async function recordAudit(pool, req, eventType, options = {}) {
  await pool.query(
    'INSERT INTO auth_audit_events(event_type, actor_user_id, target_user_id, user_agent, details) VALUES($1, $2, $3, $4, $5)',
    [eventType, req.session?.userId || null, options.targetUserId || null, String(req.get('user-agent') || '').slice(0, 300), JSON.stringify(options.details || {})]
  );
}

function adminEmails() {
  return (process.env.ADMIN_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
}

async function requireAdmin(pool, req) {
  if (!req.session.userId) return false;
  const result = await pool.query(
    'SELECT role, email FROM users WHERE id = $1',
    [req.session.userId]
  );
  if (!result.rowCount) return false;
  const user = result.rows[0];
  const configured = adminEmails();
  if (user.email && configured.includes(user.email.toLowerCase()) && user.role !== 'admin') {
    await pool.query("UPDATE users SET role = 'admin', updated_at = NOW() WHERE id = $1", [req.session.userId]);
    return true;
  }
  return user.role === 'admin';
}

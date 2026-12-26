// Login and sessions (multi-tenant mode).
//   POST /api/auth/login   {login, password, tenant?}  -> {ok, user, tenant} | {needTenant, tenants:[names]}
//   POST /api/auth/switch  {tenant}                     -> another company of the same login
//   POST /api/auth/logout
//   GET  /api/auth/me      -> {auth: false} (single database) | {auth: true, user, tenant, tenants} | 401
// The session lives on the server (memory); the browser only holds a random id in an HttpOnly cookie.
// Tenant SQL credentials never reach the browser.
import crypto from 'node:crypto';
import { APP_VERSION } from '../../../shared/version.js';
import { Router } from 'express';
import { config } from '../config.js';
import { checkLogin, tenantOf, companyCountryCode } from './master.js';
import { resolveLocale } from '../../../shared/i18n/locales.js';
import { applyCompanyLocale } from '../i18n/store.js';
import { tenantStore } from './context.js';

const COOKIE = 'rdl_sid';
/** STUDIO_ADMINS lists logins and/or user types, e.g. "ANAND,type:ADMIN,type:OWNER" */
export function isStudioAdmin(user) {
  const a = config.auth.studioAdmins;
  return !!user && (a.includes(String(user.login || '').toLowerCase()) || (!!user.type && a.includes('type:' + String(user.type).toLowerCase())));
}

const sessions = new Map(); // sid -> { user, tenant, tenants, created, seen }
const fails = new Map();    // login|ip -> { n, until }

const now = () => Date.now();
const idleMs = () => config.auth.sessionIdleMinutes * 60000;
const maxMs = () => config.auth.sessionMaxHours * 3600000;

function readSid(req) {
  const m = (req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([A-Za-z0-9_-]{20,})'));
  return m ? m[1] : null;
}
function getSession(req) {
  const sid = readSid(req), s = sid && sessions.get(sid);
  if (!s) return null;
  if (now() - s.seen > idleMs() || now() - s.created > maxMs()) { sessions.delete(sid); return null; }
  s.seen = now();
  return s;
}
setInterval(() => { for (const [k, s] of sessions) if (now() - s.seen > idleMs() || now() - s.created > maxMs()) sessions.delete(k); }, 60000).unref();

const cookie = (res, sid, maxAge) => res.setHeader('Set-Cookie',
  `${COOKIE}=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.auth.secureCookie ? '; Secure' : ''}`);

/** Every report / studio / setup request: signed in, and runs "as" its tenant. */
export function requireTenant(req, res, next) {
  if (!config.multiTenant) return next();
  const s = getSession(req);
  if (!s) return res.status(401).json({ error: 'Please sign in' });
  req.session = s;
  tenantStore.run(s.tenant, () => next());
}

/** the company's Country (webapp.clientmaster) as the screen needs it; applied only on demand unless I18N_APPLY_COMPANY_LOCALE */
const localeOf = (countryCode) => ({ countryCode: countryCode ?? null, locale: resolveLocale(countryCode), applyCompanyLocale: applyCompanyLocale() });

export function authRouter({ onLogin } = {}) {
  const r = Router();

  r.get('/me', (req, res) => {
    if (!config.multiTenant) return res.json({ auth: false, version: APP_VERSION, ...localeOf(process.env.I18N_COMPANY_LOCALE || null) });
    const s = getSession(req);
    if (!s) return res.status(401).json({ error: 'Please sign in' });
    res.json({ auth: true, version: APP_VERSION, user: s.user, tenant: s.tenant.name, tenants: s.tenants.map((t) => t.name), studioAdmin: isStudioAdmin(s.user), ...localeOf(s.countryCode) });
  });

  r.post('/login', async (req, res, next) => {
    if (!config.multiTenant) return res.json({ ok: true, auth: false });
    const login = String(req.body?.login || '').trim(), password = String(req.body?.password ?? ''), want = req.body?.tenant;
    if (!login || !password) return res.status(400).json({ error: 'Enter your login and password' });
    const fk = login.toLowerCase() + '|' + req.ip;
    const f = fails.get(fk);
    if (f && f.until > now()) return res.status(429).json({ error: `Too many attempts. Try again in ${Math.ceil((f.until - now()) / 60000)} min.` });
    try {
      const u = await checkLogin(login, password);
      if (!u) {
        const n = (f?.n || 0) + 1;
        fails.set(fk, { n, until: n >= 5 ? now() + 10 * 60000 : 0 });
        return res.status(401).json({ error: 'Login or password is not correct, or the account is not active' });
      }
      fails.delete(fk);
      if (!u.tenants.length) return res.status(403).json({ error: 'No active company database is linked to this login' });
      let t = u.tenants.length === 1 ? u.tenants[0] : u.tenants.find((x) => x.name === want);
      if (!t) return res.json({ needTenant: true, tenants: u.tenants.map((x) => x.name) });
      const tenant = tenantOf(login, t);
      const sid = crypto.randomBytes(32).toString('base64url');
      const old = readSid(req); if (old) sessions.delete(old);
      const countryCode = await companyCountryCode(t.clientId);
      sessions.set(sid, { user: { login, name: u.name, type: u.userType }, tenant, tenants: u.tenants, countryCode, created: now(), seen: now() }); // tenants (with connections) stay on the server
      cookie(res, sid, Math.floor(maxMs() / 1000));
      res.json({ ok: true, user: { login, name: u.name }, tenant: tenant.name, ...localeOf(countryCode) });
      onLogin?.(tenant); // first login of a tenant: install / update its report SQL in the background
    } catch (e) { next(e); }
  });

  // another company of the same login, without typing the password again
  r.post('/switch', async (req, res) => {
    if (!config.multiTenant) return res.status(400).json({ error: 'Single database mode' });
    const s = getSession(req);
    if (!s) return res.status(401).json({ error: 'Please sign in' });
    const t = s.tenants.find((x) => x.name === req.body?.tenant);
    if (!t) return res.status(404).json({ error: 'Unknown company' });
    s.tenant = tenantOf(s.user.login, t);
    s.countryCode = await companyCountryCode(t.clientId);
    res.json({ ok: true, tenant: s.tenant.name, ...localeOf(s.countryCode) });
    onLogin?.(s.tenant);
  });

  r.post('/logout', (req, res) => {
    const sid = readSid(req); if (sid) sessions.delete(sid);
    cookie(res, 'x'.repeat(20), 0);
    res.json({ ok: true });
  });
  return r;
}

// Reads RC26masterDB: who may log in, and which company databases each login opens.
//   users   (webapp.clientmaster_child): ClientId, ClientName, ClientPassword, AltPassword, EmailId, Status, UserType
//   clients (webapp.clientmaster):       ClientId, CompName, BranchName, SQLServerId, SQLDBName, SQLUserName, SQLPassword, SQLSchemaName ...
// Table and column names come from tenant-map.json (see tenant-map.example.json and LOGIN.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { getMasterPool, sql } from '../db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const mapPath = () => config.auth.mapFile || path.resolve(here, '../../tenant-map.json');
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).filter(Boolean);
const NOT_COLS = new Set(['table', 'activeValues', 'readyValues', 'ownerCanLogin']);

let MAP = null;
export function tenantMap() {
  if (MAP) return MAP;
  const file = fs.existsSync(mapPath()) ? mapPath() : path.join(here, 'tenant-map.example.json');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!m.users || !m.clients) throw new Error(`tenant map ${file}: needs "users" and "clients" (see tenant-map.example.json)`);
  const ident = (s, what) => { if (s && !/^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)?$/.test(s)) throw new Error(`tenant map: bad ${what} "${s}"`); return s; };
  for (const side of ['users', 'clients']) {
    ident(m[side].table, `${side}.table`);
    for (const [k, v] of Object.entries(m[side])) if (!NOT_COLS.has(k)) for (const c of list(v)) ident(c, `${side}.${k}`);
  }
  for (const k of ['sqlServer', 'sqlDatabase', 'clientId']) if (!m.clients[k]) throw new Error(`tenant map: clients.${k} is required`);
  if (!list(m.users.login).length || !list(m.users.password).length) throw new Error('tenant map: users.login and users.password are required');
  MAP = { ...m, file };
  return MAP;
}

const q = (name) => name.split('.').map((p) => `[${p}]`).join('.');
const col = (a, c) => (c ? `${a}.${q(c)}` : 'NULL');

// "value IN (...)" filter on a status-like column, values bound as parameters
function inList(r, a, column, values, tag) {
  const vals = list(values);
  if (!column || !vals.length) return '1 = 1';
  const names = vals.map((v, i) => { r.input(`${tag}${i}`, sql.NVarChar(100), String(v)); return `@${tag}${i}`; });
  return `LTRIM(RTRIM(CAST(${col(a, column)} AS nvarchar(100)))) IN (${names.join(', ')})`;
}

// the connection columns of the company row, aliased the same in every query
function clientCols(c) {
  const k = tenantMap().clients;
  return `${col(c, k.clientId)} AS clientId, ${col(c, k.company)} AS company, ${col(c, k.branch)} AS branch,
       ${col(c, k.sqlServer)} AS server, ${col(c, k.sqlPort)} AS port, ${col(c, k.sqlDatabase)} AS db,
       ${col(c, k.sqlUser)} AS sqlUser, ${col(c, k.sqlPassword)} AS sqlPwd, ${col(c, k.sqlSchema)} AS sqlSchema`;
}

/** SQLServerId may hold "host", "host,port", "host\\instance" or "host:port" */
export function parseServer(raw, portCol) {
  let s = String(raw || '').trim(), port = Number(portCol) || 0, instanceName;
  const comma = s.match(/^(.*?)[,:](\d+)$/);
  if (comma) { s = comma[1]; port = port || Number(comma[2]); }
  const inst = s.match(/^(.*?)\\(.+)$/);
  if (inst) { s = inst[1]; instanceName = inst[2]; }
  return { server: s, port: port || (instanceName ? undefined : 1433), instanceName };
}

function toTenant(x) {
  const where = parseServer(x.server, x.port);
  const name = [x.company, x.branch].map((v) => String(v ?? '').trim()).filter(Boolean).join(' - ') || String(x.db).trim();
  return {
    clientId: String(x.clientId), name,
    conn: { ...where, database: String(x.db).trim(), user: String(x.sqlUser || '').trim(), password: String(x.sqlPwd ?? ''), schema: String(x.sqlSchema || '').trim() || 'dbo' },
  };
}
// the company chooser shows names, so make them unique
function uniqueNames(ts) {
  const seen = new Map();
  for (const t of ts) seen.set(t.name, (seen.get(t.name) || 0) + 1);
  return ts.map((t) => (seen.get(t.name) > 1 ? { ...t, name: `${t.name} (${t.conn.database})` } : t));
}

/**
 * Compare what the user typed with what the master table holds (constant time).
 * passwordMode:
 *   auto    (default) works out the format from the stored value: bcrypt ($2a$/$2b$/$2y$), or an MD5 / SHA-1 /
 *           SHA-256 / SHA-512 digest stored as hex (any case, with or without 0x, also a varbinary column) or base64.
 *           Digests are tried over the UTF-8 and the UTF-16LE bytes of the password, because SQL Server
 *           HASHBYTES('SHA2_256', N'...') hashes NVARCHAR as UTF-16LE. Plain text is NOT accepted in auto mode.
 *   plain | md5 | sha1 | sha256 | sha512 | bcrypt   force one format.
 */
export function passwordMatches(typed, stored, mode) {
  if (stored == null) return false;
  const md = (mode || 'auto').toLowerCase();
  if (Buffer.isBuffer(stored)) return digestMatches(typed, stored, md === 'auto' ? null : md);
  const st = String(stored).trim();
  if (!st) return false;
  if (md === 'plain') return safeEq(String(typed), st);
  if (md === 'bcrypt' || (md === 'auto' && /^\$2[abxy]\$\d\d\$/.test(st))) return bcrypt.compareSync(String(typed), st);
  if (!['auto', 'md5', 'sha1', 'sha256', 'sha512'].includes(md)) throw new Error(`tenant map: passwordMode "${mode}" is not supported (auto, plain, bcrypt, md5, sha1, sha256, sha512)`);
  const hex = st.replace(/^0x/i, '');
  let bytes = null;
  if (/^[0-9a-f]+$/i.test(hex) && hex.length % 2 === 0) bytes = Buffer.from(hex, 'hex');
  else if (/^[A-Za-z0-9+/]+={0,2}$/.test(st)) bytes = Buffer.from(st, 'base64');
  return bytes ? digestMatches(typed, bytes, md === 'auto' ? null : md) : false;
}
const BY_LEN = { 16: 'md5', 20: 'sha1', 32: 'sha256', 64: 'sha512' };
function digestMatches(typed, bytes, algo) {
  const a = algo || BY_LEN[bytes.length];
  if (!a) return false;
  return ['utf8', 'utf16le'].some((enc) => {
    const d = crypto.createHash(a).update(Buffer.from(String(typed), enc)).digest();
    return d.length === bytes.length && crypto.timingSafeEqual(d, bytes);
  });
}
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/**
 * Check a login. The login may be a user (users table) or, when ownerCanLogin, the company row itself.
 * Matches any of the login columns and accepts any of the password columns (ClientPassword or AltPassword).
 * Returns null when nothing matches, else { login, name, userType, tenants: [{ clientId, name, conn }] }.
 */
export async function checkLogin(login, password) {
  const m = tenantMap(), u = m.users, k = m.clients;
  const r = (await getMasterPool()).request();
  r.input('login', sql.NVarChar(200), String(login).trim());
  const pw = (a, cols) => [0, 1, 2].map((i) => `${col(a, list(cols)[i])} AS pwd${i}`).join(', ');
  const who = (a, cols) => list(cols).map((c) => `${col(a, c)} = @login`).join(' OR ');
  const ready = inList(r, 'c', k.ready, k.readyValues, 'rd');
  const parts = [`
SELECT ${pw('u', u.password)}, ${col('u', u.name)} AS userName, ${col('u', u.userType)} AS userType, ${clientCols('c')}
  FROM ${q(u.table)} u JOIN ${q(k.table)} c ON c.${q(k.clientId)} = u.${q(u.clientId || k.clientId)}
 WHERE (${who('u', u.login)}) AND ${inList(r, 'u', u.status, u.activeValues, 'us')} AND ${ready}`];
  if (k.ownerCanLogin && list(k.login).length && list(k.password).length) parts.push(`
SELECT ${pw('c', k.password)}, ${col('c', k.name)} AS userName, N'OWNER' AS userType, ${clientCols('c')}
  FROM ${q(k.table)} c
 WHERE (${who('c', k.login)}) AND ${ready}`);
  const rows = (await r.query(parts.join('\nUNION ALL'))).recordset;
  const ok = rows.filter((x) => [x.pwd0, x.pwd1, x.pwd2].some((p) => passwordMatches(password, p, m.passwordMode)));
  if (!ok.length) return null;
  const byClient = new Map();
  for (const x of ok) if (x.server && x.db && !byClient.has(String(x.clientId))) byClient.set(String(x.clientId), toTenant(x));
  return { login: String(login).trim(), name: String(ok[0].userName || login).trim(), userType: ok[0].userType ? String(ok[0].userType).trim() : '', tenants: uniqueNames([...byClient.values()]) };
}

/** every company database that has connection details (for npm run prerun -- --all) */
export async function allTenants() {
  const k = tenantMap().clients;
  const r = (await getMasterPool()).request();
  const rows = (await r.query(`SELECT ${clientCols('c')} FROM ${q(k.table)} c WHERE ${inList(r, 'c', k.ready, k.readyValues, 'rd')}`)).recordset;
  return uniqueNames(rows.filter((x) => x.server && x.db).map(toTenant)).map((t) => tenantOf('(prerun)', t));
}

/** the object the request context carries; key = the database, so two logins on one database share caches and setup */
export function tenantOf(login, t) {
  const c = t.conn;
  const key = crypto.createHash('sha1').update(`${c.server}|${c.instanceName || ''}|${c.port || ''}|${c.database}|${c.user}`).digest('hex').slice(0, 16);
  return { key, name: t.name, clientId: t.clientId, login, conn: c };
}

// ---- company locale: webapp.clientmaster.Country (existing column), name from tenant-map clients.countryCode
// (default "Country", "" turns it off). Read only when the column exists. Checked again every 5 minutes.
let ccCol = { at: 0, ok: false };
async function countryColumnExists(k) {
  if (Date.now() - ccCol.at < 300000) return ccCol.ok;
  const r = (await getMasterPool()).request();
  r.input('t', sql.NVarChar(256), k.table); r.input('c', sql.NVarChar(128), k.countryCode);
  const x = (await r.query('SELECT COL_LENGTH(@t, @c) AS n')).recordset[0];
  ccCol = { at: Date.now(), ok: x?.n != null };
  return ccCol.ok;
}
/** the Country value of one company (null when the column is missing or empty; the screen treats null as en-IN) */
export async function companyCountryCode(clientId) {
  const k = { ...tenantMap().clients };
  k.countryCode = k.countryCode === undefined ? (process.env.I18N_COUNTRY_COLUMN || 'Country') : k.countryCode;
  if (!k.countryCode || !/^[A-Za-z_][\w]*$/.test(k.countryCode)) return null;
  try {
    if (!(await countryColumnExists(k))) return null;
    const r = (await getMasterPool()).request();
    r.input('id', sql.NVarChar(100), String(clientId));
    const x = (await r.query(`SELECT TOP 1 ${col('c', k.countryCode)} AS cc FROM ${q(k.table)} c WHERE CAST(${col('c', k.clientId)} AS nvarchar(100)) = @id`)).recordset[0];
    const v = x?.cc == null ? '' : String(x.cc).trim();
    return v || null;
  } catch { return null; }
}

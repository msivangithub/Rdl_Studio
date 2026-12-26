// Globalization data (v2.7.0): the EXISTING translation tables in RC26masterDB (WebApp.tbl_translations and
// WebApp.tbl_locale_formats by default); nothing is created.
// Without a master database (single database mode) the shipped translations and formats are used as they are.
//   ensureI18nTables()  start-up: check the existing tables, their columns and clientmaster.Country (changes nothing)
//   executeMasterQuery(sql, params) -> rows   (the call shape of the globalization package)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';
import { config } from '../config.js';
import { getMasterPool, sql } from '../db.js';
import { DEFAULT_FORMATS } from '../../../shared/i18n/locales.js';
import { seedRows, seedFlat } from '../../../shared/i18n/seed.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SCRIPT = path.resolve(here, '../../sql/master/03_globalization.sql');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export const APP_SEED = readJson(path.resolve(here, '../../../shared/i18n/reports-seed.json'));
let REGISTRY = null;
/** translation-registry.json of the globalization package: { registry: { scope: { key: { lang: value } } } } */
export const registry = () => (REGISTRY ||= readJson(path.join(here, 'translation-registry.json')));

export const hasMaster = () => !!config.master;
const bool = (v, d) => (v == null || v === '' ? d : /^(1|true|yes)$/i.test(String(v)));

/** run SQL on RC26masterDB with named parameters; strings as nvarchar, numbers as int / float */
export async function executeMasterQuery(text, params = {}) {
  const r = (await getMasterPool()).request();
  for (const [k, v] of Object.entries(params || {})) {
    if (v == null) r.input(k, sql.NVarChar(4000), null);
    else if (typeof v === 'number') r.input(k, Number.isInteger(v) ? sql.Int : sql.Float, v);
    else { const s = String(v); r.input(k, s.length > 4000 ? sql.NVarChar(sql.MAX) : sql.NVarChar(4000), s); }
  }
  return (await r.query(text)).recordset || [];
}

// ---------------------------------------------------------------------------------------------- tables
// RC26masterDB ALREADY HAS the translation tables (the globalization package's WebApp.tbl_translations and
// WebApp.tbl_locale_formats). The app never creates them: it checks they are there with the columns it needs and
// reads / writes them as they are. Other names: I18N_TRANSLATIONS_TABLE / I18N_FORMATS_TABLE in server/.env.
const ident = (v, d) => { const s = String(v || d).trim(); if (!/^[A-Za-z_][\w]*\.[A-Za-z_][\w]*$/.test(s)) throw new Error(`bad table name "${s}" (schema.table)`); return s; };
export const TT_RAW = ident(process.env.I18N_TRANSLATIONS_TABLE, 'WebApp.tbl_translations');
export const TF_RAW = ident(process.env.I18N_FORMATS_TABLE, 'WebApp.tbl_locale_formats');
const br = (n) => n.split('.').map((x) => `[${x}]`).join('.');
export const TT = br(TT_RAW), TF = br(TF_RAW);
/** the company country column in webapp.clientmaster (tenant-map clients.countryCode, default Country) */
export const COUNTRY_COL = process.env.I18N_COUNTRY_COLUMN || 'Country';
const NEED_T = ['scope', 'key', 'lang_code', 'value'];
const NEED_F = ['lang_code', 'currency_symbol', 'currency_position', 'thousands_sep', 'decimal_sep', 'decimal_places', 'date_format'];
let COLS_T = new Set(), COLS_F = new Set();
/** optional columns are used only when the existing table has them */
export const hasCol = (table, c) => (table === 'T' ? COLS_T : COLS_F).has(c.toLowerCase());

export async function tablesExist() {
  const rows = await executeMasterQuery(`SELECT CASE WHEN OBJECT_ID(@t, N'U') IS NULL THEN 0 ELSE 1 END AS t,
       CASE WHEN OBJECT_ID(@f, N'U') IS NULL THEN 0 ELSE 1 END AS f,
       CASE WHEN COL_LENGTH(N'webapp.clientmaster', @cc) IS NULL THEN 0 ELSE 1 END AS c,
       CASE WHEN OBJECT_ID(N'webapp.clientmaster', N'U') IS NULL THEN 0 ELSE 1 END AS cm`, { t: TT_RAW, f: TF_RAW, cc: COUNTRY_COL });
  const cols = await executeMasterQuery(`SELECT CASE WHEN c.object_id = OBJECT_ID(@t) THEN 'T' ELSE 'F' END AS tb, LOWER(c.name) AS name
  FROM sys.columns c WHERE c.object_id IN (OBJECT_ID(@t), OBJECT_ID(@f))`, { t: TT_RAW, f: TF_RAW });
  COLS_T = new Set(cols.filter((c) => c.tb === 'T').map((c) => c.name));
  COLS_F = new Set(cols.filter((c) => c.tb === 'F').map((c) => c.name));
  const x = rows[0] || {};
  return { translations: !!x.t, formats: !!x.f, countryCode: !!x.c, clientmaster: !!x.cm,
    missingT: x.t ? NEED_T.filter((c) => !COLS_T.has(c)) : NEED_T, missingF: x.f ? NEED_F.filter((c) => !COLS_F.has(c)) : NEED_F };
}

/** run 03_globalization.sql: a read-only check (creates and alters nothing) */
export async function installI18n({ user, password, log = () => {} } = {}) {
  if (!config.master) throw new Error('MASTER_SERVER is not set: in single database mode the shipped translations are used.');
  const text = fs.readFileSync(SCRIPT, 'utf8').replace(/DECLARE @AppUser sysname = N'master_app'/g, `DECLARE @AppUser sysname = N'${config.master.user.replace(/'/g, "''")}'`);
  const batches = text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean);
  const pool = await new mssql.ConnectionPool({
    server: config.master.server, port: config.master.port, database: config.master.database,
    user: user || config.master.user, password: password || config.master.password, options: { ...config.sql.options, appName: 'rdl-i18n-install' },
  }).connect();
  try {
    for (const b of batches) { const r = await pool.request().batch(b); for (const set of r.recordsets || []) for (const row of set) log(Object.values(row).join(' ')); }
  } finally { await pool.close(); }
}

/** I18N_SEED=true: add the app's own labels (and the package registry) that are missing to the existing table */
export async function seedMissing({ source = 'seed', includeRegistry = true } = {}) {
  const rows = [...seedRows(APP_SEED)];
  if (includeRegistry) {
    for (const [scope, keys] of Object.entries(registry().registry || {})) {
      for (const [key, langs] of Object.entries(keys)) for (const [lang_code, value] of Object.entries(langs)) {
        if (value != null && scope.length <= 120 && key.length <= 200) rows.push({ scope, key, lang_code, value: String(value) });
      }
    }
  }
  const seen = new Set(), uniq = rows.filter((r) => { const k = r.scope + '\u0001' + r.key + '\u0001' + r.lang_code; return seen.has(k) ? false : seen.add(k); });
  const withSource = hasCol('T', 'source');
  let added = 0;
  for (let i = 0; i < uniq.length; i += 200) { // 4 parameters a row, under the 2100 limit
    const part = uniq.slice(i, i + 200), p = {};
    const values = part.map((r, j) => { p['a' + j] = r.scope; p['b' + j] = r.key; p['c' + j] = r.lang_code; p['d' + j] = r.value; return `(@a${j}, @b${j}, @c${j}, @d${j})`; });
    p.src = source;
    const res = await executeMasterQuery(`
INSERT INTO ${TT} (scope, [key], lang_code, value${withSource ? ', source' : ''})
SELECT s.sc, s.k, s.lc, s.v${withSource ? ', @src' : ''}
  FROM (VALUES ${values.join(',\n')}) AS s (sc, k, lc, v)
 WHERE NOT EXISTS (SELECT 1 FROM ${TT} t WHERE t.scope = s.sc AND t.[key] = s.k AND t.lang_code = s.lc);
SELECT @@ROWCOUNT AS n;`, p);
    added += res[0]?.n || 0;
  }
  return { checked: uniq.length, added };
}

let state = { ready: false, mode: hasMaster() ? 'pending' : 'bundled', message: '' };
export const i18nStatus = () => state;

/** start-up: use the EXISTING tables and clientmaster.Country; creates and alters nothing; never throws */
export async function ensureI18nTables({ log = () => {} } = {}) {
  if (!hasMaster()) { state = { ready: true, mode: 'bundled', message: 'no master database: shipped translations and formats' }; return state; }
  try {
    const t = await tablesExist();
    if (!t.translations || !t.formats || t.missingT.length || t.missingF.length) {
      const why = [!t.translations && `${TT_RAW} not found`, !t.formats && `${TF_RAW} not found`,
        t.translations && t.missingT.length && `${TT_RAW} has no column ${t.missingT.join(', ')}`,
        t.formats && t.missingF.length && `${TF_RAW} has no column ${t.missingF.join(', ')}`].filter(Boolean).join('; ');
      state = { ready: false, mode: 'bundled', message: `${why}. Set I18N_TRANSLATIONS_TABLE / I18N_FORMATS_TABLE in server/.env to your tables. Shipped translations are used meanwhile; nothing was created.` };
      return state;
    }
    let seeded = '';
    if (bool(process.env.I18N_SEED, false)) { const s = await seedMissing(); seeded = `; ${s.added} app labels added (I18N_SEED)`; }
    state = { ready: true, mode: 'master', countryCode: t.countryCode, message: `using ${TT_RAW} and ${TF_RAW}${seeded}${t.countryCode ? '' : `; webapp.clientmaster.${COUNTRY_COL} not found: every company uses en-IN`}` };
  } catch (e) {
    state = { ready: false, mode: 'bundled', message: 'master database: ' + e.message.split('\n')[0] + '. Shipped translations are used.' };
  }
  return state;
}

// ---------------------------------------------------------------------------------------------- reads
/** all locale formats: database rows over the defaults */
export async function formats() {
  const byLang = new Map(DEFAULT_FORMATS.map((f) => [f.lang_code, f]));
  if (state.mode === 'master') {
    try {
      for (const r of await executeMasterQuery(`SELECT * FROM ${TF}`)) {
        const d = byLang.get(r.lang_code) || {};
        byLang.set(r.lang_code, Object.fromEntries(Object.entries({ ...d, ...r }).map(([k, v]) => [k, v == null ? d[k] : v])));
      }
    } catch { /* defaults */ }
  }
  return [...byLang.values()];
}

/** flat dictionary { 'scope.key': value } for one language: shipped values, then the database (database wins) */
export async function dictRows(lang, { scopes, project, screen } = {}) {
  const want = scopes?.length ? new Set(scopes) : null;
  const rows = [];
  for (const [k, v] of Object.entries(seedFlat(APP_SEED, lang))) { const sc = k.slice(0, k.indexOf('.')); if (!want || want.has(sc)) rows.push({ scope: sc, key: k.slice(sc.length + 1), value: v, control_id: null }); }
  if (state.mode === 'master') {
    const p = { lc: lang };
    let q = `SELECT scope, [key], value${hasCol('T', 'control_id') ? ', control_id' : ''} FROM ${TT} WHERE lang_code = @lc`;
    if (want) { const names = [...want].slice(0, 50).map((s, i) => { p['s' + i] = s; return '@s' + i; }); q += ` AND scope IN (${names.join(', ')})`; }
    if (project && hasCol('T', 'project_name')) { q += ' AND (project_name = @proj OR project_name IS NULL)'; p.proj = project; }
    if (screen && hasCol('T', 'screen_name')) { q += ' AND (screen_name = @scr OR screen_name IS NULL)'; p.scr = screen; }
    try { rows.push(...await executeMasterQuery(q, p)); } catch { /* shipped values only */ }
  } else if (!want || [...want].some((s) => registry().registry?.[s])) {
    for (const [scope, keys] of Object.entries(registry().registry || {})) {
      if (want && !want.has(scope)) continue;
      for (const [key, langs] of Object.entries(keys)) if (langs[lang] != null) rows.push({ scope, key, value: String(langs[lang]), control_id: null });
    }
  }
  return rows;
}

/** I18N_APPLY_COMPANY_LOCALE=true: the company's locale is applied at sign-in; default false = only when the user picks it */
export const applyCompanyLocale = () => bool(process.env.I18N_APPLY_COMPANY_LOCALE, false);

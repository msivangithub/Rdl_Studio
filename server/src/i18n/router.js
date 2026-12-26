// /api/i18n: the globalization package's endpoints, on this app's master database and sign-in (v2.7.0).
//
// Public (no sign-in, also used by the sign-in page):
//   GET /api/i18n/locales                 the 18 locales {code, label, english, group, rtl}
//   GET /api/i18n/formats                 every locale's formats (webapp.tbl_locale_formats, else the defaults)
//   GET /api/i18n/formats/:lang           one locale's formats
//   GET /api/i18n/dict?lang=hi-IN[&scopes=ui,labels,reports][&format=flat-array]   {nested, flat, byControl}
//   GET /api/i18n/by-control?control_id=X&lang=Y
// Signed in:
//   GET /api/i18n/company                 the company's CountryCode (webapp.clientmaster) and its locale
// Admins (STUDIO_ADMINS; anyone in single database mode), master database only:
//   GET /admin/matrix · GET /admin/scopes · GET /admin/coverage · GET /admin/status
//   POST /admin/upsert · POST /admin/bulk · POST /admin/formats/upsert · DELETE /admin/key
//   POST /admin/auto-translate-all · POST /admin/import-registry · POST /admin/seed-registry · POST /admin/auto-suggest
// Report labels: scope "reports", key = the field or parameter name (e.g. NetSales, Branch) overrides the glossary
// (scope "labels", key = the English label in lower case without spaces) for that field everywhere.
import { Router } from 'express';
import { config } from '../config.js';
import { requireTenant, isStudioAdmin } from '../tenant/auth.js';
import { LOCALES, LOCALE_CODES, DEFAULT_FORMATS, DEFAULT_LANG, resolveLocale } from '../../../shared/i18n/locales.js';
import { executeMasterQuery, ensureI18nTables, i18nStatus, formats, dictRows, seedMissing, hasMaster, applyCompanyLocale, TT, TF, hasCol } from './store.js';

export { ensureI18nTables };

const SARVAM_SUPPORTED = new Set(['hi-IN', 'ta-IN', 'te-IN', 'mr-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'pa-IN', 'or-IN']);
const GOOGLE_LOCALE_MAP = { 'ur-IN': 'ur', 'ar-AE': 'ar', 'de-DE': 'de', 'fr-FR': 'fr', 'it-IT': 'it', 'es-ES': 'es', 'el-GR': 'el', 'hi-IN': 'hi', 'ta-IN': 'ta', 'te-IN': 'te', 'mr-IN': 'mr', 'bn-IN': 'bn', 'gu-IN': 'gu', 'kn-IN': 'kn', 'ml-IN': 'ml', 'pa-IN': 'pa', 'or-IN': 'or' };

const langOf = (v) => { const s = String(v || DEFAULT_LANG); return LOCALE_CODES.has(s) ? s : resolveLocale(s); };
// MERGE into the existing translations table, using only the optional columns it has (source, project_name, screen_name, control_id, updated_at)
const OPT = [['source', '@src'], ['project_name', '@pn'], ['screen_name', '@sn'], ['control_id', '@cid']];
function MERGE(full) {
  const opt = OPT.filter(([c]) => hasCol('T', c) && (full || c === 'source'));
  const set = ['value = @val', ...opt.map(([c, p]) => `${c} = ${p}`), ...(hasCol('T', 'updated_at') ? ['updated_at = GETDATE()'] : [])].join(', ');
  return `
MERGE ${TT} AS tgt
USING (SELECT @sc AS scope, @k AS [key], @lc AS lang_code) AS src
   ON tgt.scope = src.scope AND tgt.[key] = src.[key] AND tgt.lang_code = src.lang_code
 WHEN MATCHED THEN UPDATE SET ${set}
 WHEN NOT MATCHED THEN INSERT (scope, [key], lang_code, value${opt.map(([c]) => ', ' + c).join('')})
      VALUES (@sc, @k, @lc, @val${opt.map(([, p]) => ', ' + p).join('')});`;
}
const UPSERT = () => MERGE(true);
const IMPORT = () => MERGE(false);
const row = (r, src) => ({ sc: r.scope, k: r.key, lc: r.lang_code, val: r.value == null ? null : String(r.value), src: r.source || src, pn: r.project_name || null, sn: r.screen_name || null, cid: r.control_id || null });

function buildDict(rows) {
  const nested = {}, flat = {}, byControl = {};
  for (const r of rows) {
    const full = `${r.scope}.${r.key}`, v = r.value || '';
    flat[full] = v;
    if (r.control_id) byControl[r.control_id] = v;
    const parts = full.split('.');
    let node = nested;
    for (let i = 0; i < parts.length - 1; i++) { if (!node[parts[i]] || typeof node[parts[i]] !== 'object') node[parts[i]] = {}; node = node[parts[i]]; }
    if (typeof node[parts[parts.length - 1]] !== 'object') node[parts[parts.length - 1]] = v;
  }
  return { nested, flat, byControl };
}

// ---- auto-translation (optional keys in server/.env); Node's own fetch, no extra package
async function postJson(url, body, headers) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ac.signal });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function sarvamTranslate(text, lang) {
  const key = process.env.SARVAM_API_KEY;
  if (!key || !SARVAM_SUPPORTED.has(lang)) return null;
  try { return (await postJson('https://api.sarvam.ai/translate', { input: text, source_language_code: 'en-IN', target_language_code: lang, speaker_gender: 'Female', mode: 'formal', enable_preprocessing: true }, { 'api-subscription-key': key }))?.translated_text || null; }
  catch (e) { console.warn('[i18n] Sarvam translate error:', e.message); return null; }
}
async function googleTranslate(text, lang) {
  const key = process.env.GOOGLE_TRANSLATE_API_KEY, g = GOOGLE_LOCALE_MAP[lang];
  if (!key || !g) return null;
  try { return (await postJson(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(key)}`, { q: text, source: 'en', target: g, format: 'text' }))?.data?.translations?.[0]?.translatedText || null; }
  catch (e) { console.warn('[i18n] Google Translate error:', e.message); return null; }
}
async function autoTranslateToAll(scope, key, english, skipExisting = true) {
  let n = 0;
  for (const loc of LOCALES.filter((l) => l.code !== DEFAULT_LANG)) {
    try {
      if (skipExisting && (await executeMasterQuery(`SELECT TOP 1 1 AS x FROM ${TT} WHERE scope = @sc AND [key] = @k AND lang_code = @lc`, { sc: scope, k: key, lc: loc.code })).length) continue;
      let text = null, src = 'en-fallback';
      if (SARVAM_SUPPORTED.has(loc.code)) { text = await sarvamTranslate(english, loc.code); if (text) src = 'sarvam'; }
      if (!text) { text = await googleTranslate(english, loc.code); if (text) src = 'google'; }
      if (!text) continue; // no key or no answer: English shows anyway, nothing stored
      await executeMasterQuery(IMPORT(), row({ scope, key, lang_code: loc.code, value: text }, src));
      n++;
    } catch (e) { console.warn(`[i18n] auto-translate ${loc.code}:`, e.message); }
  }
  return n;
}

export function i18nRouter() {
  const r = Router();
  const needMaster = (req, res, next) => (i18nStatus().mode === 'master' ? next()
    : res.status(409).json({ error: hasMaster() ? i18nStatus().message || 'Globalization tables are not installed yet' : 'Translations are stored in RC26masterDB: set MASTER_SERVER (single database mode uses the shipped translations).' }));
  const admin = [requireTenant, (req, res, next) => (!config.multiTenant || isStudioAdmin(req.session?.user) ? next() : res.status(403).json({ error: 'Only admins (STUDIO_ADMINS) can change translations' }))];
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  // ---- public
  r.get('/locales', (req, res) => res.json({ locales: LOCALES }));
  r.get('/formats', wrap(async (req, res) => res.json({ formats: await formats() })));
  r.get('/formats/:lang', wrap(async (req, res) => {
    const lang = langOf(req.params.lang), all = await formats();
    res.json({ format: all.find((f) => f.lang_code === lang) || DEFAULT_FORMATS[0] });
  }));
  r.get('/dict', wrap(async (req, res) => {
    const lang = langOf(req.query.lang || req.query.locale);
    const scopes = String(req.query.scopes || '').split(',').map((s) => s.trim()).filter(Boolean);
    const rows = await dictRows(lang, { scopes, project: req.query.project, screen: req.query.screen });
    if (String(req.query.format) === 'flat-array') return res.json(rows.map((x) => ({ key: x.key, value: x.value || '', locale: lang, scope: x.scope, control_id: x.control_id || null })));
    res.set('Cache-Control', 'no-cache');
    res.json({ lang, ...buildDict(rows) });
  }));
  r.get('/by-control', wrap(async (req, res) => {
    const { control_id: cid, screen, project } = req.query;
    if (!cid) return res.status(400).json({ found: false, reason: 'control_id required' });
    if (i18nStatus().mode !== 'master' || !hasCol('T', 'control_id')) return res.json({ found: false });
    let q = `SELECT TOP 1 value FROM ${TT} WHERE control_id = @cid AND lang_code = @lc`;
    const p = { cid, lc: langOf(req.query.lang) };
    if (screen) { q += ' AND screen_name = @scr'; p.scr = screen; }
    if (project) { q += ' AND project_name = @proj'; p.proj = project; }
    const rows = await executeMasterQuery(q, p).catch(() => []);
    res.json(rows[0] ? { found: true, value: rows[0].value } : { found: false });
  }));

  // ---- the signed-in company's locale (webapp.clientmaster.Country)
  r.get('/company', requireTenant, (req, res) => {
    const raw = config.multiTenant ? req.session?.countryCode ?? null : process.env.I18N_COMPANY_LOCALE || null;
    res.json({ countryCode: raw, locale: resolveLocale(raw), apply: applyCompanyLocale() });
  });

  // ---- admin
  r.get('/admin/status', ...admin, (req, res) => res.json(i18nStatus()));
  r.get('/admin/matrix', ...admin, needMaster, wrap(async (req, res) => {
    const rows = await executeMasterQuery(`SELECT * FROM ${TT} ORDER BY scope, [key], lang_code`);
    res.json({ matrix: rows, total: rows.length });
  }));
  r.get('/admin/scopes', ...admin, needMaster, wrap(async (req, res) => res.json({ scopes: await executeMasterQuery(`SELECT scope, COUNT(*) AS key_count FROM ${TT} GROUP BY scope ORDER BY scope`) })));
  r.get('/admin/coverage', ...admin, needMaster, wrap(async (req, res) => {
    const rows = await executeMasterQuery(`SELECT lang_code, COUNT(*) AS cnt FROM ${TT} GROUP BY lang_code`);
    const total = await executeMasterQuery(`SELECT COUNT(*) AS total FROM ${TT} WHERE lang_code = N'en-IN'`);
    res.json({ success: true, coverage: Object.fromEntries(rows.map((x) => [x.lang_code, x.cnt])), totalKeys: total[0]?.total || 0 });
  }));
  r.post('/admin/upsert', ...admin, needMaster, wrap(async (req, res) => {
    const b = req.body || {};
    if (!b.scope || !b.key || !b.lang_code) return res.status(400).json({ error: 'scope, key, lang_code required' });
    if (!LOCALE_CODES.has(b.lang_code)) return res.status(400).json({ error: `lang_code must be one of ${[...LOCALE_CODES].join(', ')}` });
    await executeMasterQuery(UPSERT(), row(b, 'manual'));
    let auto = 0;
    if (b.lang_code === DEFAULT_LANG && b.value && (process.env.SARVAM_API_KEY || process.env.GOOGLE_TRANSLATE_API_KEY)) {
      autoTranslateToAll(b.scope, b.key, b.value, true).then((n) => console.log(`[i18n] auto-translated "${b.key}" to ${n} locales`), () => {});
      auto = 1;
    }
    res.json({ success: true, scope: b.scope, key: b.key, lang_code: b.lang_code, auto_translated: auto });
  }));
  r.post('/admin/bulk', ...admin, needMaster, wrap(async (req, res) => {
    let rows = req.body?.rows || [];
    if (!rows.length && Array.isArray(req.body?.items)) rows = req.body.items.map((x) => ({ scope: x.scope || 'reports', key: x.key, lang_code: req.body.locale || x.lang_code || DEFAULT_LANG, value: x.value }));
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ error: 'rows array required' });
    let imported = 0, failed = 0;
    for (const x of rows) {
      if (!x.scope || !x.key || !LOCALE_CODES.has(x.lang_code)) { failed++; continue; }
      try { await executeMasterQuery(UPSERT(), row(x, 'imported')); imported++; } catch { failed++; }
    }
    res.json({ success: true, imported, failed, total: rows.length });
  }));
  r.post('/admin/formats/upsert', ...admin, needMaster, wrap(async (req, res) => {
    const f = req.body || {};
    if (!LOCALE_CODES.has(f.lang_code)) return res.status(400).json({ error: 'lang_code required (one of the 18 locales)' });
    const d = DEFAULT_FORMATS.find((x) => x.lang_code === f.lang_code) || DEFAULT_FORMATS[0];
    const v = (k) => (f[k] == null || f[k] === '' ? d[k] : f[k]);
    const FCOLS = [['currency_code', '@cc'], ['currency_symbol', '@cs'], ['currency_position', '@cp'], ['thousands_sep', '@ts'], ['decimal_sep', '@ds'], ['decimal_places', '@dp'], ['date_format', '@df'], ['time_format', '@tf'], ['first_day_of_week', '@fd']].filter(([c]) => hasCol('F', c));
    await executeMasterQuery(`
MERGE ${TF} AS tgt
USING (SELECT @lc AS lang_code) AS src ON tgt.lang_code = src.lang_code
 WHEN MATCHED THEN UPDATE SET ${[...FCOLS.map(([c, x]) => `${c} = ${x}`), ...(hasCol('F', 'updated_at') ? ['updated_at = GETDATE()'] : [])].join(', ')}
 WHEN NOT MATCHED THEN INSERT (lang_code${FCOLS.map(([c]) => ', ' + c).join('')})
      VALUES (@lc${FCOLS.map(([, x]) => ', ' + x).join('')});`, {
      lc: f.lang_code, cc: v('currency_code'), cs: v('currency_symbol'), cp: v('currency_position') === 'suffix' ? 'suffix' : 'prefix',
      ts: f.thousands_sep ?? d.thousands_sep, ds: v('decimal_sep'), dp: Math.max(0, Math.min(6, Number(v('decimal_places')) || 0)),
      df: v('date_format'), tf: v('time_format'), fd: Number(v('first_day_of_week')) || 1 });
    res.json({ success: true, lang_code: f.lang_code });
  }));
  r.delete('/admin/key', ...admin, needMaster, wrap(async (req, res) => {
    const { scope, key, lang_code } = req.body || {};
    if (!scope || !key) return res.status(400).json({ error: 'scope and key required' });
    await executeMasterQuery(lang_code ? `DELETE FROM ${TT} WHERE scope = @sc AND [key] = @k AND lang_code = @lc` : `DELETE FROM ${TT} WHERE scope = @sc AND [key] = @k`, { sc: scope, k: key, lc: lang_code || null });
    res.json({ success: true });
  }));
  r.post('/admin/auto-translate-all', ...admin, needMaster, wrap(async (req, res) => {
    if (!process.env.SARVAM_API_KEY && !process.env.GOOGLE_TRANSLATE_API_KEY) return res.status(409).json({ error: 'Set SARVAM_API_KEY and/or GOOGLE_TRANSLATE_API_KEY in server/.env first' });
    const en = await executeMasterQuery(`SELECT scope, [key], value FROM ${TT} WHERE lang_code = N'en-IN' AND value IS NOT NULL AND LEN(value) > 0`);
    const force = req.body?.force === true;
    (async () => { let n = 0; for (const x of en) n += await autoTranslateToAll(x.scope, x.key, x.value, !force).catch(() => 0); console.log(`[i18n] auto-translate-all: ${en.length} keys, ${n} entries`); })();
    res.json({ success: true, processed: en.length, message: 'Background translation started', note: 'Check /api/i18n/admin/coverage for progress' });
  }));
  r.post('/admin/import-registry', ...admin, needMaster, wrap(async (req, res) => {
    const reg = req.body?.registry;
    if (!reg || typeof reg !== 'object') return res.status(400).json({ error: 'registry object required ({ scope: { key: { lang: value } } })' });
    let imported = 0, failed = 0;
    for (const [scope, keys] of Object.entries(reg)) for (const [key, langs] of Object.entries(keys || {})) for (const [lc, value] of Object.entries(langs || {})) {
      if (!LOCALE_CODES.has(lc) || value == null) { failed++; continue; }
      try { await executeMasterQuery(IMPORT(), row({ scope, key, lang_code: lc, value }, 'imported')); imported++; } catch { failed++; }
    }
    res.json({ success: true, imported, failed });
  }));
  r.post('/admin/seed-registry', ...admin, needMaster, wrap(async (req, res) => {
    res.status(202).json({ success: true, message: 'Seeding started in the background (only missing rows are added). Check /api/i18n/admin/coverage.' });
    seedMissing({ source: 'imported' }).then((s) => console.log(`[i18n] seed: ${s.added} added of ${s.checked}`), (e) => console.error('[i18n] seed error:', e.message));
  }));
  r.post('/admin/auto-suggest', ...admin, wrap(async (req, res) => {
    const { text, target_lang: lang } = req.body || {};
    if (!text || !lang) return res.status(400).json({ error: 'text and target_lang required' });
    const t = (await sarvamTranslate(text, lang)) || (await googleTranslate(text, lang));
    if (!t) return res.status(503).json({ error: 'Auto-translate failed, or SARVAM_API_KEY / GOOGLE_TRANSLATE_API_KEY is not set' });
    res.json({ success: true, text, target_lang: lang, translated: t });
  }));
  return r;
}


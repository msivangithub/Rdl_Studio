/**
 * i18n.js: the globalization package's vanilla loader (manchala-i18n.js), adapted to this app (v2.7.0).
 *
 * ON DEMAND: nothing changes on screen until the user picks a language (setLang). Until then t() returns the
 * app's own English text and every number, amount and date keeps the app's own format (Indian grouping,
 * "Rs", DD-MM-YYYY). reset() goes back to that. The choice lasts for this browser tab (sessionStorage) and is
 * cleared at sign-out. The company's locale (webapp.clientmaster.Country) is offered first in the menu.
 *
 *   ManchalaI18n.init({ apiBase, onChange })      lists + formats; applies a choice made earlier in this tab
 *   ManchalaI18n.setLang(code) / reset()           on demand
 *   ManchalaI18n.t(key, fallback)                  'ui.view_report' ...
 *   ManchalaI18n.label(field, english)             a report field / parameter label: reports.<field>, then the
 *                                                  glossary labels.<english label in lower case>, else english
 *   ManchalaI18n.formatNumber / formatCurrency / formatDate / format()
 *
 * Without the server (or before sign-in) the shipped translations (shared/i18n/reports-seed.json) are used.
 */
import SEED from '../../../shared/i18n/reports-seed.json';
import { LOCALES, DEFAULT_FORMATS, DEFAULT_LANG } from '../../../shared/i18n/locales.js';
import { seedFlat, labelKey } from '../../../shared/i18n/seed.js';

const SS = 'rdl.lang';            // the user's choice in this tab
const CACHE = 'manchala-i18n:';   // dictionaries / formats cached in this browser
const SCOPES = 'ui,labels,reports,common';

const state = {
  apiBase: '',
  active: false,                  // false = the app's own texts and formats (nothing picked yet)
  lang: DEFAULT_LANG,
  flat: {},
  byControl: {},
  locales: LOCALES,
  formats: Object.fromEntries(DEFAULT_FORMATS.map((f) => [f.lang_code, f])),
  ttl: 60 * 60 * 1000,
  ready: false,
  version: 0,                     // bumps on every change (React re-renders on it)
};
const subs = new Set();
const emit = () => { state.version++; subs.forEach((f) => { try { f(state.lang); } catch { /* a listener must not stop the others */ } }); };

function readCache(k) {
  try { const p = JSON.parse(localStorage.getItem(CACHE + k) || 'null'); return p && Date.now() - p.fetchedAt < state.ttl ? p : null; } catch { return null; }
}
function writeCache(k, payload) { try { localStorage.setItem(CACHE + k, JSON.stringify({ fetchedAt: Date.now(), ...payload })); } catch { /* quota */ } }

async function getJson(url) {
  const r = await fetch(state.apiBase + url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
  return r.json();
}
async function fetchLocales() {
  try { const d = await getJson('/api/i18n/locales'); if (d.locales?.length) state.locales = d.locales; } catch { /* shipped list */ }
}
async function fetchFormats(force) {
  const c = !force && readCache('formats');
  if (c) { state.formats = { ...state.formats, ...c.formats }; return; }
  try {
    const d = await getJson('/api/i18n/formats');
    const map = Object.fromEntries((d.formats || []).map((f) => [f.lang_code, f]));
    state.formats = { ...state.formats, ...map };
    writeCache('formats', { formats: map });
  } catch { /* defaults */ }
}
async function fetchDict(lang, force) {
  const shipped = seedFlat(SEED, lang);
  const c = !force && readCache('dict:' + lang);
  if (c) { state.flat = { ...shipped, ...c.flat }; state.byControl = c.byControl || {}; return; }
  try {
    const d = await getJson('/api/i18n/dict?lang=' + encodeURIComponent(lang) + '&scopes=' + SCOPES);
    state.flat = { ...shipped, ...(d.flat || {}) };
    state.byControl = d.byControl || {};
    writeCache('dict:' + lang, { flat: d.flat || {}, byControl: state.byControl });
  } catch { state.flat = shipped; state.byControl = {}; }
}

function applyDirection() {
  if (typeof document === 'undefined') return;
  const rtl = state.active && !!state.locales.find((l) => l.code === state.lang)?.rtl;
  document.documentElement.setAttribute('dir', rtl ? 'rtl' : 'ltr');
  document.documentElement.setAttribute('lang', state.active ? state.lang : 'en');
  document.body?.classList.toggle('rtl', rtl);
}

// ---------------------------------------------------------------------------------------------- lookups
/** fill {name} placeholders */
const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m)) : s);
function t(key, fallback, vars) {
  if (!key) return fill(fallback || '', vars);
  if (!state.active) return fill(fallback != null ? fallback : key, vars);
  const v = state.flat[key];
  return fill(v != null && v !== '' ? v : fallback != null ? fallback : key, vars);
}
/** a report label: reports.<field> (set by an admin), then the glossary by the English label, then by the field name */
function label(field, english) {
  const en = english != null && english !== '' ? String(english) : String(field ?? '');
  if (!state.active) return en;
  const f = state.flat;
  return f['reports.' + field] || f['labels.' + labelKey(en)] || f['labels.' + labelKey(field)] || en;
}
function tc(controlId, fallback) {
  if (!controlId) return fallback || '';
  return state.active && state.byControl[controlId] != null ? state.byControl[controlId] : fallback != null ? fallback : controlId;
}
async function tx(addr, fallback) {
  if (!addr?.control_id) return fallback || '';
  if (!state.active) return fallback != null ? fallback : addr.control_id;
  if (state.byControl[addr.control_id] != null) return state.byControl[addr.control_id];
  try {
    const q = new URLSearchParams({ control_id: addr.control_id, lang: state.lang, screen: addr.screen_name || '', project: addr.project_name || '' });
    const d = await getJson('/api/i18n/by-control?' + q);
    return d.found ? d.value : fallback != null ? fallback : addr.control_id;
  } catch { return fallback != null ? fallback : addr.control_id; }
}

// ---------------------------------------------------------------------------------------------- formats
/** the active locale's format row, or null when nothing is picked (the app's own formats) */
const format = () => (state.active ? state.formats[state.lang] || state.formats[DEFAULT_LANG] : null);
/** decimals for the app's default two-decimal figures (the locale's decimal_places once picked) */
const defaultDecimals = () => { const f = format(); return f && f.decimal_places != null ? Number(f.decimal_places) : 2; };

function groupInt(intStr, f) {
  const sep = f ? f.thousands_sep ?? ',' : ',';
  const indian = !f || f.currency_code === 'INR';
  if (indian) {
    if (intStr.length <= 3) return intStr;
    return intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, sep) + sep + intStr.slice(-3);
  }
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}
/** |n| with dec decimals, grouped, in the active locale (or the app's own Indian format) */
function fixedAbs(n, dec = 2, grouping = true) {
  const f = format();
  const [i, d] = Math.abs(Number(n)).toFixed(Math.max(0, Math.min(20, dec))).split('.');
  return (grouping ? groupInt(i, f) : i) + (d ? (f ? f.decimal_sep || '.' : '.') + d : '');
}
function formatNumber(n, opts = {}) {
  if (n == null || n === '' || Number.isNaN(Number(n))) return '';
  const dec = opts.decimals != null ? opts.decimals : defaultDecimals();
  const s = fixedAbs(n, dec, opts.grouping !== false);
  return (Number(n) < 0 && Number(s.replace(/\D/g, '')) !== 0 ? '-' : '') + s;
}
/** amount text with the currency: the locale's symbol before or after, or the app's own "Rs " */
function currency(text, opts = {}) {
  const f = format();
  const sym = opts.symbol || (f ? f.currency_symbol || '' : 'Rs ');
  if (!f) return sym + text;
  return f.currency_position === 'suffix' ? text + ' ' + sym : sym + text;
}
function formatCurrency(amount, opts = {}) {
  if (amount == null || amount === '' || Number.isNaN(Number(amount))) return '';
  const s = currency(fixedAbs(amount, opts.decimals != null ? opts.decimals : defaultDecimals()), opts);
  return Number(amount) < 0 ? '-' + s : s;
}

const pad = (n) => String(n).padStart(2, '0');
/** 'YYYY-MM-DD...' or a Date -> {y, m, d, hh, mi} without time-zone shifts for plain dates */
function parts(v) {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate(), hh: v.getHours(), mi: v.getMinutes() };
  const s = String(v ?? '');
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (iso && !/Z|[+-]\d\d:?\d\d$/.test(s)) return { y: +iso[1], m: +iso[2], d: +iso[3], hh: iso[4] != null ? +iso[4] : null, mi: iso[5] != null ? +iso[5] : null };
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : parts(dt);
}
/** a date in the locale's date_format (DD/MM/YYYY, DD.MM.YYYY ...); before any choice the app's own DD-MM-YYYY */
function formatDate(v, fmt) {
  const p = parts(v);
  if (!p) return v == null ? '' : String(v);
  const f = format();
  const pattern = fmt || (f ? f.date_format || 'DD/MM/YYYY' : 'DD-MM-YYYY');
  return pattern.replace(/YYYY|YY|DD|MM/g, (k) => (k === 'YYYY' ? String(p.y) : k === 'YY' ? String(p.y).slice(-2) : k === 'DD' ? pad(p.d) : pad(p.m)));
}
/** date and time (e.g. "saved at") */
function formatDateTime(v) {
  const p = parts(v);
  if (!p) return v == null ? '' : String(v);
  return formatDate(v) + (p.hh != null ? ' ' + pad(p.hh) + ':' + pad(p.mi) : '');
}

/**
 * Text the server already formatted (RDL layout cells, in the app's own format: 1,23,456.78 · ₹ · 05-04-2026)
 * shown in the picked locale. numeric: the cell holds a number. Nothing changes before a language is picked.
 */
function localizeText(text, numeric) {
  const f = format();
  if (!f || text == null || text === '') return text;
  let s = String(text);
  if (numeric) {
    s = s.replace(/\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+\.\d+|\d{4,}/g, (m) => {
      const [i, d] = m.replace(/,/g, '').split('.');
      const grouped = /,/.test(m) ? groupInt(i, f) : i;
      return grouped + (d != null ? (f.decimal_sep || '.') + d : '');
    });
    if (s.includes('₹') && f.currency_symbol !== '₹') {
      s = s.replace(/₹\s?/, '').trim();
      s = f.currency_position === 'suffix' ? s + ' ' + f.currency_symbol : f.currency_symbol + s;
    }
    return s;
  }
  // text with figures inside ("Bills : 78 /Avg/Bill : 23,816.64"): grouped or decimal numbers, and DD-MM-YYYY dates
  s = s.replace(/\b(\d{2})-(\d{2})-(\d{4})\b/g, (m, d, mo, y) => formatDate(`${y}-${mo}-${d}`));
  return s.replace(/(?<![\d.,])(?:\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+\.\d{1,4})(?![\d.])/g, (m) => {
    const [i, d] = m.replace(/,/g, '').split('.');
    return (/,/.test(m) ? groupInt(i, f) : i) + (d != null ? (f.decimal_sep || '.') + d : '');
  });
}

// ---------------------------------------------------------------------------------------------- public API
async function init(opts = {}) {
  state.apiBase = opts.apiBase || state.apiBase || '';
  if (opts.cacheTTLms) state.ttl = opts.cacheTTLms;
  if (typeof opts.onChange === 'function') subs.add(opts.onChange);
  await fetchLocales();
  let saved = null;
  try { saved = sessionStorage.getItem(SS); } catch { /* private mode */ }
  if (saved && state.locales.some((l) => l.code === saved)) await setLang(saved, { keep: true });
  state.ready = true;
  applyDirection();
  emit();
}

/** ON DEMAND: the user picked a language */
async function setLang(code, { keep } = {}) {
  if (!code || !state.locales.some((l) => l.code === code)) return;
  try { if (!keep) sessionStorage.setItem(SS, code); } catch { /* private mode */ }
  await Promise.all([fetchDict(code), fetchFormats()]);
  state.lang = code; state.active = true;
  applyDirection();
  emit();
}

/** back to the app's own texts and formats */
function reset() {
  try { sessionStorage.removeItem(SS); } catch { /* private mode */ }
  state.active = false; state.lang = DEFAULT_LANG; state.flat = {}; state.byControl = {};
  applyDirection();
  emit();
}

async function refresh() {
  await fetchFormats(true);
  if (state.active) await fetchDict(state.lang, true);
  emit();
}

const ManchalaI18n = {
  init, t, tc, tx, label,
  setLang, reset, refresh,
  currentLang: () => state.lang,
  isActive: () => state.active,
  isRtl: () => state.active && !!state.locales.find((l) => l.code === state.lang)?.rtl,
  locales: () => state.locales.slice(),
  isReady: () => state.ready,
  version: () => state.version,
  subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  formatNumber, formatCurrency, formatDate, formatDateTime, format,
  fixedAbs, currency, defaultDecimals, localizeText,
};
export default ManchalaI18n;

// short names for the app's own components
export const tr = (key, fallback, vars) => t('ui.' + key, fallback, vars);
export const trLabel = label;
export { fixedAbs, currency, defaultDecimals, formatNumber, formatCurrency, formatDate, formatDateTime, localizeText };

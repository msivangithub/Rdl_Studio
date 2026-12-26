// Number formats from the report: 0.00;(0.00) and 0.00%, Indian digit grouping, "Rs" — until the user picks a
// language (v2.7.0): then the locale's separators, decimal places, currency symbol / position and date format.
import React from 'react';
import { fixedAbs, currency, defaultDecimals, formatDate } from './i18n.js';

/** two-decimal figures (the locale's decimal places once a language is picked); nf.format(v) as before */
export const nf = { format: (v) => { const n = Number(v); const s = fixedAbs(n, defaultDecimals()); return (n < 0 && /[1-9]/.test(s) ? '-' : '') + s; } };
/** whole numbers (counts, quantities) */
export const int = (v) => { const n = Math.round(Number(v) || 0); return (n < 0 ? '-' : '') + fixedAbs(n, 0); };
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
/** 'YYYY-MM-DD' on screen: DD-MM-YYYY, or the picked locale's date format */
export const dmy = (s) => (s ? formatDate(s) : '');
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const num = (v) => (v < 0 ? <span className="neg">({nf.format(-v)})</span> : nf.format(v));
export const pct = (v) => (isFinite(v) ? (v < 0 ? <span className="neg">{nf.format(v * 100)}%</span> : nf.format(v * 100) + '%') : '');
export const lakh = (v) => nf.format(v / 1e5);
export const inr = (v) => (v < 0 ? <span className="neg">−{currency(nf.format(Math.abs(v)))}</span> : currency(nf.format(Math.abs(v))));
export const fmtF = (t, v) => (v == null || (typeof v === 'number' && !isFinite(v)) ? '—'
  : t === 'inr' ? inr(v) : t === 'pct' ? pct(v) : t === 'n' ? int(v)
  : t === 'n2' ? nf.format(v) : t === 'x' ? nf.format(v) + '×' : String(v));

/**
 * Report Designer format strings, as in SSRS: #,##0.00 · 0 · 0.0% · N2 · P1 · C2 · F3 · D. Negative numbers keep the
 * report's (1,234.00) style. Unknown formats fall back to two decimals. The decimals come from the format; the
 * separators and the currency from the picked locale.
 */
export function fmtNet(format, v) {
  if (v == null || v === '' || (typeof v === 'number' && !isFinite(v))) return '—';
  const n = Number(v);
  if (!format || Number.isNaN(n)) return typeof v === 'number' ? num(v) : String(v);
  const f = String(format).trim();
  let dec = 2, group = true, percent = false, cur = false;
  const std = f.match(/^([NnPpCcFfDd])(\d{0,2})$/);
  if (std) {
    const k = std[1].toUpperCase(), d = std[2] === '' ? (k === 'D' ? 0 : 2) : Number(std[2]);
    dec = d; group = k !== 'F' && k !== 'D'; percent = k === 'P'; cur = k === 'C';
  } else {
    const body = f.split(';')[0];
    const m = body.match(/\.([0#]+)/);
    dec = m ? m[1].length : 0;
    group = body.includes(',');
    percent = body.includes('%');
  }
  const x = percent ? n * 100 : n;
  const s = fixedAbs(x, dec, group) + (percent ? '%' : '');
  const shown = cur ? currency(s) : s;
  return x < 0 ? <span className="neg">({shown})</span> : shown;
}

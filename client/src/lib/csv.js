// "Use your own data": CSV export of DataSet1 -> rows.
import { pad } from './format.jsx';

export function parseCSV(t) {
  const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); out.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

export function normDate(s) {
  s = (s || '').trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) return m[3] + '-' + pad(m[2]) + '-' + pad(m[1]);
  return '';
}

/** returns { rows } or { error } */
export function rowsFromCSV(text) {
  const rs = parseCSV(text);
  if (rs.length < 2) return { error: 'Nothing to load: paste a header row and at least one data row.' };
  const h = rs[0].map((x) => x.trim().toLowerCase().replace(/[^a-z]/g, '')); const ix = (n) => h.indexOf(n.toLowerCase());
  const miss = ['SiteName', 'InvTotal'].filter((n) => ix(n) < 0);
  if (miss.length) return { error: 'Missing columns: ' + miss.join(', ') };
  const txt = ['SiteName', 'Division', 'Department', 'CategoryName', 'BrandName', 'Design', 'Supplier', 'SmName', 'SchemeName', 'SalesTime', 'LDiscType'];
  const nums = ['LDiscAmt', 'SalesQty', 'InvTotal', 'PurRate', 'GrossProfit', 'GstAmt'];
  const rows = rs.slice(1).map((r) => {
    const o = { Date: normDate(r[ix('Date')]) };
    for (const k of txt) o[k] = ix(k) < 0 ? 'NA' : (r[ix(k)] || '').trim() || 'NA';
    for (const k of nums) o[k] = parseFloat(r[ix(k)]) || 0;
    if (ix('GrossProfit') < 0) o.GrossProfit = o.InvTotal - o.PurRate;
    if (o.LDiscType === 'NA' || !o.LDiscAmt) o.LDiscType = 'None';
    else if (o.LDiscType === 'P') o.LDiscType = '%'; else if (o.LDiscType === 'A') o.LDiscType = 'Amt';
    return o;
  });
  return { rows };
}

/** rows (arrays) -> CSV text; quotes fields that need it */
export function toCsv(rows) {
  const q = (v) => { const s = v == null ? '' : typeof v === 'object' ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return rows.map((r) => r.map(q).join(',')).join('\r\n');
}

/** save text as a file */
export function download(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

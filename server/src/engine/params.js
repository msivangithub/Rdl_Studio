// Parameter types for report definitions. Every value reaches SQL Server as a bound parameter, never as text.
import { sql } from '../db.js';

const isIso = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

export const TYPES = {
  date: { parse: (v) => { if (!isIso(v)) throw new Error('must be yyyy-mm-dd'); return v; }, sqlType: sql.Date },
  string: { parse: (v) => String(v), sqlType: sql.NVarChar(4000) },
  int: { parse: (v) => { const n = Number(v); if (!Number.isInteger(n)) throw new Error('must be a whole number'); return n; }, sqlType: sql.Int },
  float: { parse: (v) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('must be a number'); return n; }, sqlType: sql.Float },
  bool: { parse: (v) => { const s = String(v).toLowerCase(); if (!['true', 'false', '1', '0'].includes(s)) throw new Error('must be true or false'); return s === 'true' || s === '1'; }, sqlType: sql.Bit },
  // multi-value: "a,b,c"; empty or "All" = all
  list: { parse: (v) => String(v ?? '').split(',').map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== 'all'), sqlType: sql.NVarChar(100) },
};
// a multi-value parameter's items keep the RDL data type (Integer / Float / DateTime / Boolean)
const ITEM = { Integer: 'int', Float: 'float', DateTime: 'date', Boolean: 'bool' };
// SQL Server splits the list on commas (dbo.fnSplit), like SSRS JOIN(Parameters!X.Value, ",")
const checkItems = (def, items) => {
  const t = ITEM[def.dataType];
  for (const x of items) {
    if (t) TYPES[t].parse(x);
    if (x.length > 4000) throw new Error('has a value that is too long');
  }
  return items;
};

/** Validate query-string values against a report's params definition. */
export function parseParams(defs, query) {
  const out = {}, errors = [];
  for (const [name, def] of Object.entries(defs || {})) {
    const raw = query[name];
    if (raw == null || raw === '') {
      if (def.required) errors.push(`${name} is required`);
      out[name] = def.type === 'list' ? [] : (def.default ?? null);
      continue;
    }
    try { out[name] = def.type === 'list' ? checkItems(def, TYPES.list.parse(raw)) : (TYPES[def.type] || TYPES.string).parse(raw); } catch (e) { errors.push(`${name} ${e.message}`); }
  }
  for (const [name, def] of Object.entries(defs || {})) {
    if (def.notAfter && out[name] && out[def.notAfter] && out[name] > out[def.notAfter]) errors.push(`${name} must not be after ${def.notAfter}`);
  }
  if (errors.length) throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  return out;
}

/** Default binding: every param under its own name (lists joined with commas, like SSRS JOIN()). */
export function defaultBind(defs, p) {
  const bind = {};
  for (const [name, def] of Object.entries(defs || {})) {
    const v = p[name];
    bind[name] = def.type === 'list' ? [sql.NVarChar(sql.MAX), v.length ? v.join(',') : 'All'] : [(TYPES[def.type] || TYPES.string).sqlType, v];
  }
  return bind;
}

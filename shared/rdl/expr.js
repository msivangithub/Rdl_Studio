// SSRS (VB.NET) expression subset: parse once, evaluate per cell. Shared by the server (renders converted
// reports) and the browser. Covers what report designers use in practice:
//   Fields!X.Value, Parameters!X.Value/.Label/.Count, Globals!..., User!..., ReportItems!X.Value
//   aggregates Sum Count CountDistinct CountRows Avg Min Max First Last StDev Var, with a scope name
//   RowNumber, RunningValue, Previous, IIF, Switch, Choose, IsNothing, Format/FormatNumber/FormatPercent/
//   FormatCurrency/FormatDateTime, CStr CInt CDbl CDec CDate CBool, string, maths and date functions,
//   operators & + - * / \ Mod ^ = <> < > <= >= Like And Or Not AndAlso OrElse Xor, Nothing True False.
// Unknown functions (custom Code.*) give Nothing and are reported in `warnings`.

const KW = new Set(['and', 'or', 'not', 'andalso', 'orelse', 'xor', 'mod', 'like', 'is', 'isnot']);

function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c) || c === '_' && /\s/.test(s[i + 1] || '')) { i++; continue; }
    if (c === '"') {
      let j = i + 1, v = '';
      for (;;) {
        if (j >= s.length) break;
        if (s[j] === '"') { if (s[j + 1] === '"') { v += '"'; j += 2; continue; } j++; break; }
        v += s[j++];
      }
      out.push({ t: 'str', v }); i = j; continue;
    }
    if (c === '#' && /^#[\d/:\s-]+(AM|PM)?#/i.test(s.slice(i))) { const m = s.slice(i).match(/^#([^#]+)#/); out.push({ t: 'date', v: m[1] }); i += m[0].length; continue; }
    const num = s.slice(i).match(/^(\d+\.?\d*(E[+-]?\d+)?|\.\d+)[DFRIL@!#]?/i);
    if (num && !/[A-Za-z_]/.test(s[i - 1] || '')) { out.push({ t: 'num', v: parseFloat(num[1]) }); i += num[0].length; continue; }
    const id = s.slice(i).match(/^\[?[A-Za-z_][\w]*\]?/);
    if (id) {
      const w = id[0].replace(/^\[|\]$/g, '');
      if (KW.has(w.toLowerCase())) out.push({ t: 'op', v: w.toLowerCase() });
      else out.push({ t: 'id', v: w });
      i += id[0].length; continue;
    }
    const two = s.slice(i, i + 2);
    if (['<>', '<=', '>=', '&='].includes(two)) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('&+-*/\\^=<>(),.!'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === ':' ) { i++; continue; }
    throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

const BIN = { orelse: 1, or: 1, xor: 1, andalso: 2, and: 2, '=': 4, '<>': 4, '<': 4, '>': 4, '<=': 4, '>=': 4, like: 4, is: 4, isnot: 4, '&': 5, '+': 6, '-': 6, mod: 7, '\\': 8, '*': 9, '/': 9, '^': 11 };

function parse(tokens) {
  let p = 0;
  const peek = () => tokens[p], next = () => tokens[p++];
  const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;
  const expect = (v) => { if (!isOp(v)) throw new Error(`Expected "${v}"`); p++; };
  function args() {
    const a = [];
    expect('(');
    if (isOp(')')) { p++; return a; }
    for (;;) { a.push(expr(0)); if (isOp(',')) { p++; continue; } expect(')'); return a; }
  }
  function primary() {
    const t = next();
    if (!t) throw new Error('Unexpected end');
    if (t.t === 'num') return { k: 'lit', v: t.v };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'date') return { k: 'lit', v: new Date(t.v) };
    if (t.t === 'op' && t.v === '(') { const e = expr(0); expect(')'); return postfix(e); }
    if (t.t === 'op' && (t.v === '-' || t.v === '+')) { const e = expr(10); return t.v === '-' ? { k: 'neg', e } : e; }
    if (t.t === 'op' && t.v === 'not') return { k: 'not', e: expr(3) };
    if (t.t === 'id') {
      const w = t.v, lw = w.toLowerCase();
      if (lw === 'nothing') return { k: 'lit', v: null };
      if (lw === 'true') return { k: 'lit', v: true };
      if (lw === 'false') return { k: 'lit', v: false };
      if (isOp('!')) { // Fields!X.Value, Parameters!X.Label, Globals!X, ReportItems!X.Value
        p++;
        const name = next();
        if (!name || name.t !== 'id') throw new Error(`Bad ${w}! reference`);
        let prop = '';
        if (isOp('.') && tokens[p + 1]?.t === 'id') { p++; prop = next().v; }
        return postfix({ k: 'coll', c: lw, n: name.v, prop: prop.toLowerCase() });
      }
      let node;
      if (isOp('(')) node = { k: 'call', f: lw, a: args() };
      else node = { k: 'name', n: w };
      return postfix(node);
    }
    throw new Error(`Unexpected "${t.v}"`);
  }
  function postfix(node) {
    for (;;) {
      if (isOp('.') && tokens[p + 1]?.t === 'id') {
        p++;
        const m = next().v.toLowerCase();
        if (node.k === 'name' && node.n.toLowerCase() === 'code') { node = { k: 'code', f: m, a: isOp('(') ? args() : [] }; continue; }
        if (node.k === 'name') { node = { k: 'call', f: node.n.toLowerCase() + '.' + m, a: isOp('(') ? args() : [] }; continue; }
        node = { k: 'meth', o: node, m, a: isOp('(') ? args() : [] };
        continue;
      }
      if (isOp('(') && node.k === 'meth') { node.a = args(); continue; }
      return node;
    }
  }
  function expr(min) {
    let left = primary();
    for (;;) {
      const t = peek();
      if (!t || t.t !== 'op' || !(t.v in BIN)) return left;
      const pr = BIN[t.v];
      if (pr < min) return left;
      p++;
      const right = expr(t.v === '^' ? pr : pr + 1);
      left = { k: 'bin', op: t.v, l: left, r: right };
    }
  }
  const e = expr(0);
  if (p < tokens.length) throw new Error(`Unexpected "${tokens[p].v}"`);
  return e;
}

const cache = new Map();
/** Parse an RDL value: "=expr" is an expression, anything else a constant string. */
export function compile(src) {
  if (src == null) return { k: 'lit', v: null };
  const s = String(src);
  if (!s.startsWith('=')) return { k: 'lit', v: s };
  if (cache.has(s)) return cache.get(s);
  let node;
  try { node = parse(tokenize(s.slice(1))); }
  catch (e) { node = { k: 'err', msg: `${e.message} in ${s.slice(0, 120)}` }; }
  if (cache.size > 5000) cache.clear();
  cache.set(s, node);
  return node;
}

/** Every Fields!X referenced, and how: in Sum() only, or elsewhere. */
export function fieldUse(src, out = new Map()) {
  const node = compile(src);
  const walk = (n, inSum) => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'coll' && n.c === 'fields') { const u = out.get(n.n) || { sum: 0, other: 0 }; inSum ? u.sum++ : u.other++; out.set(n.n, u); return; }
    if (n.k === 'call' && n.f === 'sum' && n.a[0]?.k === 'coll' && n.a[0].c === 'fields') { walk(n.a[0], true); for (const x of n.a.slice(1)) walk(x, false); return; }
    // rows pre-summed in SQL still give the right Count/CountRows (weights), First/Last/Min/Max/CountDistinct
    // of grouped fields; anything else needs the rows as they are
    if (n.k === 'call' && ['avg', 'stdev', 'stdevp', 'var', 'varp', 'runningvalue', 'previous', 'rownumber', 'aggregate'].includes(n.f)) out.set('\u0000raw', { sum: 0, other: 1 });
    for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach((x) => walk(x, inSum)); else if (v && typeof v === 'object') walk(v, inSum);
  };
  walk(node, false);
  return out;
}

// ---------------------------------------------------------------------------------------------- values
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
export function toNum(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? -1 : 0;
  if (v instanceof Date) return v.getTime();
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isNaN(n) ? 0 : n;
}
const numLike = (v) => isNum(v) || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)));
const toStr = (v) => (v == null ? '' : v instanceof Date ? fmtDate(v, 'G') : typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v));
const truthy = (v) => (typeof v === 'string' ? v.toLowerCase() === 'true' || (numLike(v) && Number(v) !== 0) : !!v);
export function toDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return v;
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** order used by sorting and Min/Max: numbers as numbers, dates as dates, text case-insensitive, Nothing first */
export function compare(a, b) {
  if (a == null || a === '') return b == null || b === '' ? 0 : -1;
  if (b == null || b === '') return 1;
  if (numLike(a) && numLike(b)) return Number(a) - Number(b);
  if (a instanceof Date || b instanceof Date) return (toDate(a)?.getTime() || 0) - (toDate(b)?.getTime() || 0);
  return String(a).localeCompare(String(b), 'en', { sensitivity: 'base' });
}
const eq = (a, b) => (a == null && b == null) || (a != null && b != null && (numLike(a) && numLike(b) ? Number(a) === Number(b) : String(a).toLowerCase() === String(b).toLowerCase()));

// ---------------------------------------------------------------------------------------------- formats
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n, w = 2) => String(n).padStart(w, '0');
/** group digits the Indian way (12,34,567) or the western way */
function group(intStr, indian) {
  if (!indian) return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (intStr.length <= 3) return intStr;
  const last = intStr.slice(-3), rest = intStr.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last;
}
export const FMT = { indian: true, currency: '₹' };
function fixed(n, d, grouping) {
  const s = Math.abs(n).toFixed(d);
  const [i, f] = s.split('.');
  return (grouping ? group(i, FMT.indian) : i) + (f ? '.' + f : '');
}
function customNumber(n, fmt) {
  const parts = []; // split on ; outside quotes
  let cur = '', q = '';
  for (const ch of fmt) { if (q) { cur += ch; if (ch === q) q = ''; } else if (ch === '"' || ch === "'") { q = ch; cur += ch; } else if (ch === ';') { parts.push(cur); cur = ''; } else cur += ch; }
  parts.push(cur);
  let sec = parts[0], neg = false;
  if (n < 0 && parts.length > 1 && parts[1] !== '') { sec = parts[1]; neg = true; }
  else if (n === 0 && parts.length > 2) sec = parts[2];
  let v = Math.abs(n);
  const lit = sec.replace(/"[^"]*"|'[^']*'|\\./g, '');
  if (/%/.test(lit)) v *= 100;
  if (/‰/.test(lit)) v *= 1000;
  const numPart = (lit.match(/[#0,.]+/) || [''])[0];
  const dot = numPart.indexOf('.');
  const intPat = dot >= 0 ? numPart.slice(0, dot) : numPart;
  const dec = dot >= 0 ? (numPart.slice(dot + 1).match(/[0#]/g) || []).length : 0;
  const minDec = dot >= 0 ? (numPart.slice(dot + 1).match(/0/g) || []).length : 0;
  const scale = (intPat.match(/,+$/) || [''])[0].length; // trailing commas divide by 1000
  v /= 1000 ** scale;
  const grouping = /,[#0]/.test(intPat);
  let s = v.toFixed(dec);
  if (dec > minDec) s = s.replace(new RegExp(`0{1,${dec - minDec}}$`), '').replace(/\.$/, '');
  let [ip, fp] = s.split('.');
  const minInt = (intPat.match(/0/g) || []).length;
  if (ip === '0' && minInt === 0) ip = '';
  ip = ip.padStart(minInt, '0');
  const body = (grouping ? group(ip, FMT.indian) : ip) + (fp ? '.' + fp : '');
  let done = false, out = '';
  for (let i = 0; i < sec.length; i++) {
    const ch = sec[i];
    if (ch === '"' || ch === "'") { const j = sec.indexOf(ch, i + 1); out += sec.slice(i + 1, j < 0 ? sec.length : j); i = j < 0 ? sec.length : j; continue; }
    if (ch === '\\') { out += sec[++i] || ''; continue; }
    if ('#0,.'.includes(ch)) { if (!done) { out += body; done = true; } continue; }
    out += ch;
  }
  return (n < 0 && !neg && Math.abs(n) >= 0.5 * 10 ** -dec ? '-' : '') + out;
}
export function fmtNumber(v, f) {
  const n = toNum(v);
  const m = String(f).match(/^([CDEFGNPRX])(\d*)$/i);
  if (m) {
    const k = m[1].toUpperCase(), d = m[2] === '' ? null : +m[2];
    const sign = n < 0 ? '-' : '';
    switch (k) {
      case 'N': return sign + fixed(n, d ?? 2, true);
      case 'F': return sign + fixed(n, d ?? 2, false);
      case 'C': return sign + FMT.currency + fixed(n, d ?? 2, true);
      case 'P': return sign + fixed(n * 100, d ?? 2, true) + '%';
      case 'D': return sign + String(Math.round(Math.abs(n))).padStart(d || 0, '0');
      case 'E': return n.toExponential(d ?? 6).toUpperCase();
      case 'X': return Math.round(n).toString(16).toUpperCase().padStart(d || 0, '0');
      default: return String(Math.round(n * 1e10) / 1e10);
    }
  }
  return customNumber(n, f);
}
export function fmtDate(d, f) {
  if (!(d instanceof Date)) d = toDate(d);
  if (!d) return '';
  const Y = d.getUTCFullYear(), M = d.getUTCMonth(), D = d.getUTCDate(), h = d.getUTCHours(), mi = d.getUTCMinutes(), s = d.getUTCSeconds(), wd = d.getUTCDay();
  const std = { d: 'dd-MM-yyyy', D: 'dddd, dd MMMM yyyy', t: 'hh:mm tt', T: 'hh:mm:ss tt', g: 'dd-MM-yyyy hh:mm tt', G: 'dd-MM-yyyy hh:mm:ss tt', f: 'dddd, dd MMMM yyyy hh:mm tt', F: 'dddd, dd MMMM yyyy hh:mm:ss tt', M: 'dd MMMM', m: 'dd MMMM', Y: 'MMMM yyyy', y: 'MMMM yyyy', s: "yyyy-MM-dd'T'HH:mm:ss" };
  const pat = std[f] || f || 'G';
  const h12 = h % 12 || 12;
  return pat.replace(/'([^']*)'|"([^"]*)"|yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|HH|H|hh|h|mm|m|ss|s|tt|t|fff/g, (t, a, b) => {
    if (a != null) return a; if (b != null) return b;
    switch (t) {
      case 'yyyy': return String(Y); case 'yy': return pad(Y % 100);
      case 'MMMM': return MON[M]; case 'MMM': return MON[M].slice(0, 3); case 'MM': return pad(M + 1); case 'M': return String(M + 1);
      case 'dddd': return DAY[wd]; case 'ddd': return DAY[wd].slice(0, 3); case 'dd': return pad(D); case 'd': return String(D);
      case 'HH': return pad(h); case 'H': return String(h); case 'hh': return pad(h12); case 'h': return String(h12);
      case 'mm': return pad(mi); case 'm': return String(mi); case 'ss': return pad(s); case 's': return String(s);
      case 'tt': return h < 12 ? 'AM' : 'PM'; case 't': return h < 12 ? 'A' : 'P'; case 'fff': return pad(d.getUTCMilliseconds(), 3);
      default: return t;
    }
  });
}
/** a value as text with an RDL Format (empty format = plain) */
export function formatValue(v, f) {
  if (v == null) return '';
  if (f && f.startsWith('=')) f = '';
  if (v instanceof Date) return fmtDate(v, f || 'G');
  if (f && (isNum(v) || (typeof v === 'string' && numLike(v) && !/[dMyHhms]/.test(f.replace(/"[^"]*"/g, ''))))) return fmtNumber(Number(v), f);
  if (f && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return fmtDate(toDate(v), f);
  if (isNum(v)) return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
  return toStr(v);
}

// ---------------------------------------------------------------------------------------------- evaluation
const AGG = new Set(['sum', 'count', 'countdistinct', 'countrows', 'avg', 'min', 'max', 'first', 'last', 'stdev', 'stdevp', 'var', 'varp', 'aggregate', 'runningvalue', 'rownumber', 'previous']);

/**
 * ctx: { row, rows, scopes: {name: rows}, params: {name: {value, label, multi}}, globals, user, items (ReportItems), weight, warn(msg) }
 *   rows: the rows of the current scope (cell / group instance); row: the current row (first of rows by default)
 *   weight: column holding how many source rows one row stands for (rows pre-summed in SQL)
 */
export function evaluate(node, ctx) {
  if (typeof node === 'string' || node == null) node = compile(node);
  return ev(node, ctx);
}

function scopeRows(ctx, name) {
  if (name == null) return ctx.rows || [];
  const s = ctx.scopes?.[name] ?? ctx.scopes?.[Object.keys(ctx.scopes || {}).find((k) => k.toLowerCase() === String(name).toLowerCase())];
  if (s) return s;
  ctx.warn?.(`Unknown scope "${name}"`);
  return ctx.rows || [];
}

function agg(f, a, ctx) {
  if (f === 'rownumber') return (ctx.rowNumber ?? 0) + 1;
  if (f === 'previous') return null;
  const scopeArg = f === 'countrows' ? a[0] : f === 'runningvalue' ? a[2] : a[1];
  const scopeName = scopeArg ? ev(scopeArg, ctx) : undefined;
  const rows = scopeRows(ctx, scopeName);
  const W = ctx.weight;
  const wOf = (r) => (W ? toNum(r[W]) || 0 : 1);
  if (f === 'countrows') return rows.reduce((t, r) => t + wOf(r), 0);
  let fn = f, inner = a[0];
  if (f === 'runningvalue') { fn = String(ev(a[1], ctx) || 'sum').toLowerCase(); }
  const sub = { ...ctx };
  const vals = [];
  for (const r of rows) { sub.row = r; sub.rows = [r]; vals.push(ev(inner, sub)); }
  const present = vals.map((v, i) => [v, rows[i]]).filter(([v]) => v != null && v !== '');
  switch (fn) {
    case 'sum': return rows.length ? present.reduce((t, [v]) => t + toNum(v), 0) : null;
    case 'count': return present.reduce((t, [, r]) => t + wOf(r), 0);
    case 'countdistinct': return new Set(present.map(([v]) => String(v).toLowerCase())).size;
    case 'avg': { const n = present.reduce((t, [, r]) => t + wOf(r), 0); return n ? present.reduce((t, [v]) => t + toNum(v), 0) / n : null; }
    case 'min': return present.length ? present.map(([v]) => v).reduce((m, v) => (compare(v, m) < 0 ? v : m)) : null;
    case 'max': return present.length ? present.map(([v]) => v).reduce((m, v) => (compare(v, m) > 0 ? v : m)) : null;
    case 'first': return vals.length ? vals[0] : null;
    case 'last': return vals.length ? vals[vals.length - 1] : null;
    case 'stdev': case 'stdevp': case 'var': case 'varp': {
      const xs = present.map(([v]) => toNum(v)), n = xs.length;
      if (n < (fn.endsWith('p') ? 1 : 2)) return null;
      const m = xs.reduce((t, x) => t + x, 0) / n, ss = xs.reduce((t, x) => t + (x - m) ** 2, 0) / (fn.endsWith('p') ? n : n - 1);
      return fn.startsWith('stdev') ? Math.sqrt(ss) : ss;
    }
    default: return null;
  }
}

/** what SSRS prints as #Error (and exports to Excel as #VALUE!) */
export class ExprError extends Error {}
/** does this part of an expression read a System.Decimal field? (.NET decimals raise an error on x / 0; doubles give Infinity / NaN) */
function readsDecimal(n, dec) {
  if (!n || typeof n !== 'object') return false;
  if (n.k === 'coll') return n.c === 'fields' && dec.has(n.n.toLowerCase());
  return Object.values(n).some((v) => (Array.isArray(v) ? v.some((x) => readsDecimal(x, dec)) : readsDecimal(v, dec)));
}

function binop(op, l, r, strict = false) {
  switch (op) {
    case '&': return toStr(l) + toStr(r);
    case '+':
      if (typeof l === 'string' && typeof r === 'string' && !(numLike(l) && numLike(r))) return l + r;
      if ((typeof l === 'string' && !numLike(l) && l !== '') || (typeof r === 'string' && !numLike(r) && r !== '')) return toStr(l) + toStr(r);
      return toNum(l) + toNum(r);
    case '-': return toNum(l) - toNum(r);
    case '*': return toNum(l) * toNum(r);
    case '/': { const d = toNum(r); if (d === 0 && strict) throw new ExprError('Attempted to divide by zero'); return d === 0 ? (toNum(l) === 0 ? NaN : (toNum(l) > 0 ? Infinity : -Infinity)) : toNum(l) / d; }
    case '\\': { const d = toNum(r); return d === 0 ? NaN : Math.trunc(toNum(l) / d); }
    case 'mod': return toNum(l) % toNum(r);
    case '^': return toNum(l) ** toNum(r);
    case '=': return eq(l, r);
    case '<>': return !eq(l, r);
    case '<': return compare(l, r) < 0;
    case '>': return compare(l, r) > 0;
    case '<=': return compare(l, r) <= 0;
    case '>=': return compare(l, r) >= 0;
    case 'is': return l === r || (l == null && r == null);
    case 'isnot': return !(l === r || (l == null && r == null));
    case 'like': return new RegExp('^' + toStr(r).replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/#/g, '\\d') + '$', 'i').test(toStr(l));
    case 'and': case 'andalso': return truthy(l) && truthy(r);
    case 'or': case 'orelse': return truthy(l) || truthy(r);
    case 'xor': return truthy(l) !== truthy(r);
    default: return null;
  }
}

function ev(n, ctx) {
  switch (n.k) {
    case 'lit': return n.v;
    case 'err': ctx.warn?.(n.msg); return null;
    case 'neg': return -toNum(ev(n.e, ctx));
    case 'not': return !truthy(ev(n.e, ctx));
    case 'bin': {
      if (n.op === 'andalso') return truthy(ev(n.l, ctx)) && truthy(ev(n.r, ctx));
      if (n.op === 'orelse') return truthy(ev(n.l, ctx)) || truthy(ev(n.r, ctx));
      if (n.op === '/') {
        const r = ev(n.r, ctx);
        // only for a cell being printed (ctx.strict) and only with rows: an empty scope is Nothing / Nothing = NaN in SSRS
        const strict = !!(ctx.strict && ctx.decimals?.size && toNum(r) === 0 && r != null && ctx.rows?.length && readsDecimal(n.r, ctx.decimals));
        return binop('/', ev(n.l, ctx), r, strict);
      }
      return binop(n.op, ev(n.l, ctx), ev(n.r, ctx));
    }
    case 'coll': return coll(n, ctx);
    case 'name': {
      const w = n.n.toLowerCase();
      if (w === 'today') return today();
      if (w === 'now') return new Date();
      if (w === 'vbcrlf' || w === 'vbnewline' || w === 'environment.newline') return '\n';
      if (w === 'vbtab') return '\t';
      ctx.warn?.(`Unknown name ${n.n}`);
      return null;
    }
    case 'code': ctx.warn?.(`Custom code Code.${n.f} is not run in the app`); return null;
    case 'meth': return meth(ev(n.o, ctx), n.m, n.a.map((x) => ev(x, ctx)), ctx);
    case 'call': return call(n, ctx);
    default: return null;
  }
}

function coll(n, ctx) {
  switch (n.c) {
    case 'fields': {
      const r = ctx.row ?? (ctx.rows && ctx.rows[0]);
      if (!r) return null;
      if (n.prop === 'isMissing'.toLowerCase()) return !(n.n in r);
      const v = r[n.n];
      if (v !== undefined) return v;
      const k = Object.keys(r).find((x) => x.toLowerCase() === n.n.toLowerCase());
      if (k !== undefined) return r[k];
      // calculated field of the dataset (<Field><Value>=...</Value></Field>), worked out from the row's own columns
      const calc = ctx.calc?.get(n.n.toLowerCase());
      if (!calc || (ctx.calcDepth || 0) > 10) return null;
      return evaluate(calc, { ...ctx, row: r, rows: [r], calcDepth: (ctx.calcDepth || 0) + 1 });
    }
    case 'parameters': {
      const p = ctx.params?.[n.n] ?? ctx.params?.[Object.keys(ctx.params || {}).find((k) => k.toLowerCase() === n.n.toLowerCase())];
      if (!p) { ctx.warn?.(`Unknown parameter ${n.n}`); return null; }
      if (n.prop === 'label') return p.label;
      if (n.prop === 'count') return Array.isArray(p.value) ? p.value.length : 1;
      if (n.prop === 'ismultivalue') return !!p.multi;
      return p.value;
    }
    case 'globals': {
      const g = n.n.toLowerCase();
      if (g === 'executiontime') return ctx.globals?.executionTime || new Date();
      if (g === 'reportname') return ctx.globals?.reportName || '';
      if (g === 'pagenumber') return 1;
      if (g === 'totalpages' || g === 'overalltotalpages') return 1;
      if (g === 'overallpagenumber') return 1;
      if (g === 'reportfolder') return '';
      if (g === 'reportserverurl') return '';
      if (g === 'renderformat') return { name: 'HTML', isinteractive: true };
      return null;
    }
    case 'user': return n.n.toLowerCase() === 'userid' ? ctx.user?.id || '' : ctx.user?.language || 'en-IN';
    case 'reportitems': return ctx.items?.[n.n] ?? null;
    case 'variables': return ctx.variables?.[n.n] ?? null;
    default: return null;
  }
}

function today() { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); }

function meth(o, m, a) {
  switch (m) {
    case 'tostring': return a[0] != null ? formatValue(o, String(a[0])) : toStr(o);
    case 'toupper': return toStr(o).toUpperCase();
    case 'tolower': return toStr(o).toLowerCase();
    case 'trim': return toStr(o).trim();
    case 'length': return toStr(o).length;
    case 'substring': return toStr(o).substr(toNum(a[0]), a[1] == null ? undefined : toNum(a[1]));
    case 'replace': return toStr(o).split(toStr(a[0])).join(toStr(a[1]));
    case 'contains': return toStr(o).includes(toStr(a[0]));
    case 'startswith': return toStr(o).startsWith(toStr(a[0]));
    case 'endswith': return toStr(o).endsWith(toStr(a[0]));
    case 'indexof': return toStr(o).indexOf(toStr(a[0]));
    case 'value': return o;
    case 'year': return toDate(o)?.getUTCFullYear() ?? null;
    case 'month': return toDate(o) ? toDate(o).getUTCMonth() + 1 : null;
    case 'day': return toDate(o)?.getUTCDate() ?? null;
    case 'adddays': { const d = toDate(o); return d ? new Date(d.getTime() + toNum(a[0]) * 864e5) : null; }
    case 'date': { const d = toDate(o); return d ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) : null; }
    default: return null;
  }
}

function dateAdd(unit, n, d) {
  d = toDate(d); if (!d) return null;
  const x = new Date(d.getTime());
  switch (String(unit).toLowerCase()) {
    case 'yyyy': case 'year': x.setUTCFullYear(x.getUTCFullYear() + n); break;
    case 'q': case 'quarter': x.setUTCMonth(x.getUTCMonth() + 3 * n); break;
    case 'm': case 'month': x.setUTCMonth(x.getUTCMonth() + n); break;
    case 'ww': case 'weekofyear': x.setUTCDate(x.getUTCDate() + 7 * n); break;
    case 'h': case 'hour': x.setUTCHours(x.getUTCHours() + n); break;
    case 'n': case 'minute': x.setUTCMinutes(x.getUTCMinutes() + n); break;
    case 's': case 'second': x.setUTCSeconds(x.getUTCSeconds() + n); break;
    default: x.setUTCDate(x.getUTCDate() + n);
  }
  return x;
}

function datePart(unit, d) {
  d = toDate(d); if (!d) return null;
  switch (String(unit).toLowerCase()) {
    case 'yyyy': case 'year': return d.getUTCFullYear();
    case 'q': case 'quarter': return Math.floor(d.getUTCMonth() / 3) + 1;
    case 'm': case 'month': return d.getUTCMonth() + 1;
    case 'd': case 'day': return d.getUTCDate();
    case 'w': case 'weekday': return d.getUTCDay() + 1;
    case 'ww': case 'weekofyear': { const j = Date.UTC(d.getUTCFullYear(), 0, 1); const wd = new Date(j).getUTCDay(); return Math.floor((((d - j) / 864e5) + wd) / 7) + 1; }
    case 'y': case 'dayofyear': return Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
    case 'h': case 'hour': return d.getUTCHours();
    case 'n': case 'minute': return d.getUTCMinutes();
    case 's': case 'second': return d.getUTCSeconds();
    default: return null;
  }
}

function call(n, ctx) {
  const f = n.f;
  if (AGG.has(f)) return agg(f, n.a, ctx);
  if (f === 'iif') return truthy(ev(n.a[0], ctx)) ? ev(n.a[1], ctx) : ev(n.a[2], ctx);
  if (f === 'switch') { for (let i = 0; i + 1 < n.a.length; i += 2) if (truthy(ev(n.a[i], ctx))) return ev(n.a[i + 1], ctx); return null; }
  if (f === 'choose') { const i = toNum(ev(n.a[0], ctx)); return i >= 1 && i < n.a.length ? ev(n.a[i], ctx) : null; }
  const a = n.a.map((x) => ev(x, ctx));
  const s0 = toStr(a[0]);
  switch (f) {
    case 'isnothing': return a[0] == null;
    case 'isnumeric': return numLike(a[0]);
    case 'isdate': return toDate(a[0]) != null;
    case 'isdbnull': return a[0] == null;
    case 'cstr': case 'str': return toStr(a[0]);
    case 'cint': case 'clng': case 'cshort': case 'cbyte': return Math.round(toNum(a[0]));
    case 'cdbl': case 'cdec': case 'csng': case 'val': return toNum(a[0]);
    case 'cbool': return truthy(a[0]);
    case 'cdate': case 'datevalue': return toDate(a[0]);
    case 'int': case 'fix': return Math.trunc(toNum(a[0])) - (f === 'int' && toNum(a[0]) < 0 && !Number.isInteger(toNum(a[0])) ? 1 : 0);
    case 'format': return formatValue(a[0], a[1] == null ? '' : String(a[1]));
    case 'formatnumber': return a[0] == null ? '' : fmtNumber(a[0], 'N' + (a[1] == null ? 2 : toNum(a[1])));
    case 'formatpercent': return a[0] == null ? '' : fmtNumber(a[0], 'P' + (a[1] == null ? 2 : toNum(a[1])));
    case 'formatcurrency': return a[0] == null ? '' : fmtNumber(a[0], 'C' + (a[1] == null ? 2 : toNum(a[1])));
    case 'formatdatetime': return fmtDate(a[0], ['G', 'D', 'd', 'T', 't'][toNum(a[1])] || 'G');
    case 'len': return s0.length;
    case 'left': return s0.slice(0, toNum(a[1]));
    case 'right': return toNum(a[1]) ? s0.slice(-toNum(a[1])) : '';
    case 'mid': return s0.substr(toNum(a[1]) - 1, a[2] == null ? undefined : toNum(a[2]));
    case 'trim': return s0.trim();
    case 'ltrim': return s0.replace(/^\s+/, '');
    case 'rtrim': return s0.replace(/\s+$/, '');
    case 'ucase': return s0.toUpperCase();
    case 'lcase': return s0.toLowerCase();
    case 'replace': return s0.split(toStr(a[1])).join(toStr(a[2]));
    case 'instr': return a.length > 2 ? toStr(a[1]).indexOf(toStr(a[2]), toNum(a[0]) - 1) + 1 : s0.indexOf(toStr(a[1])) + 1;
    case 'space': return ' '.repeat(toNum(a[0]));
    case 'strreverse': return [...s0].reverse().join('');
    case 'join': return Array.isArray(a[0]) ? a[0].map(toStr).join(a[1] == null ? ' ' : toStr(a[1])) : s0;
    case 'split': return s0.split(a[1] == null ? ' ' : toStr(a[1]));
    case 'chr': case 'chrw': return String.fromCharCode(toNum(a[0]));
    case 'round': { const d = toNum(a[1] ?? 0), p = 10 ** d; return Math.round(toNum(a[0]) * p) / p; }
    case 'abs': case 'math.abs': return Math.abs(toNum(a[0]));
    case 'math.round': { const d = toNum(a[1] ?? 0), p = 10 ** d; return Math.round(toNum(a[0]) * p) / p; }
    case 'math.floor': case 'floor': return Math.floor(toNum(a[0]));
    case 'math.ceiling': case 'ceiling': return Math.ceil(toNum(a[0]));
    case 'math.max': return Math.max(toNum(a[0]), toNum(a[1]));
    case 'math.min': return Math.min(toNum(a[0]), toNum(a[1]));
    case 'sqrt': case 'math.sqrt': return Math.sqrt(toNum(a[0]));
    case 'sgn': case 'math.sign': return Math.sign(toNum(a[0]));
    case 'today': return today();
    case 'now': return new Date();
    case 'year': return datePart('yyyy', a[0]);
    case 'month': return datePart('m', a[0]);
    case 'day': return datePart('d', a[0]);
    case 'hour': return datePart('h', a[0]);
    case 'minute': return datePart('n', a[0]);
    case 'second': return datePart('s', a[0]);
    case 'weekday': return datePart('w', a[0]);
    case 'monthname': return a[0] == null ? '' : (a[1] ? MON[toNum(a[0]) - 1]?.slice(0, 3) : MON[toNum(a[0]) - 1]) || '';
    case 'weekdayname': return a[0] == null ? '' : (a[1] ? DAY[toNum(a[0]) - 1]?.slice(0, 3) : DAY[toNum(a[0]) - 1]) || '';
    case 'datepart': return datePart(a[0], a[1]);
    case 'dateadd': return dateAdd(a[0], toNum(a[1]), a[2]);
    case 'datediff': { const d1 = toDate(a[1]), d2 = toDate(a[2]); if (!d1 || !d2) return null; const ms = d2 - d1, u = String(a[0]).toLowerCase();
      if (u === 'yyyy' || u === 'year') return d2.getUTCFullYear() - d1.getUTCFullYear();
      if (u === 'm' || u === 'month') return (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12 + d2.getUTCMonth() - d1.getUTCMonth();
      if (u === 'h' || u === 'hour') return Math.floor(ms / 36e5); if (u === 'n' || u === 'minute') return Math.floor(ms / 6e4); if (u === 's' || u === 'second') return Math.floor(ms / 1e3);
      return Math.floor(ms / 864e5); }
    case 'dateserial': return new Date(Date.UTC(toNum(a[0]), toNum(a[1]) - 1, toNum(a[2])));
    case 'datestring': return fmtDate(new Date(), 'MM-dd-yyyy');
    case 'cdatetime': return toDate(a[0]);
    case 'lookup': case 'lookupset': case 'multilookup': ctx.warn?.(`${f}() is not supported yet`); return null;
    case 'inscope': return true;
    case 'level': return 0;
    default: ctx.warn?.(`Unknown function ${f}()`); return null;
  }
}

export const _test = { tokenize, parse };

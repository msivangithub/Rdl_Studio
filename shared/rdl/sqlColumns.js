// Reads the column list of the result set a dataset query returns (its last statement-level SELECT),
// so the temp table the app loads with INSERT … EXEC gets the columns in the SQL's real order.
// SSRS's <Fields> list can be in a different order, or miss columns; INSERT … EXEC is positional.

/** comments removed, string contents blanked: same length, safe to scan for keywords and brackets */
function mask(sql) {
  let out = '', i = 0;
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === '-' && n === '-') { while (i < sql.length && sql[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') { const e = sql.indexOf('*/', i + 2); const end = e < 0 ? sql.length : e + 2; out += sql.slice(i, end).replace(/[^\n]/g, ' '); i = end; continue; }
    if (c === "'") { let j = i + 1; while (j < sql.length) { if (sql[j] === "'" && sql[j + 1] === "'") j += 2; else if (sql[j] === "'") break; else j++; } out += "'" + ' '.repeat(Math.max(0, j - i - 1)) + (j < sql.length ? "'" : ''); i = j + 1; continue; }
    if (c === '[') { const e = sql.indexOf(']', i); const end = e < 0 ? sql.length : e + 1; out += '[' + sql.slice(i + 1, end - 1).replace(/[^\w]/g, '_') + (e < 0 ? '' : ']'); i = end; continue; }
    out += c; i++;
  }
  return out;
}

/** positions of depth-0 occurrences of a keyword */
function topLevel(m, word) {
  const re = new RegExp('\\b' + word + '\\b', 'gi'), out = [];
  let depth = 0, last = 0;
  for (let r; (r = re.exec(m));) {
    for (; last < r.index; last++) { if (m[last] === '(') depth++; else if (m[last] === ')') depth--; }
    if (depth === 0) out.push(r.index);
  }
  return out;
}

function splitTop(s) {
  const parts = []; let depth = 0, from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++; else if (s[i] === ')') depth--;
    else if (s[i] === ',' && depth === 0) { parts.push([from, i]); from = i + 1; }
  }
  parts.push([from, s.length]);
  return parts;
}

const unbr = (s) => s.replace(/^\[|\]$/g, '').replace(/]]/g, ']');

/** ['col', …] of the dataset's result, or null when it can't be read with confidence */
export function resultColumns(sql) {
  const m = mask(sql);
  const sels = topLevel(m, 'SELECT');
  const froms = topLevel(m, 'FROM');
  const intos = topLevel(m, 'INTO');
  const unions = topLevel(m, 'UNION');
  // statement-level SELECTs that return rows: not "SELECT @x = …", not "SELECT … INTO"
  const ok = sels.filter((p, k) => {
    const next = sels[k + 1] ?? m.length;
    const head = m.slice(p + 6).trimStart();
    if (/^@\w+\s*=/.test(head)) return false;
    const from = froms.find((f) => f > p && f < next);
    return !intos.some((x) => x > p && x < (from ?? next));
  });
  if (!ok.length) return null;
  let p = ok[ok.length - 1];
  // "SELECT … UNION ALL SELECT …": the names come from the first branch
  for (let k = sels.indexOf(p); k > 0 && unions.some((u) => u > sels[k - 1] && u < sels[k]); k--) p = sels[k - 1];
  const end = Math.min(froms.find((f) => f > p) ?? m.length, unions.find((u) => u > p) ?? m.length, sels.find((x) => x > p) ?? m.length);
  let list = m.slice(p + 6, end), off = p + 6;
  const lead = list.match(/^\s*(DISTINCT\s+|ALL\s+)?(TOP\s*(\(\s*\d+\s*\)|\d+)(\s+PERCENT)?(\s+WITH\s+TIES)?\s+)?/i)[0];
  list = list.slice(lead.length); off += lead.length;
  const cols = [];
  for (const [a, b] of splitTop(list)) {
    const item = list.slice(a, b).trim(), real = sql.slice(off + a, off + b).trim();
    let r;
    if ((r = item.match(/\bAS\s+(\[\w+\]|\w+|'\s*')\s*$/i))) {
      const ri = real.match(/\bAS\s+(\[[^\]]*(?:\]\][^\]]*)*\]|\w+|'[^']*')\s*$/i);
      cols.push(ri ? unbr(ri[1].replace(/^'|'$/g, '')) : null);
    } else if ((r = real.match(/^(\[[^\]]+\]|\w+)\s*=(?!=)/)) && !real.startsWith('@')) cols.push(unbr(r[1]));
    else if ((r = real.match(/(?:^|\.)(\[[^\]]+\]|\w+)\s*$/)) && /^[\w.\[\]\s]+$/.test(real) && !/^\d/.test(real)) cols.push(unbr(r[1]));
    else if ((r = real.match(/[\w\])']\s+(\[[^\]]+\]|[A-Za-z_]\w*)\s*$/)) && !/\b(END|AND|OR|NOT|NULL|ELSE|THEN|ASC|DESC)$/i.test(r[1])) cols.push(unbr(r[1]));
    else if (item === '*' || /\.\*$/.test(item)) return null;
    else cols.push(null);
  }
  return cols.length && cols.every((c) => c) ? cols : null;
}

/** every "expr AS alias" of every SELECT list in the SQL, at any depth: [{alias, expr}] */
export function selectItems(sql) {
  const m = mask(sql), depth = new Int32Array(m.length + 1);
  for (let i = 0, d = 0; i < m.length; i++) { if (m[i] === '(') d++; depth[i] = d; if (m[i] === ')') d--; }
  const out = [], kw = /\b(SELECT|FROM|INTO|UNION|WHERE|GROUP|ORDER)\b/gi, marks = [];
  for (let r; (r = kw.exec(m));) marks.push([r.index, r[1].toUpperCase()]);
  marks.forEach(([p, k], i) => {
    if (k !== 'SELECT') return;
    const d = depth[p];
    let end = m.length;
    for (let j = i + 1; j < marks.length; j++) if (depth[marks[j][0]] === d && marks[j][1] !== 'SELECT') { end = marks[j][0]; break; } else if (depth[marks[j][0]] === d && marks[j][1] === 'SELECT') { end = marks[j][0]; break; }
    for (let q = p + 6; q < end; q++) if (depth[q] < d || (m[q] === ')' && depth[q] === d && d > 0 && q > p + 6 && depth[q - 1] === d && false)) { end = q; break; }
    const body = m.slice(p + 6, end);
    for (const [a, b] of splitTop(body)) {
      const real = sql.slice(p + 6 + a, p + 6 + b).trim(), item = body.slice(a, b).trim();
      const r = item.match(/^(.*\S)\s+AS\s+(\[\w+\]|\w+)\s*$/is) || item.match(/^(\[\w+\]|\w+)\s*=\s*(.+)$/s);
      if (!r) continue;
      const asForm = /\bAS\s+(\[\w+\]|\w+)\s*$/i.test(item);
      const aliasM = asForm ? real.match(/\bAS\s+(\[[^\]]+\]|\w+)\s*$/i) : real.match(/^(\[[^\]]+\]|\w+)\s*=/);
      const alias = aliasM ? unbr(aliasM[1]) : '';
      const expr = (asForm ? r[1] : r[2]).trim(); // masked: comments and string contents blanked
      if (alias && !alias.startsWith('@')) out.push({ alias, expr });
    }
  });
  return out;
}

/** how the SQL computes a column: 'sum' (SUM / COUNT everywhere), 'max' (MAX / MIN), 'rownum', or '' */
export function columnKind(items, name) {
  const ex = items.filter((x) => x.alias.toLowerCase() === name.toLowerCase()).map((x) => x.expr.replace(/\s+/g, ' '))
    .filter((e) => !/^\(?\s*(-?\d+(\.\d+)?|NULL)\s*\)?$/i.test(e)); // "0 AS x" in the other UNION branch says nothing
  if (!ex.length) return '';
  if (ex.some((e) => /ROW_NUMBER\s*\(/i.test(e))) return 'rownum';
  const agg = (re) => ex.every((e) => re.test(e));
  if (agg(/^[(\s-]*(ISNULL|COALESCE)?\s*\(?\s*-?\s*(SUM|COUNT|COUNT_BIG)\s*\(/i)) return 'sum';
  if (agg(/^[(\s]*(ISNULL|COALESCE)?\s*\(?\s*(MAX|MIN)\s*\(/i)) return 'max';
  return '';
}

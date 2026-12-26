// Layout definition (layout.js) + dataset rows -> what to draw. Follows the SSRS tablix model:
//   column and row hierarchies expand into group instances (grouped, filtered, sorted, hidden / toggled),
//   every body cell is evaluated in the intersection of its row and column instances, named scopes
//   (group, tablix, dataset) resolve aggregates like Sum(x, "Branchid"), header cells span their instances,
//   indicators are banded over their transformation scope, charts are grouped by category and series.
// Output is plain JSON (no functions): the browser draws it, the exporters write it to Excel / PDF / HTML.
import { compile, evaluate, formatValue, compare, toNum, ExprError } from './expr.js';

const MAX_CELLS = 200000;

function evalStyle(st, ctx) {
  if (!st) return {};
  const out = {};
  for (const [k, v] of Object.entries(st)) {
    if (v && typeof v === 'object') { const b = {}; for (const [bk, bv] of Object.entries(v)) b[bk] = typeof bv === 'string' && bv.startsWith('=') ? String(evaluate(bv, ctx) ?? '') : bv; out[k] = b; }
    else out[k] = typeof v === 'string' && v.startsWith('=') ? (k === 'Format' ? v : evaluate(v, ctx)) : v;
  }
  if (typeof out.Format === 'string' && out.Format.startsWith('=')) out.Format = String(evaluate(out.Format, ctx) ?? '');
  return out;
}
const isHidden = (vis, ctx) => !!(vis && vis.hidden && vis.hidden !== 'false' && (vis.hidden === 'true' || truthy(evaluate(vis.hidden, ctx))));
const truthy = (v) => (typeof v === 'string' ? v.toLowerCase() === 'true' : !!v);

function textboxOut(tb, ctx) {
  if (isHidden(tb.vis, ctx)) return { kind: 'tb', hidden: true, st: {}, paras: [] };
  const st = evalStyle(tb.st, ctx);
  let value;
  const paras = tb.paras.map((p) => {
    const pst = evalStyle(p.st, ctx);
    return {
      st: pst,
      runs: p.runs.map((r) => {
        const rst = evalStyle(r.st, ctx);
        let v;
        try { v = r.v === '' ? null : evaluate(compile(r.v), { ...ctx, strict: true }); }
        catch (e) { if (!(e instanceof ExprError)) throw e; return { t: '#Error', st: rst, err: true }; } // as SSRS prints it
        if (value === undefined && v != null && v !== '') value = v;
        const f = rst.Format || pst.Format || st.Format || '';
        return { t: formatValue(typeof v === 'number' && !Number.isFinite(v) ? v : v, f), st: rst, ...(typeof v === 'number' && Number.isFinite(v) ? { n: v } : {}), ...(v instanceof Date && !isNaN(v) ? { d: v.toISOString() } : {}) };
      }),
    };
  });
  if (ctx.items && tb.name) ctx.items[tb.name] = value ?? null;
  const out = { kind: 'tb', name: tb.name, st, paras };
  if (tb.us && tb.name) out.us = ctx.userSort?.tb === tb.name ? ctx.userSort.dir : 'none';
  return out;
}

function cellOut(c, ctx, post) {
  if (!c || !c.item) return { kind: 'tb', st: {}, paras: [] };
  const it = c.item;
  switch (it.type) {
    case 'textbox': return textboxOut(it, ctx);
    case 'indicator': {
      const v = evaluate(it.value, ctx);
      const o = { kind: 'ind', v: v == null ? null : toNum(v), st: evalStyle(it.st, ctx) };
      post.push({ it, o, ctx: { ...ctx } });
      return o;
    }
    case 'rect': return { kind: 'rect', st: evalStyle(it.st, ctx), items: (it.items || []).map((x) => cellOut({ item: x }, ctx, post)) };
    case 'tablix': case 'chart': return { kind: 'nested', note: `${it.type} ${it.name} inside a cell is not drawn yet` };
    default: return { kind: 'tb', st: evalStyle(it.st, ctx), paras: [] };
  }
}

/** indicator state from its value, banded over the transformation scope like SSRS */
function finishIndicators(post) {
  const byDef = new Map();
  for (const x of post) { if (!byDef.has(x.it)) byDef.set(x.it, []); byDef.get(x.it).push(x); }
  for (const [it, list] of byDef) {
    const vals = list.map((x) => x.o.v).filter((v) => v != null && Number.isFinite(v));
    const fixedMin = it.min && it.min !== 'NaN' ? toNum(evaluate(it.min, list[0].ctx)) : null;
    const fixedMax = it.max && it.max !== 'NaN' ? toNum(evaluate(it.max, list[0].ctx)) : null;
    const min = fixedMin ?? Math.min(...vals), max = fixedMax ?? Math.max(...vals);
    for (const { o, ctx } of list) {
      if (o.v == null) { o.state = null; continue; }
      const p = it.transform === 'None' ? o.v : max === min ? 100 : ((o.v - min) / (max - min)) * 100;
      const s = it.states.find((x) => { const a = toNum(evaluate(x.from, ctx)), b = toNum(evaluate(x.to, ctx)); return p >= a && p <= b; }) || null;
      o.state = s ? { icon: s.icon, color: s.color, name: s.name } : null;
    }
  }
}

// --------------------------------------------------------------------------------------- filters
function passes(filters, ctx) {
  for (const f of filters || []) {
    const v = evaluate(f.e, ctx);
    const vals = f.vals.map((x) => evaluate(x, ctx));
    const c = (x) => compare(v, x);
    let ok = true;
    switch (f.op) {
      case 'Equal': ok = c(vals[0]) === 0; break;
      case 'NotEqual': ok = c(vals[0]) !== 0; break;
      case 'GreaterThan': ok = c(vals[0]) > 0; break;
      case 'GreaterThanOrEqual': ok = c(vals[0]) >= 0; break;
      case 'LessThan': ok = c(vals[0]) < 0; break;
      case 'LessThanOrEqual': ok = c(vals[0]) <= 0; break;
      case 'Like': ok = new RegExp('^' + String(vals[0] ?? '').replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i').test(String(v ?? '')); break;
      case 'In': ok = vals.flat().some((x) => compare(v, x) === 0); break;
      case 'Between': ok = c(vals[0]) >= 0 && c(vals[1]) <= 0; break;
      default: ok = true; // TopN / BottomN / TopPercent are applied on instances below
    }
    if (!ok) return false;
  }
  return true;
}
const topFilters = (filters) => (filters || []).filter((f) => /^(Top|Bottom)(N|Percent)$/.test(f.op));
function applyTop(list, filters, ctxOf) {
  for (const f of topFilters(filters)) {
    const n = toNum(evaluate(f.vals[0], ctxOf(list[0] || {})));
    const scored = list.map((x) => [x, evaluate(f.e, ctxOf(x))]).sort((a, b) => compare(b[1], a[1]) * (f.op.startsWith('Top') ? 1 : -1));
    const k = f.op.endsWith('Percent') ? Math.ceil((scored.length * n) / 100) : n;
    list = scored.slice(0, k).map((x) => x[0]);
  }
  return list;
}

// --------------------------------------------------------------------------------------- hierarchy
function numberLeaves(members, start = 0) {
  let i = start;
  for (const m of members) {
    m._b0 = i;
    if (m.kids.length) i = numberLeaves(m.kids, i); else i++;
    m._nb = i - m._b0;
  }
  return i;
}
/**
 * Row header columns. A header is as wide as its Size, and one header may span several columns (a vendor caption over
 * EntryDate + InvoiceNo), so the columns are the distinct edges of all headers, not the nesting levels.
 * Sets m._x0 / m._x1 (column index range) on every member and returns the column widths.
 */
function rowHeaderColumns(members) {
  const edges = [];
  const walk = (ms, x) => { for (const m of ms) { const x1 = x + (m.header ? m.header.size : 0); m._x0 = x; m._x1 = x1; edges.push(x1); walk(m.kids, x1); } };
  walk(members, 0);
  const cols = [0];
  for (const e of edges.sort((a, b) => a - b)) if (e - cols[cols.length - 1] > 1.5) cols.push(e); // 1.5 px: rounding of the sizes
  const at = (x) => { let k = 0; for (let i = 1; i < cols.length; i++) if (Math.abs(cols[i] - x) < Math.abs(cols[k] - x)) k = i; return k; };
  const index = (ms) => { for (const m of ms) { m._x0 = at(m._x0); m._x1 = at(m._x1); index(m.kids); } };
  index(members);
  return cols.slice(1).map((c, i) => c - cols[i]);
}
function headerDepth(members) {
  let d = 0;
  for (const m of members) d = Math.max(d, (m.header ? 1 : 0) + headerDepth(m.kids));
  return d;
}

let nodeSeq = 0;
/** expand members over rows into instance nodes */
function expand(members, rows, scopes, base, parent, toggles, isRow) {
  const out = [];
  members.forEach((m, mi) => {
    const make = (rs, sc, key) => {
      const ctx = { ...base, rows: rs, row: rs[0], scopes: sc };
      if (m.vis && isHidden({ hidden: m.vis.hidden }, ctx) && !m.vis.toggle) return null;
      const node = { m, rows: rs, scopes: sc, key, id: ++nodeSeq, parent, ctx };
      if (m.vis?.toggle && m.vis.hidden && m.vis.hidden !== 'false') {
        // the +/- sits in the ToggleItem textbox: the header of the nearest group around this one that carries it
        let owner = parent;
        for (let a = parent; a; a = a.parent) if (a.m.header?.cell?.item?.name === m.vis.toggle) { owner = a; break; }
        node.tg = `${owner ? owner.id : 0}:${m.vis.toggle}`;
        toggles.add(node.tg);
      }
      node.kids = m.kids.length ? expand(m.kids, rs, sc, base, node, toggles, isRow) : null;
      node.leaves = node.kids ? node.kids.reduce((t, k) => t + k.leaves, 0) : 1;
      return node.leaves ? node : null;
    };
    if (!m.group) {
      if (m.hideIfNoRows && !rows.length) return;
      const n = make(rows, scopes, `s${mi}`);
      if (n) out.push(n);
      return;
    }
    const g = m.group;
    let groups;
    if (!g.exprs.length) groups = rows.map((r, i) => ({ key: 'd' + i, rows: [r] }));
    else {
      const map = new Map();
      const ctx = { ...base, scopes };
      for (const r of rows) {
        ctx.row = r; ctx.rows = [r];
        const key = JSON.stringify(g.exprs.map((e) => { const v = evaluate(e, ctx); return v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.toLowerCase().trimEnd() : v; }));
        let x = map.get(key);
        if (!x) map.set(key, (x = { key, rows: [] }));
        x.rows.push(r);
      }
      groups = [...map.values()];
    }
    const ctxOf = (x) => ({ ...base, rows: x.rows, row: x.rows[0], scopes: { ...scopes, [g.name]: x.rows } });
    groups = groups.filter((x) => passes(g.filters.filter((f) => !topFilters([f]).length), ctxOf(x)));
    groups = applyTop(groups, g.filters, ctxOf);
    const us = base.userSort;
    if (us && us.def && (us.def.scope ? us.def.scope === g.name : us.tablix === base.tablixName && g.exprs.length)) {
      const keyed = groups.map((x) => ({ x, k: evaluate(us.def.e, ctxOf(x)) }));
      keyed.sort((a, b) => compare(a.k, b.k) * (us.dir === 'desc' ? -1 : 1));
      groups = keyed.map((y) => y.x);
    } else if (m.sort.length) {
      const keyed = groups.map((x) => ({ x, k: m.sort.map((s) => evaluate(s.v, ctxOf(x))) }));
      keyed.sort((a, b) => { for (let i = 0; i < m.sort.length; i++) { const c = compare(a.k[i], b.k[i]); if (c) return m.sort[i].desc ? -c : c; } return 0; });
      groups = keyed.map((y) => y.x);
    }
    for (const x of groups) { const n = make(x.rows, { ...scopes, [g.name]: x.rows }, x.key); if (n) out.push(n); }
    // A drill-down group with nothing beside it: SSRS keeps one line for the parent (InvoiceNo) while its details are
    // closed. That line is the group's own row worked out over the whole parent: Sum() = the parent's total,
    // Fields!X.Value = its first row in dataset order. The SSRS Excel export writes it under the details.
    if (isRow && groups.length && m.vis?.toggle && m.vis.hidden === 'true' && m._nb === 1 && members.every((x) => x.group)) {
      out.push({ m: { _b0: m._b0, _nb: 1, _x0: m._x0, _x1: m._x0, kids: [] }, rows, scopes, key: 'sum', id: ++nodeSeq, parent, kids: null, leaves: 1, summary: true, ctx: { ...base, rows, row: rows[0], scopes } });
    }
  });
  return out;
}

const leavesOf = (nodes, out = []) => { for (const n of nodes) { if (n.kids) leavesOf(n.kids, out); else out.push(n); } return out; };
const ancestors = (n) => { const a = []; for (let x = n; x; x = x.parent) a.unshift(x); return a; };
const firstLeaf = (n) => (n.kids ? firstLeaf(n.kids[0]) : n);

function tablixOut(t, data, base0) {
  const base = { ...base0, tablixName: t.name, ...base0.fieldInfo?.(t.dataset) };
  const ds = data[t.dataset] || [];
  const ctx0 = { ...base, rows: ds, row: ds[0], scopes: { ...base.scopes, [t.name]: ds } };
  let rows = ds.filter((r) => passes(t.filters.filter((f) => !topFilters([f]).length), { ...ctx0, row: r, rows: [r] }));
  if (t.sort?.length) {
    rows = [...rows].sort((a, b) => { for (const s of t.sort) { const c = compare(evaluate(s.v, { ...ctx0, row: a, rows: [a] }), evaluate(s.v, { ...ctx0, row: b, rows: [b] })); if (c) return s.desc ? -c : c; } return 0; });
  }
  const out = { type: 'tablix', name: t.name, top: t.top, left: t.left, width: t.width, height: t.height, st: evalStyle(t.st, ctx0) };
  if (isHidden(t.vis, ctx0)) return { ...out, hidden: true };
  if (!rows.length && t.noRows) return { ...out, noRows: String(evaluate(t.noRows, ctx0) ?? '') };
  const scopes = { ...base.scopes, [t.name]: rows };
  numberLeaves(t.colH); numberLeaves(t.rowH);
  const Dc = headerDepth(t.colH), rwidths = rowHeaderColumns(t.rowH), Dr = rwidths.length;
  const toggles = new Set();
  const cNodes = expand(t.colH, rows, scopes, base, null, new Set(), false);
  const rNodes = expand(t.rowH, rows, scopes, base, null, toggles, true);
  const cLeaves = leavesOf(cNodes), rLeaves = leavesOf(rNodes);
  if (cLeaves.length * rLeaves.length > MAX_CELLS) throw Object.assign(new Error(`${t.name} would have ${(cLeaves.length * rLeaves.length).toLocaleString('en-IN')} cells. Narrow the filters.`), { status: 413 });
  for (const c of cLeaves) c.set = c.rows === rows ? null : new Set(c.rows);
  const post = [];
  const colWidths = [];
  // row header column widths, then one width per column instance
  colWidths.push(...rwidths);
  for (const c of cLeaves) colWidths.push(t.cols[c.m._b0] || 80);

  const grid = [];
  // ---- column header rows (with the corner on the left)
  const hdrRows = Array.from({ length: Dc }, () => []);
  const cornerOf = (r) => (t.corner[r] || []);
  for (let r = 0; r < Dc; r++) {
    if (Dr) for (const cc of cornerOf(r)) if (cc) hdrRows[r].push({ cs: cc.cs, rs: cc.rs, c: cellOut(cc, { ...base, rows, row: rows[0], scopes }, post) });
  }
  const rowH = new Array(Dc).fill(0);
  const walkC = (nodes, level) => {
    for (const n of nodes) {
      if (n.m.header) {
        rowH[level] = Math.max(rowH[level], n.m.header.size);
        hdrRows[level].push({ cs: n.leaves, rs: n.kids ? 1 : Dc - level, c: cellOut(n.m.header.cell, { ...n.ctx, scopes: n.scopes }, post) });
        if (n.kids) walkC(n.kids, level + 1);
      } else if (n.kids) walkC(n.kids, level);
      else if (level < Dc) hdrRows[level].push({ cs: 1, rs: Dc - level, c: { kind: 'tb', st: {}, paras: [] } });
    }
  };
  walkC(cNodes, 0);
  hdrRows.forEach((cells, i) => grid.push({ h: rowH[i] || 24, head: true, cells }));

  // ---- body rows
  for (const r of rLeaves) {
    const cells = [];
    const chain = ancestors(r);
    const tg = chain.filter((a) => a.tg).map((a) => a.tg);
    // row headers starting at this leaf
    for (const a of chain) {
      if (firstLeaf(a) !== r) continue;
      if (a.m.header) cells.push({ cs: a.kids ? Math.max(1, a.m._x1 - a.m._x0) : Math.max(1, Dr - a.m._x0), rs: a.leaves, c: withToggle(cellOut(a.m.header.cell, { ...a.ctx, scopes: a.scopes, row: a.rows[0], rows: a.rows }, post), a, toggles) });
      else if (!a.kids && a.m._x0 < Dr) cells.push({ cs: Dr - a.m._x0, rs: 1, c: { kind: 'tb', st: {}, paras: [] } });
    }
    const def = t.rows[r.m._b0];
    for (let j = 0; j < cLeaves.length; j++) {
      const c = cLeaves[j];
      const dc = def?.cells[c.m._b0];
      if (!dc) continue; // covered by a ColSpan
      const cellRows = c.set ? r.rows.filter((x) => c.set.has(x)) : r.rows;
      // an empty intersection still knows the values its groups are grouped on (SSRS shows "Sunday" in an empty column)
      const ctx = { ...base, rows: cellRows, row: cellRows[0] || groupValues([...ancestors(r), ...ancestors(c)]), scopes: { ...r.scopes, ...c.scopes, [t.name]: rows } };
      // a cell spanning column instances keeps the scope of the first one (SSRS spans stay inside one group)
      cells.push({ cs: dc.cs, rs: dc.rs, c: withToggle(cellOut(dc, ctx, post), r, toggles) });
    }
    grid.push({ h: def?.h || 24, cells, ...(tg.length ? { tg } : {}), ...(r.summary ? { sum: true } : {}) });
  }
  finishIndicators(post);
  return { ...out, cols: colWidths, rows: grid, toggles: [...toggles], ...(t.fixedHeaders ? { fixed: true } : {}) };
}

/**
 * The rows to show for the drill-downs that are open. A header spanning a group starts on the group's first row; when
 * that row is closed the header moves to the first row still shown, and spans only the rows shown.
 * rows: tablix rows ({cells, tg}); isOpen(key) -> true / false.  -> [{ row, index, cells }]
 */
export function visibleRows(rows, isOpen) {
  const shown = rows.map((r) => !r.tg || r.tg.every(isOpen));
  if (shown.every(Boolean)) return rows.map((row, index) => ({ row, index, cells: row.cells }));
  const busy = []; // busy[r] = columns taken by spans from rows above
  const at = rows.map(() => []); // cells of each row to draw, with their column
  rows.forEach((r, i) => {
    let c = 0;
    const taken = busy[i];
    for (const x of r.cells) {
      while (taken?.has(c)) c++;
      const rs = x.rs || 1, cs = x.cs || 1;
      let first = -1, n = 0;
      for (let k = i; k < Math.min(rows.length, i + rs); k++) {
        if (shown[k]) { if (first < 0) first = k; n++; }
        if (k > i) { const b = (busy[k] ||= new Set()); for (let j = 0; j < cs; j++) b.add(c + j); }
      }
      if (first >= 0) at[first].push({ c, x: n === rs ? x : { ...x, rs: n } });
      c += cs;
    }
  });
  return rows.map((row, index) => (shown[index] ? { row, index, cells: at[index].sort((a, b) => a.c - b.c).map((y) => y.x) } : null)).filter(Boolean);
}

/** a row holding only the fields the given group instances are grouped on (Fields!X.Value group expressions) */
function groupValues(nodes) {
  const row = {};
  for (const n of nodes) {
    if (!n.m.group || !n.rows.length) continue;
    for (const e of n.m.group.exprs) { const m = String(e).match(/^=\s*Fields!(\w+)\.Value\s*$/i); if (m) row[m[1]] = n.rows[0][m[1]]; }
  }
  return Object.keys(row).length ? row : undefined;
}

/** a textbox named as ToggleItem of a hidden member below this instance gets the +/- */
function withToggle(cell, node, toggles) {
  if (cell.kind !== 'tb' || !cell.name) return cell;
  for (let a = node; a; a = a.parent) { const k = `${a.id}:${cell.name}`; if (toggles.has(k)) return { ...cell, tgl: k }; }
  const k = `0:${cell.name}`;
  return toggles.has(k) ? { ...cell, tgl: k } : cell;
}

// --------------------------------------------------------------------------------------- charts
function chartOut(ch, data, base) {
  base = { ...base, ...base.fieldInfo?.(ch.dataset) };
  const ds = data[ch.dataset] || [];
  const ctx0 = { ...base, rows: ds, row: ds[0], scopes: { ...base.scopes, [ch.name]: ds } };
  const rows = ds.filter((r) => passes(ch.filters, { ...ctx0, row: r, rows: [r] }));
  const out = { type: 'chart', name: ch.name, top: ch.top, left: ch.left, width: ch.width, height: ch.height, title: String(evaluate(ch.title, ctx0) ?? ''), st: evalStyle(ch.st, ctx0) };
  if (isHidden(ch.vis, ctx0)) return { ...out, hidden: true };
  if (!rows.length) return { ...out, noRows: String(evaluate(ch.noRows, ctx0) ?? '') || 'No data', cats: [], series: [] };
  const groupBy = (rs, g, sc) => {
    if (!g || !g.exprs.length) return [{ label: '', rows: rs }];
    const map = new Map();
    for (const r of rs) {
      const k = g.exprs.map((e) => evaluate(e, { ...base, row: r, rows: [r], scopes: sc })).join(' · ');
      if (!map.has(k)) map.set(k, { key: k, rows: [] });
      map.get(k).rows.push(r);
    }
    return [...map.values()].map((x) => ({ ...x, label: g.label ? String(evaluate(g.label, { ...base, rows: x.rows, row: x.rows[0], scopes: { ...sc, [g.name]: x.rows } }) ?? x.key) : x.key }));
  };
  const scopes = { ...base.scopes, [ch.name]: rows };
  const cg = ch.cats[0] || null;
  const cats = groupBy(rows, cg, scopes);
  const sg = ch.sers.find((s) => s.exprs.length) || null;
  const sers = sg ? groupBy(rows, sg, scopes) : [null];
  const series = [];
  for (const s of ch.series) {
    for (const sv of sers) {
      const values = cats.map((c) => {
        const rs = sv ? c.rows.filter((r) => sv.rows.includes(r)) : c.rows;
        const sc = { ...scopes, ...(cg ? { [cg.name]: c.rows } : {}), ...(sv && sg ? { [sg.name]: sv.rows } : {}) };
        const v = evaluate(s.y, { ...base, rows: rs, row: rs[0], scopes: sc });
        return v == null ? null : toNum(v);
      });
      series.push({ name: sv ? sv.label : s.legend || s.name, type: s.type, subtype: s.subtype, color: s.color && !s.color.startsWith('=') ? s.color : '', values, labels: s.label, labelFormat: s.labelFormat || '' });
    }
  }
  const ax = (a) => (a ? { title: String(evaluate(a.title, ctx0) ?? ''), format: a.format && !a.format.startsWith('=') ? a.format : '', visible: a.visible } : null);
  const catAxis = ax(ch.catAxis), valAxis = ax(ch.valAxis), sub = [];
  // more chart titles: one docked left / right reads as the value axis title, one at the bottom as the category axis title
  for (const t of ch.titles || []) {
    const v = String(evaluate(t.text, ctx0) ?? '');
    if (/^(Left|Right)/.test(t.pos) && valAxis && !valAxis.title) valAxis.title = v;
    else if (/^Bottom/.test(t.pos) && catAxis && !catAxis.title) catAxis.title = v;
    else sub.push(v);
  }
  return { ...out, cats: cats.map((c) => c.label), series, catAxis, valAxis, legend: ch.legend, ...(sub.length ? { subtitle: sub.join(' · ') } : {}) };
}

// --------------------------------------------------------------------------------------- page
function itemOut(it, data, base) {
  const pos = { top: it.top, left: it.left, width: it.width, height: it.height };
  switch (it.type) {
    case 'textbox': return { type: 'textbox', ...pos, ...textboxOut(it, base) };
    case 'tablix': return tablixOut(it, data, base);
    case 'chart': return chartOut(it, data, base);
    case 'rect': return { type: 'rect', ...pos, st: evalStyle(it.st, base), items: (it.items || []).map((x) => itemOut(x, data, base)).filter(Boolean) };
    case 'line': return { type: 'line', ...pos, st: evalStyle(it.st, base) };
    case 'indicator': { const post = []; const o = cellOut({ item: it }, base, post); finishIndicators(post); return { type: 'indicator', ...pos, ...o }; }
    case 'image': return { type: 'image', ...pos, note: 'Image' };
    case 'subreport': return { type: 'note', ...pos, note: `Subreport ${it.report} is not run here.` };
    default: return { type: 'note', ...pos, note: `${it.what || it.type} is not drawn yet.` };
  }
}

/** "Textbox:asc" -> { tb, dir, def: {e, scope}, tablix } when that textbox has an interactive sort */
function userSortOf(layout, v) {
  const m = String(v || '').match(/^([A-Za-z_]\w*):(asc|desc)$/);
  if (!m) return null;
  let found = null;
  const walk = (o, tablix) => {
    if (found || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const x of o) walk(x, tablix); return; }
    if (o.type === 'textbox' && o.name === m[1] && o.us) { found = { tb: m[1], dir: m[2], def: o.us, tablix }; return; }
    const tx = o.type === 'tablix' ? o.name : tablix;
    for (const k in o) if (o[k] && typeof o[k] === 'object') walk(o[k], tx);
  };
  walk([layout.body, layout.header, layout.footer], null);
  return found;
}

/**
 * layout: from parseLayout; data: {datasetName: rows}; params: {name: {value, label, multi}}
 * opts: { mainDataset, weight, user, reportName, userSort: 'TextboxName:asc|desc' }
 */
export function renderLayout(layout, data, params, opts = {}) {
  nodeSeq = 0;
  const warnings = new Set();
  const main = opts.mainDataset || layout.regions[0]?.dataset || Object.keys(data)[0];
  const scopes = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v]));
  // calculated fields and decimal columns, per dataset
  const infos = new Map();
  const fieldInfo = (ds) => {
    if (!infos.has(ds)) {
      const fs = layout.datasets?.[ds]?.fields || [];
      infos.set(ds, { calc: new Map(fs.filter((f) => !f.col && String(f.value || '').startsWith('=')).map((f) => [f.name.toLowerCase(), f.value])),
        decimals: new Set(fs.filter((f) => f.type === 'System.Decimal').map((f) => f.name.toLowerCase())) });
    }
    return infos.get(ds);
  };
  const base = {
    fieldInfo, ...fieldInfo(main),
    rows: data[main] || [], row: (data[main] || [])[0], scopes, params, items: {},
    globals: { executionTime: opts.now || new Date(), reportName: opts.reportName || '' }, user: opts.user || {},
    weight: opts.weight || null, warn: (m) => warnings.add(m),
    userSort: userSortOf(layout, opts.userSort),
  };
  base.variables = Object.fromEntries((layout.variables || []).map((v) => [v.name, evaluate(v.value, base)]));
  const band = (b) => (b ? { height: b.height, st: evalStyle(b.st, base), items: b.items.map((it) => itemOut(it, data, base)).filter(Boolean) } : null);
  const body = band(layout.body);
  const out = { width: layout.width, body, header: band(layout.header), footer: band(layout.footer), warnings: [...warnings].slice(0, 30) };
  return out;
}

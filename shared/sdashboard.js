// SDashBoard: section list, measures and the in-memory version of every section query.
// Used by the browser for "Use your own data" (CSV) and by the server for the report definition.
// The SQL versions in server/src/reports/sdashboard/sql.js return exactly the same payloads.

export const TABLES = [
  ['branches', 'Branches sales performance', 'SiteName', 'All Stores'],
  ['suppliers', 'Suppliers sales performance', 'Supplier', 'All Suppliers'],
  ['divisions', 'Division sales performance', 'Division', 'All Divisions'],
  ['departments', 'Department sales performance', 'Department', 'All Departments'],
  ['categories', 'Category sales performance', 'CategoryName', 'All Categories'],
  ['brands', 'Brand sales performance', 'BrandName', 'All Brands'],
  ['designs', 'Design sales performance', 'Design', 'All Designs'],
  ['salesmen', 'Salesman performance', 'SmName', 'All Salesmen'],
  ['promotions', 'Promotional sales performance', 'SchemeName', 'All Promotions'],
  ['hourly', 'Hourly sales performance', 'SalesTime', 'Time Traffic'],
  ['discount', 'Item discount sales performance', 'LDisc', 'Item Wise Disc'],
];
/** ABC / scorecard sections: id -> grouping column */
export const SCORE = { 'abc-cat': 'CategoryName', 'abc-sup': 'Supplier', 'abc-brand': 'BrandName', 'sm-card': 'SmName' };

// ---------- line-level helpers (same rules as the HTML dashboard) ----------
export const discOf = (r) => {
  const d = +r.LDiscAmt || 0;
  if (r.LDiscType === '%') { if (d <= 0 || d >= 99.5) return 0; return Math.abs(r.InvTotal) / (1 - d / 100) - Math.abs(r.InvTotal); }
  if (r.LDiscType === 'Amt') return Math.min(d, Math.abs(r.InvTotal) * 3);
  return 0;
};
export const depthOf = (r) => { const g = Math.abs(r.InvTotal) + discOf(r); return g > 0 ? discOf(r) / g : 0; };
export const discKey = (type, amt) => (type === 'None' ? 'No discount' : type === '%' ? Number(amt) + ' %' : 'Rs ' + Number(amt) + ' off');
export const keyOf = (r, k) => (k === 'LDisc' ? discKey(r.LDiscType, r.LDiscAmt) : String(r[k]));

// ---------- additive measures: every section returns these sums, ratios are derived on screen ----------
export const ZERO = () => ({ q: 0, n: 0, c: 0, g: 0, t: 0, dv: 0, rq: 0, rv: 0, oq: 0, ov: 0, l: 0, neg: 0, negv: 0 });
export function addLine(a, r) {
  a.q += r.SalesQty; a.n += r.InvTotal; a.c += r.PurRate; a.g += r.GrossProfit; a.t += r.GstAmt; a.l++;
  const s = r.SalesQty < 0 || r.InvTotal < 0 ? -1 : 1; a.dv += discOf(r) * s;
  if (s < 0) { a.rq += Math.abs(r.SalesQty); a.rv += Math.abs(r.InvTotal); } else { a.oq += r.SalesQty; a.ov += r.InvTotal; }
  const tg = r.InvTotal - r.GstAmt - r.PurRate; if (s > 0 && tg < 0) { a.neg++; a.negv += tg; }
  return a;
}
export const addSums = (a, b) => { for (const k of Object.keys(a)) a[k] += Number(b[k]) || 0; return a; };
export const sumRows = (rows) => rows.reduce(addLine, ZERO());

/** Ratios from sums. totN = net sales of the whole selection (for Share). */
export function finish(m, totN) {
  const a = { ...ZERO(), ...m };
  a.mu = a.g / a.c; a.md = a.g / a.n; a.ex = a.n - a.t; a.tg = a.ex - a.c; a.tgm = a.tg / a.ex; a.gs = a.n + a.dv; a.dp = a.gs ? a.dv / a.gs : 0;
  a.share = totN ? a.n / totN : 1;
  return a;
}

function groupSums(rows, keyFn) {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r); const key = JSON.stringify(k); if (!m.has(key)) m.set(key, { k, m: ZERO() }); addLine(m.get(key).m, r); }
  return [...m.values()];
}

/** In-memory version of each section. Returns the same payload as the SQL section. */
export function localSection(id, rows) {
  const t = TABLES.find((x) => x[0] === id);
  if (id === 'kpis') return { m: sumRows(rows) };
  if (t) {
    const f = t[2];
    if (f === 'SiteName') return { rows: groupSums(rows, (r) => r.SiteName).map((g) => ({ k: g.k, m: g.m })) };
    return { rows: groupSums(rows, (r) => [keyOf(r, f), r.SiteName]).map((g) => ({ k: g.k[0], site: g.k[1], m: g.m })) };
  }
  if (SCORE[id]) {
    const f = SCORE[id], rs = id === 'sm-card' ? rows.filter((r) => r.SmName && r.SmName !== 'NA') : rows;
    return { rows: groupSums(rs, (r) => String(r[f])).map((g) => ({ k: g.k, m: g.m })) };
  }
  if (id === 'daily') return { rows: groupSums(rows, (r) => r.Date).map((g) => ({ k: g.k, m: g.m })) };
  if (id === 'exceptions') {
    const ex = rows.filter((r) => r.InvTotal > 0 && (r.InvTotal - r.GstAmt - r.PurRate < 0 || r.InvTotal <= 5 || depthOf(r) >= 0.5 || /RETURN/i.test(r.CategoryName || '')))
      .map((r) => ({ Date: r.Date, SiteName: r.SiteName, CategoryName: r.CategoryName, Supplier: r.Supplier, SmName: r.SmName, InvTotal: r.InvTotal, PurRate: r.PurRate, TrueGP: r.InvTotal - r.GstAmt - r.PurRate, Depth: depthOf(r) }))
      .sort((x, y) => x.TrueGP - y.TrueGP);
    return { count: ex.length, rows: ex.slice(0, 200) };
  }
  if (id === 'formulas') {
    const pos = rows.filter((r) => r.SalesQty >= 0 && r.InvTotal >= 0);
    const g = (f, rs = rows) => groupSums(rs, (r) => String(r[f])).map((x) => ({ k: x.k, m: x.m }));
    const isPromo = (r) => r.SchemeName && r.SchemeName !== 'NON PROMO';
    return {
      a: sumRows(rows),
      days: g('Date'),
      hrs: g('SalesTime'),
      groups: { Supplier: g('Supplier'), CategoryName: g('CategoryName'), BrandName: g('BrandName'), SiteName: g('SiteName'), SmName: g('SmName', rows.filter((r) => r.SmName && r.SmName !== 'NA')) },
      promo: sumRows(rows.filter(isPromo)),
      nonpromo: sumRows(rows.filter((r) => !isPromo(r))),
      posLines: pos.length,
      discLines: pos.filter((r) => discOf(r) > 0).length,
      disc: sumRows(pos.filter((r) => discOf(r) > 0)),
      deep: sumRows(pos.filter((r) => depthOf(r) >= 0.4)),
      low: sumRows(pos.filter((r) => { const e = r.InvTotal - r.GstAmt; return e > 0 && (e - r.PurRate) / e < 0.1; })),
      retItems: rows.filter((r) => /RETURN/i.test(r.CategoryName || '') || /RETURN/i.test(r.Department || '')).length,
      na: rows.filter((r) => ['NA', '-', ''].includes(r.Division) || ['NA', '-', ''].includes(r.Department)).length,
    };
  }
  throw new Error('Unknown section ' + id);
}

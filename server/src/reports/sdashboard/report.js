// SDashBoard.rdl (Sales dashboard) as independent sections. Each section is its own small SQL query
// over DataSet1, so the page can load them one by one as the user scrolls.
import { config } from '../../config.js';
import { sql, currentDatabase } from '../../db.js';
import { erpRange, erpDateMode } from '../../erpDate.js';
import { runSection, runSql } from '../../engine/runner.js';
import { TABLES, SCORE, discKey } from '../../../../shared/sdashboard.js';
import * as Q from './sql.js';

const MEASURES = ['q', 'n', 'c', 'g', 't', 'dv', 'rq', 'rv', 'oq', 'ov', 'l', 'neg', 'negv'];
const sums = (r) => Object.fromEntries(MEASURES.map((k) => [k, Number(r?.[k]) || 0]));
const pad = (n) => String(n).padStart(2, '0');
const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const s = (v) => (v == null ? 'NA' : String(v));
const keyFor = (field, r, ctx) => (field === 'LDisc' ? discKey(r.LDiscType, r.LDiscAmt)
  : field === 'Date' ? ctx.toIso(r.Date) : field === 'SalesTime' ? pad(parseInt(r.SalesTime, 10) || 0) : s(r[field]));

const opts = (ctx) => ({ itemFallback: config.itemFallback, fallbackTable: config.itemFallbackTable, lists: ctx.lists });
const W = (ctx) => Q.withDx(opts(ctx));

// The whole report is cut from ONE run of DataSet1 per filter set, grouped by every field the sections use
// (13 fields + the additive measures). Before, each of ~25 sections ran DataSet1 again.
const CUBE_DIMS = ['SiteName', 'Supplier', 'Division', 'Department', 'CategoryName', 'BrandName', 'Design', 'SmName', 'SchemeName', 'SalesTime', 'LDiscType', 'LDiscAmt', '[Date]'];
const datasets = {
  main: {
    sql: (ctx) => `${W(ctx)}
SELECT ${CUBE_DIMS.map((d) => `${d} AS ${d.replace(/[[\]]/g, '')}`).join(', ')}, ${Q.M}
FROM dx
GROUP BY ${CUBE_DIMS.join(', ')}
OPTION (RECOMPILE);`,
    rows: ([rows]) => rows,
  },
};
const fromCube = (rows, key, where) => {
  const out = new Map();
  for (const r of rows) {
    if (where && !where(r)) continue;
    const k = key(r);
    let g = out.get(k);
    if (!g) out.set(k, (g = { r, m: Object.fromEntries(MEASURES.map((x) => [x, 0])) }));
    for (const x of MEASURES) g.m[x] += Number(r[x]) || 0;
  }
  for (const g of out.values()) for (const x of MEASURES) g.m[x] = Math.round(g.m[x] * 10000) / 10000;
  return [...out.values()];
};

/** GROUP BY a dashboard field (optionally also by site) */
function groupSection(field, { bySite = false, where = '' } = {}) {
  const dims = Q.DIM[field];
  const keep = where ? (r) => r.SmName !== 'NA' : null; // the only filter used: salesman scorecard
  return {
    sql: (ctx) => `${W(ctx)}
SELECT ${dims.map((d) => `${d} AS ${d.replace(/[[\]]/g, '')}`).join(', ')}${bySite ? ', SiteName AS site' : ''}, ${Q.M}
FROM dx ${where}
GROUP BY ${dims.join(', ')}${bySite ? ', SiteName' : ''}`,
    transform: ([rows], ctx) => ({
      rows: rows.map((r) => ({ k: keyFor(field, r, ctx), ...(bySite ? { site: s(r.site) } : {}), m: sums(r) })),
    }),
    dataset: () => 'main',
    fromDataset: (rows, ctx) => ({
      rows: fromCube(rows, (r) => `${keyFor(field, r, ctx)}\u0001${bySite ? s(r.SiteName) : ''}`, keep)
        .map((g) => ({ k: keyFor(field, g.r, ctx), ...(bySite ? { site: s(g.r.SiteName) } : {}), m: g.m })),
    }),
  };
}

const sections = {
  // RDL DataSet2..DataSet5: filter lists (cached 10 minutes)
  lookups: {
    noParams: true,
    ttlSeconds: 600,
    sql: [Q.SITES, Q.DIVISIONS, Q.DEPARTMENTS, Q.SUPPLIERS].join(';\n'),
    transform: ([sites, divisions, departments, suppliers]) => ({
      sites: sites.map((r) => ({ value: String(r.SiteCode), label: r.SiteName })),
      divisions: divisions.map((r) => ({ value: String(r.value), label: r.label })),
      departments: departments.map((r) => ({ value: String(r.value), label: r.label })),
      suppliers: suppliers.map((r) => ({ value: String(r.value), label: r.label })),
      defaults: { from: isoDaysAgo(Math.max(0, config.defaultDays - 1)), to: isoDaysAgo(0) },
      database: currentDatabase(),
    }),
  },

  // headline figures
  kpis: {
    sql: (ctx) => `${W(ctx)}\nSELECT ${Q.M} FROM dx`, transform: ([[r]]) => ({ m: sums(r) }),
    dataset: () => 'main', fromDataset: (rows) => ({ m: fromCube(rows, () => '')[0]?.m || sums({}) }),
  },

  // the eleven "... sales performance" tables (branch table has no site drill-down)
  ...Object.fromEntries(TABLES.map(([id, , field]) => [id, groupSection(field, { bySite: field !== 'SiteName' })])),

  // ABC / scorecards
  ...Object.fromEntries(Object.entries(SCORE).map(([id, field]) => [id, groupSection(field, { where: field === 'SmName' ? `WHERE SmName <> 'NA'` : '' })])),

  daily: groupSection('Date'),

  exceptions: {
    timeoutMs: config.engine.datasetTimeoutMs,
    sql: (ctx) => `${W(ctx)},
ex AS (SELECT dx.*, ${Q.DEPTH} AS Depth FROM dx WHERE InvTotal > 0)
SELECT TOP 200 [Date], SiteName, CategoryName, Supplier, SmName, InvTotal, PurRate, TrueGP, Depth, COUNT(*) OVER () AS Cnt
FROM ex
WHERE TrueGP < 0 OR InvTotal <= 5 OR Depth >= 0.5 OR UPPER(CategoryName) LIKE '%RETURN%'
ORDER BY TrueGP`,
    transform: ([rows], ctx) => ({
      count: rows.length ? Number(rows[0].Cnt) : 0,
      rows: rows.map((r) => ({ Date: ctx.toIso(r.Date), SiteName: r.SiteName, CategoryName: r.CategoryName, Supplier: r.Supplier, SmName: r.SmName,
        InvTotal: Number(r.InvTotal), PurRate: Number(r.PurRate), TrueGP: Number(r.TrueGP), Depth: Number(r.Depth) })),
    }),
  },

  // "All formulas": one batch over a temp table, 14 small result sets (rs[0]..rs[13])
  formulas: {
    timeoutMs: config.engine.datasetTimeoutMs,
    sql: (ctx) => `${W(ctx)}
SELECT * INTO #f FROM dx;
SELECT ${Q.M} FROM #f;
SELECT [Date] AS k, ${Q.M} FROM #f GROUP BY [Date];
SELECT SalesTime AS k, ${Q.M} FROM #f GROUP BY SalesTime;
SELECT Supplier AS k, ${Q.M} FROM #f GROUP BY Supplier;
SELECT CategoryName AS k, ${Q.M} FROM #f GROUP BY CategoryName;
SELECT BrandName AS k, ${Q.M} FROM #f GROUP BY BrandName;
SELECT SiteName AS k, ${Q.M} FROM #f GROUP BY SiteName;
SELECT SmName AS k, ${Q.M} FROM #f WHERE SmName <> 'NA' GROUP BY SmName;
SELECT ${Q.M} FROM #f WHERE SchemeName <> 'NON PROMO';
SELECT ${Q.M} FROM #f WHERE SchemeName = 'NON PROMO';
SELECT SUM(CASE WHEN Sgn > 0 THEN 1 ELSE 0 END) AS posLines, SUM(CASE WHEN Sgn > 0 AND Disc > 0 THEN 1 ELSE 0 END) AS discLines,
       SUM(CASE WHEN UPPER(CategoryName) LIKE '%RETURN%' OR UPPER(Department) LIKE '%RETURN%' THEN 1 ELSE 0 END) AS retItems,
       SUM(CASE WHEN Division IN ('NA', '-', '') OR Department IN ('NA', '-', '') THEN 1 ELSE 0 END) AS na FROM #f;
SELECT ${Q.M} FROM #f WHERE Sgn > 0 AND Disc > 0;
SELECT ${Q.M} FROM #f WHERE Sgn > 0 AND ${Q.DEPTH} >= 0.4;
SELECT ${Q.M} FROM #f WHERE Sgn > 0 AND InvTotal - GstAmt > 0 AND (InvTotal - GstAmt - PurRate) / (InvTotal - GstAmt) < 0.1;
DROP TABLE #f;`,
    transform: (rs, ctx) => {
      const list = (rows, f) => rows.map((r) => ({ k: f ? f(r.k) : s(r.k), m: sums(r) }));
      const c = rs[10][0] || {};
      return {
        a: sums(rs[0][0]), days: list(rs[1], ctx.toIso), hrs: list(rs[2], (k) => pad(parseInt(k, 10) || 0)),
        groups: { Supplier: list(rs[3]), CategoryName: list(rs[4]), BrandName: list(rs[5]), SiteName: list(rs[6]), SmName: list(rs[7]) },
        promo: sums(rs[8][0]), nonpromo: sums(rs[9][0]),
        posLines: Number(c.posLines) || 0, discLines: Number(c.discLines) || 0, retItems: Number(c.retItems) || 0, na: Number(c.na) || 0,
        disc: sums(rs[11][0]), deep: sums(rs[12][0]), low: sums(rs[13][0]),
      };
    },
  },
};

// ---------------------------------------------------------------------------------------------
// Reconciliation: every section must tally with the headline totals for the same filters.
const CHECK = ['q', 'n', 'c', 'g', 't', 'l'];
const LABEL = { q: 'Sales qty', n: 'NetSales', c: 'CostValue', g: 'Gross profit', t: 'GST', l: 'Lines' };
const TOL = 0.01;

async function reconcile(ctx, { signal, query }) {
  const checks = [];
  const add = (name, actual, expected, measures = CHECK, kind = 'must') => {
    for (const k of measures) {
      const diff = (actual[k] || 0) - (expected[k] || 0);
      checks.push({ check: name, measure: LABEL[k] || k, expected: expected[k] || 0, actual: actual[k] || 0, diff: Math.round(diff * 100) / 100,
        status: Math.abs(diff) <= TOL ? 'pass' : kind === 'must' ? 'FAIL' : 'warn' });
    }
  };
  const total = (rows) => rows.reduce((a, r) => { for (const k of MEASURES) a[k] = (a[k] || 0) + (r.m ? r.m[k] : r[k]); return a; }, {});

  // 1. one consistent snapshot: overall totals vs the sum of every grouping, computed in a single batch
  const dims = Object.keys(Q.DIM).filter((d) => d !== 'Date');
  const batch = `${W(ctx)}
SELECT * INTO #r FROM dx;
SELECT ${Q.M} FROM #r;
${dims.map((d) => `SELECT ${CHECK.map((k) => `SUM(${k}) AS ${k}`).join(', ')} FROM (SELECT ${Q.M} FROM #r GROUP BY ${[...new Set([...Q.DIM[d], 'SiteName'])].join(', ')}) x;`).join('\n')}
SELECT ${CHECK.map((k) => `SUM(${k}) AS ${k}`).join(', ')} FROM (SELECT ${Q.M} FROM #r GROUP BY [Date]) x;
DROP TABLE #r;`;
  const rs = await runSql(batch, ctx.bind, { signal });
  const overall = sums(rs[0][0]);
  dims.forEach((d, i) => add(`Snapshot: Σ by ${d} × site = overall`, sums(rs[i + 1][0]), overall));
  add('Snapshot: Σ by date = overall', sums(rs[dims.length + 1][0]), overall);

  // 2. the sections exactly as the page loads them (each its own query) vs the headline section
  const sec = async (id) => (await runSection(report, id, query, signal)).data;
  const kpis = (await sec('kpis')).m;
  add('Headline section = snapshot overall', kpis, overall);
  for (const [id, title] of TABLES) add(`Section "${title}" total = headline`, total((await sec(id)).rows), kpis);
  for (const id of ['abc-cat', 'abc-sup', 'abc-brand', 'daily']) add(`Section "${id}" total = headline`, total((await sec(id)).rows), kpis);
  add('Section "All formulas" totals = headline', (await sec('formulas')).a, kpis);
  const f = await sec('formulas');
  add('Formulas: promo + non-promo = headline', total([{ m: f.promo }, { m: f.nonpromo }]), kpis);

  // 3. control figure from the invoice tables: how much of what was invoiced the report sees
  const [[ctl]] = await runSql(Q.controlTotal(ctx), ctx.bind, { signal });
  add('Coverage: report NetSales vs invoiced (no item joins)', { n: overall.n }, { n: Number(ctl.n) || 0 }, ['n'], 'warn');

  // 4. optional figures read off the SSRS report for the same filters: expect_n, expect_q, expect_g, expect_t
  const exp = {};
  for (const k of ['n', 'q', 'g', 't', 'c']) if (query['expect_' + k] != null && query['expect_' + k] !== '') exp[k] = Number(query['expect_' + k]);
  if (Object.keys(exp).length) add('SSRS figures = this app', overall, exp, Object.keys(exp));

  const failed = checks.filter((c) => c.status === 'FAIL').length;
  return {
    ok: failed === 0, failed, warnings: checks.filter((c) => c.status === 'warn').length,
    params: ctx.p, database: currentDatabase(), at: new Date().toISOString(),
    note: 'If the date range includes today, invoices saved between queries can make part 2 differ; part 1 is one snapshot.',
    checks,
  };
}

// "Build your own view": the shared dataset's fields on rows / columns, its measures as values
const LABELS = { q: 'Sales qty', n: 'NetSales', c: 'CostValue', g: 'Gross profit', t: 'GST amount', dv: 'Item discount', rq: 'Return qty', rv: 'Return value',
  oq: 'Sold qty (no returns)', ov: 'Sold value (no returns)', l: 'Lines', neg: 'Lines below cost', negv: 'Loss below cost' };
const explore = {
  fields: () => ({
    dims: CUBE_DIMS.map((d) => ({ name: d.replace(/[[\]]/g, '') })),
    measures: MEASURES.map((k) => ({ name: k, label: LABELS[k], count: k === 'l' || k === 'neg' })),
    ratios: [
      { name: 'MU', label: 'Markup MU(%)', sql: 'SUM([g]) / NULLIF(SUM([c]), 0)', pct: true },
      { name: 'MD', label: 'Markdown MD(%)', sql: 'SUM([g]) / NULLIF(SUM([n]), 0)', pct: true },
      { name: 'SalesExGst', label: 'Sales ex-GST', sql: 'SUM([n]) - SUM([t])', pct: false },
      { name: 'TrueGM', label: 'True GM(%)', sql: '(SUM([n]) - SUM([t]) - SUM([c])) / NULLIF(SUM([n]) - SUM([t]), 0)', pct: true },
    ],
    info: [],
  }),
  section: (by) => ({
    dataset: () => 'main',
    fromDataset: (rows, ctx) => {
      const val = (f, r) => (f === 'Date' ? ctx.toIso(r.Date) : f === 'SalesTime' ? pad(parseInt(r.SalesTime, 10) || 0) : s(r[f]));
      return { rows: fromCube(rows, (r) => by.map((f) => val(f, r)).join('\u0001')).map((g) => ({ k: by.map((f) => val(f, g.r)), m: g.m })) };
    },
  }),
};

const report = {
  id: 'sdashboard',
  title: 'Sales dashboard',
  source: 'SDashBoard.rdl',
  params: {
    from: { type: 'date', required: true, notAfter: 'to' },
    to: { type: 'date', required: true },
    branch: { type: 'list' },
    div: { type: 'list' },
    dep: { type: 'list' },
    sup: { type: 'list' },
  },
  /** ERP integer dates + one bound parameter per selected filter value */
  async prepare(p, { runSql: run }) {
    const range = await erpRange(p.from, p.to, run);
    const bind = { intFromDate: [sql.Int, range.fromInt], intToDate: [sql.Int, range.toInt] };
    const lists = {};
    for (const k of ['branch', 'div', 'dep', 'sup']) {
      lists[k] = p[k].map((v, i) => { const n = `${k}${i}`; bind[n] = [sql.NVarChar(100), v]; return n; });
    }
    return { bind, lists, toIso: range.toIso, erpDate: await erpDateMode(run) };
  },
  sections,
  datasets,
  explore,
  reconcile,
};

export default report;

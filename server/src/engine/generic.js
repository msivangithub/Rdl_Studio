// Engine report object for a definition saved by RDL Studio (reports-data/<id>/report.json).
// Live mode: the report's own dataset query runs (sp_executesql) for the user's filters.
// Micro mode: if the DBA installed the SQL pack (rcq.<Report>_Agg) and only dates are filtered, the instant
// rcq.fn_<Report>_By functions are read instead.
import { sql } from '../db.js';
import { config } from '../config.js';
import { tenantKey, currentTenant } from '../tenant/context.js';
import { liveSql, microSql, cubeSql, exploreSql, isoDaysAgo, rewriteErpDate, layoutSql, LAYOUT_MAX_ROWS, datesUsed, commandWithFilters, microUsable } from './convert.js';
import { renderLayout } from '../../../shared/rdl/render.js';
import { layoutNeeds } from '../../../shared/rdl/layout.js';
import { erpDateMode } from '../erpDate.js';
import { ratioFn } from '../../../shared/ratio.js';

// A date the ERP returns as text (dbo.ConvertHBSDate -> '08-Jun-2026') that the app's plain-SQL date rewrite turned into
// a DATETIME lands in a text column as 'Jun  8 2026 12:00AM': show it the ERP's way again.
const MON = { Jan: 1, Feb: 1, Mar: 1, Apr: 1, May: 1, Jun: 1, Jul: 1, Aug: 1, Sep: 1, Oct: 1, Nov: 1, Dec: 1 };
const SQL_DT = /^([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d{4}) 12:00AM$/;
export const erpText = (v) => { if (typeof v !== 'string') return v; const m = v.match(SQL_DT); return m && MON[m[1]] ? `${m[2].padStart(2, '0')}-${m[1]}-${m[3]}` : v; };
const fixRows = (rs) => { for (const r of rs || []) for (const k in r) if (typeof r[k] === 'string' && r[k].endsWith('12:00AM')) r[k] = erpText(r[k]); return rs; };

const BIND = { date: () => sql.DateTime, list: () => sql.NVarChar(sql.MAX), int: () => sql.Int, float: () => sql.Float, bool: () => sql.Bit, string: () => sql.NVarChar(sql.MAX) };
const DATE_EXPR = /^=\s*(Today|Now)\s*\(\s*\)\s*$/i;

/** The opening value of each filter, from the RDL's Default Values (plain values, =Today(), or a query). */
function rdlDefaults(def, lists, fromQuery) {
  const out = {};
  for (const p of allParams(def)) {
    if (p.firm) continue; // the company the user is signed in to
    if (p.name === def.fromP || p.name === def.toP) continue; // the app's date range rule (DEFAULT_DAYS)
    const multi = p.multi ?? p.type === 'list';
    let vals;
    if (p.defaultFrom) {
      // "Get values from a query": the list's own dataset = every value in the list (SSRS ticks them all)
      if (p.defaultFrom.dataset === p.list) vals = multi ? ['All'] : (lists[p.name] || []).slice(0, 1).map((o) => o.value);
      else vals = fromQuery[p.name] || [];
    } else vals = (p.defaults || (p.default ? String(p.default).split(/\s*,\s*/) : [])).filter((v) => v != null);
    vals = vals.map((v) => (DATE_EXPR.test(String(v)) ? isoDaysAgo(0) : String(v))).filter((v) => !v.startsWith('=')); // other expressions: left to the user
    if (multi) {
      // no default in the RDL: nothing ticked, the user picks first (as SSRS asks for a value)
      out[p.name] = !vals.length ? '' : vals.some((v) => v.toLowerCase() === 'all') ? 'All' : vals.join(',');
    } else if (vals.length) {
      let v = vals[0];
      if (p.type === 'date') { const d = new Date(v); v = /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : Number.isNaN(d.getTime()) ? '' : isoDaysAgo(Math.round((Date.now() - d.getTime()) / 864e5)); }
      if (p.type === 'bool') v = /^(true|1)$/i.test(v) ? 'true' : 'false';
      if (v !== '') out[p.name] = v;
    }
  }
  return out;
}

/** the main dataset's parameters, then the ones only the screen / design use (Column Basket, FIRM) */
const allParams = (def) => [...def.params, ...(def.uiParams || [])];
const optionsOf = (rs, l) => (rs || []).map((r) => ({ value: String(r[l.valueField] ?? ''), label: String(r[l.labelField] ?? r[l.valueField] ?? '') }));

// a grouped value as text: dates as yyyy-mm-dd (time only when it is not midnight), not JavaScript's long form
function keyText(v) {
  if (v == null) return 'NA';
  if (v instanceof Date && !isNaN(v)) { const iso = v.toISOString(); return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' '); }
  return String(v);
}

export function genericReport(def) {
  const commands = new Map(); // date format -> the dataset query with the ERP date functions replaced
  const commandFor = (erp) => {
    const k = `${erp.mode}|${erp.epoch}|${erp.offset}`;
    if (!commands.has(k)) commands.set(k, rewriteErpDate(commandWithFilters(def), erp));
    return commands.get(k);
  };
  const ratios = def.ratios.map((r) => ({ name: r.name, f: ratioFn(r.sql) }));
  const dimsAll = [...new Set([...def.dims, ...(def.sub ? [def.sub] : [])])];
  const paramsDef = {};
  for (const p of allParams(def)) paramsDef[p.name] = { type: BIND[p.type] ? p.type : 'string', dataType: p.dataType, required: p.required, prompt: p.prompt, ...(p.uiOnly ? { uiOnly: true } : {}), ...(p.name === def.fromP && def.toP ? { notAfter: def.toP } : {}) };
  // interactive sort of the RDL design (UserSort on a header): which textbox, which way. Screen only: the dataset is reused.
  if (def.layout) paramsDef.__sort = { type: 'string', uiOnly: true, prompt: 'Sort' };
  // "All" of a list that has no All item: the whole list (per tenant, 10 min)
  const fullLists = new Map();
  async function fullList(p, run) {
    if (p.staticValues?.length) return p.staticValues.map((o) => String(o.value));
    const l = def.lookups.find((x) => x.param === p.name);
    if (!l) return null;
    const k = tenantKey() + '|' + p.name, hit = fullLists.get(k);
    if (hit && Date.now() - hit.at < 600000) return hit.v;
    const [rs] = await run(l.command, {});
    const v = optionsOf(rs, l).map((o) => o.value).filter((x) => x.toLowerCase() !== 'all');
    fullLists.set(k, { at: Date.now(), v });
    return v;
  }
  async function listBind(x, v, run) {
    if (v.length) return v.join(',');
    if (x.expandAll) { const all = await fullList(x, run); if (all?.length) return all.join(','); }
    return 'All';
  }
  const microCaches = new Map(); // per tenant: are the micro tables installed there?
  const infoText = (v) => (v == null ? null : String(v).replace(/^(\d{1,2}:\d{2}:\d{2})\.0+$/, '$1'));
  const measuresOf = (r) => ({
    ...Object.fromEntries([...def.measures, 'Lines', ...def.ratios.map((x) => x.name)].map((k) => [k, r[k] == null ? null : Number(r[k])])),
    ...Object.fromEntries((def.info || []).map((k) => [k, infoText(r[k])])),
  });
  const rows = (rs) => rs.map((r) => ({ k: r.Member == null ? 'NA' : erpText(String(r.Member)), m: measuresOf(r) }));
  const subRows = (rs) => rs.map((r) => ({ k: r.Member == null ? 'NA' : String(r.Member), site: r.Sub == null ? '' : String(r.Sub), m: measuresOf(r) }));

  // ---- shared dataset (live mode): the RDL query runs once, grouped by every dimension; sections are cut from it
  const empty = () => ({ Lines: 0, ...Object.fromEntries(def.measures.map((k) => [k, 0])) });
  const r4 = (v) => Math.round(v * 10000) / 10000;
  function group(all, by) {
    const out = new Map();
    for (const r of all) {
      const keys = by.map((f) => r[f]);
      const k = keys.join('\u0001');
      let g = out.get(k);
      if (!g) out.set(k, (g = { keys, s: empty(), info: {} }));
      for (const m of def.measures) g.s[m] += Number(r[m]) || 0;
      g.s.Lines += Number(r.Lines) || 0;
      for (const i of def.info || []) if (r[i] != null && (g.info[i] == null || String(r[i]).localeCompare(String(g.info[i]), undefined, { sensitivity: 'base', numeric: true }) > 0)) g.info[i] = r[i];
    }
    return [...out.values()].map((g) => {
      const v = { ...Object.fromEntries(Object.entries(g.s).map(([k, x]) => [k, r4(x)])), ...g.info };
      for (const x of ratios) v[x.name] = x.f(g.s);
      return { keys: g.keys, m: measuresOf(v) };
    });
  }

  async function prepare(p, { runSql: run }) {
    const bind = {};
    for (const x of def.params) {
      const v = p[x.name];
      bind[x.sqlName] = [(BIND[x.type] || BIND.string)(), x.type === 'list' ? await listBind(x, v, run) : x.type === 'date' ? (v ? new Date(v + 'T00:00:00Z') : null) : v];
    }
    // micro tables installed and only dates filtered → instant functions
    const onlyDates = def.params.every((x) => x.type === 'date' || (x.type === 'list' ? !p[x.name].length : p[x.name] == null));
    if (!microCaches.has(tenantKey())) microCaches.set(tenantKey(), { at: 0, ok: false });
    const microCache = microCaches.get(tenantKey());
    if (microUsable(def) && Date.now() - microCache.at > 60000) {
      try { const [[r]] = await run(`SELECT OBJECT_ID('rcq.${def.microName}_Agg', 'U') AS o, OBJECT_ID('rcq.fn_${def.microName}_By') AS f, OBJECT_ID('rcq.AppSetup', 'U') AS s`, {});
        // with the pre-run bookkeeping table present, use the micro tables only once their install + fill finished
        let done = true;
        if (r.s) { const [[x]] = await run(`SELECT COUNT(*) AS n FROM rcq.AppSetup WHERE Report = N'${def.microName}' AND Status = N'OK'`, {}); done = x.n > 0; }
        microCache.ok = !!(r.o && r.f) && done; }
      catch { microCache.ok = false; }
      microCache.at = Date.now();
    }
    const micro = microCache.ok && onlyDates && def.fromP && def.toP && !(def.info || []).length; // micro tables hold sums only
    const erp = await erpDateMode(run);
    const liveBind = { ...bind, __cmd: [sql.NVarChar(sql.MAX), commandFor(erp)] };
    if (micro) return { mode: 'micro', erpDate: erp, liveBind, bind: { __from: [sql.Date, p[def.fromP]], __to: [sql.Date, p[def.toP]] } };
    return { mode: 'live', erpDate: erp, liveBind, bind: liveBind };
  }

  const sections = {
    kpis: {
      sql: (ctx) => (ctx.mode === 'micro' ? microSql(def, 'kpis') : liveSql(def, 'kpis')), transform: ([rs], ctx) => ({ m: rows(rs)[0]?.m || {}, mode: ctx.mode }),
      dataset: (ctx) => (ctx.mode === 'live' ? 'main' : null),
      fromDataset: (all, ctx) => ({ m: group(all, [])[0]?.m || measuresOf(empty()), mode: ctx.mode }),
    },
    lookups: {
      noParams: true, ttlSeconds: 600,
      sql: [...def.lookups, ...(def.defaultLookups || [])].map((l) => l.command.replace(/;\s*$/, '')).join(';\n') || 'SELECT 1 AS none',
      transform: (rs) => {
        const out = {};
        def.lookups.forEach((l, i) => {
          out[l.param] = optionsOf(rs[i], l).filter((o) => o.value.toLowerCase() !== 'all');
        });
        // FIRM: the company this session reads (switching company = the login's company list)
        for (const p of allParams(def)) if (p.firm) {
          const t = currentTenant(), v = (p.firm === 'db' ? t?.conn?.database : t?.name) || config.sql.database || 'Default';
          out[p.name] = [{ value: v, label: v }];
        }
        for (const p of allParams(def)) if (p.staticValues?.length) out[p.name] = p.staticValues.map((o) => ({ value: String(o.value), label: String(o.label ?? o.value) })).filter((o) => o.value.toLowerCase() !== 'all');
        const fromQuery = {};
        (def.defaultLookups || []).forEach((l, i) => { fromQuery[l.param] = (rs[def.lookups.length + i] || []).map((r) => r[l.valueField]).filter((v) => v != null).map(String); });
        const defaults = rdlDefaults(def, out, fromQuery);
        for (const p of allParams(def)) if (p.firm) defaults[p.name] = out[p.name][0].value;
        // opens on today, like the RDLs (=Today()); DEFAULT_DAYS widens a From/To pair
        if (def.fromP) defaults[def.fromP] = def.toP ? isoDaysAgo(Math.max(0, config.defaultDays - 1)) : isoDaysAgo(0);
        if (def.toP) defaults[def.toP] = isoDaysAgo(0);
        return { lists: out, defaults };
      },
    },
  };
  // cascading lists: lookup-<param> runs the list's own dataset for the parent values (Bills of the ticked suppliers)
  for (const c of def.cascades || []) {
    const parents = c.deps.map((d) => allParams(def).find((x) => x.name === d.param));
    const child = allParams(def).find((x) => x.name === c.param);
    sections['lookup-' + c.param] = {
      ttlSeconds: 300,
      sql: c.command.replace(/;\s*$/, ''),
      bind: (ctx) => ctx.cascadeBind,
      transform: ([rs]) => {
        const all = optionsOf(rs, c);
        const list = all.filter((o) => o.value.toLowerCase() !== 'all');
        // default: "Get values from a query" on the same dataset = every value; plain values = those of them still listed
        let dflt = '';
        if (child?.defaultFrom?.dataset === c.dataset) dflt = 'All';
        else if (child?.defaults?.length) { const keep = child.defaults.filter((v) => v.toLowerCase() === 'all' || list.some((o) => o.value === v)); dflt = keep.some((v) => v.toLowerCase() === 'all') ? 'All' : keep.join(','); }
        if (!child?.multi && dflt === 'All') dflt = list[0]?.value ?? '';
        return { list, default: dflt };
      },
    };
    sections['lookup-' + c.param].prepareBind = async (p, run) => {
      const b = {};
      for (let i = 0; i < c.deps.length; i++) {
        const d = c.deps[i], x = parents[i], v = p[d.param];
        b[d.sqlName] = [(BIND[d.type] || BIND.string)(), d.type === 'list' ? await listBind(x, v, run) : d.type === 'date' ? (v ? new Date(v + 'T00:00:00Z') : null) : v];
      }
      return b;
    };
  }
  for (const f of def.dims) {
    sections['d-' + f] = {
      sql: (ctx) => (ctx.mode === 'micro' ? microSql(def, 'd-' + f) : liveSql(def, 'd-' + f)),
      transform: ([a, b], ctx) => ({ rows: rows(a), subRows: subRows(b || []), mode: ctx.mode }),
      dataset: (ctx) => (ctx.mode === 'live' ? 'main' : null),
      fromDataset: (all, ctx) => ({
        rows: group(all, [f]).map((g) => ({ k: g.keys[0], m: g.m })),
        subRows: def.sub && def.sub !== f ? group(all, [f, def.sub]).map((g) => ({ k: g.keys[0], site: g.keys[1], m: g.m })) : [],
        mode: ctx.mode,
      }),
    };
  }

  const datasets = { main: { sql: () => cubeSql(def, dimsAll), rows: ([rs]) => fixRows(rs) } };

  // ---- RDL design view: the report drawn as designed (tablix / matrix / charts), from its own dataset rows
  if (def.layout) {
    def.layout.needs = layoutNeeds(def.layout); // worked out again: reports saved by an older version get the fixes too
    const extras = def.layoutDatasets || [];
    const xCommands = new Map();
    const fieldTypes = new Map((def.layout.datasets[def.dataset]?.fields || []).map((f) => [f.name, f.type]));
    const typed = { on: true };
    datasets.layout = {
      sql: () => layoutSql(def, typed.on),
      rows: (rs) => {
        const main = rs[0] || [];
        if (main.length > LAYOUT_MAX_ROWS) throw Object.assign(new Error(`The report design needs more than ${LAYOUT_MAX_ROWS.toLocaleString('en-IN')} rows for these filters. Narrow the filters (LAYOUT_MAX_ROWS).`), { status: 413 });
        // TIME columns read as text come back as 09:27:22.0000000: show them like SSRS (09:27:22)
        for (const r of main) for (const k in r) if (typeof r[k] === 'string' && /^\d{1,2}:\d{2}:\d{2}\.0+$/.test(r[k])) r[k] = r[k].replace(/\.0+$/, '');
        fixRows(main);
        const data = { [def.dataset]: main };
        extras.forEach((x, i) => { data[x.name] = rs[1 + i] || []; });
        const lists = {};
        def.lookups.forEach((l, i) => { lists[l.param] = (rs[1 + extras.length + i] || []).map((r) => ({ value: String(r[l.valueField] ?? ''), label: String(r[l.labelField] ?? r[l.valueField] ?? '') })); });
        return { data, lists, length: main.length };
      },
    };
    const bindFor = (ctx) => {
      const b = { ...ctx.liveBind };
      extras.forEach((x, i) => {
        const k = `${ctx.erpDate?.mode}|${ctx.erpDate?.epoch}|${ctx.erpDate?.offset}|${i}`;
        if (!xCommands.has(k)) xCommands.set(k, rewriteErpDate(x.command, ctx.erpDate || {}));
        b['__x' + i] = [sql.NVarChar(sql.MAX), xCommands.get(k)];
      });
      return b;
    };
    datasets.layout.bind = bindFor;
    datasets.layout.ownLimit = true;
    // the RDL said Int32 / DateTime but the query returns something else: read every column as text instead
    datasets.layout.retryOn = (e) => { if (typed.on && /conver|Arithmetic overflow|out-of-range/i.test(e.message)) { typed.on = false; return true; } return false; };
    sections.layout = {
      title: 'Report (as designed)',
      dataset: () => 'layout', // live dataset always: the design needs the rows, not the micro sums
      fromDataset: (all, ctx) => {
        const params = {};
        for (const p of allParams(def)) {
          let v = ctx.p[p.name];
          const list = all.lists[p.name] || (p.staticValues || []).map((o) => ({ value: String(o.value), label: String(o.label) }));
          if (p.type === 'list' && (!v || !v.length)) v = list.map((o) => o.value).filter((x) => x.toLowerCase() !== 'all');
          const lab = (x) => list.find((o) => o.value === String(x))?.label ?? x;
          params[p.name] = { value: v, label: Array.isArray(v) ? v.map(lab) : lab(v), multi: p.type === 'list' };
        }
        // hidden login parameters of the RDL (TradeName, SqlDb): the company and the database this session reads, for titles
        const t = currentTenant(), db = t?.conn?.database || config.sql.database;
        for (const p of def.layout.params || []) {
          if (params[p.name]) continue;
          const v = /^(trade|firm|company)_?name$/i.test(p.name) ? t?.name || config.companyName || db : /^(sql)?(db|database)(name)?$/i.test(p.name) ? db : null;
          if (v) params[p.name] = { value: v, label: v, multi: false };
        }
        const out = renderLayout(def.layout, all.data, params, { mainDataset: def.dataset, weight: '__n', reportName: def.title, userSort: ctx.p.__sort });
        return { ...out, rows: all.length, types: Object.fromEntries(fieldTypes) };
      },
    };
  }

  // "Build your own view": any column of the report query on rows / columns, its measures as values
  const exploreDims = def.columns.map((c) => c.name).filter((n) => !n.startsWith('_unused') && !def.measures.includes(n));
  const explore = {
    fields: () => ({
      dims: exploreDims.map((n) => ({ name: n })),
      measures: [...def.measures, 'Lines'].map((n) => ({ name: n, count: n === 'Lines' })),
      ratios: def.ratios.map((r) => ({ name: r.name, sql: r.sql, pct: r.pct })),
      info: (def.info || []).map((n) => ({ name: n })),
    }),
    section: (by) => ({
      timeoutMs: config.engine.datasetTimeoutMs,
      bind: (ctx) => ctx.liveBind,
      sql: () => exploreSql(def, by),
      transform: ([rs]) => ({ rows: rs.map((r) => ({ k: by.map((f) => keyText(r[f])), m: measuresOf(r) })) }),
    }),
  };

  const report = {
    id: def.id, title: def.title, source: def.source, generic: true,
    params: paramsDef, prepare, sections, datasets, explore,
    meta: { dims: def.dims, sub: def.sub, measures: def.measures, info: def.info || [], ratios: def.ratios.map((r) => ({ name: r.name, pct: r.pct, sql: r.sql })),
      // every RDL parameter the filter bar shows, in the RDL's order, with its SSRS properties
      params: (def.paramOrder || allParams(def).map((p) => p.name)).map((n) => allParams(def).find((p) => p.name === n)).filter(Boolean)
        .map(({ name, type, dataType, prompt, required, list, staticValues, multi, hidden, internal, nullable, allowBlank, firm, uiOnly, cascade }) => ({
          name, type, dataType, prompt, required, choices: !!(list || staticValues?.length), staticValues, multi: multi ?? type === 'list', hidden: !!hidden, internal: !!internal,
          nullable: !!nullable, allowBlank: !!allowBlank, ...(firm ? { firm: true } : {}), ...(uiOnly ? { uiOnly: true } : {}), ...(cascade ? { cascade } : {}) })), layout: !!def.layout, layoutRegions: def.layout?.regions || [], fromP: def.fromP, toP: def.toP, datesUsed: datesUsed(def), display: def.display || {}, hideSections: def.hideSections || [], findings: def.findings, savedAt: def.savedAt, designer: def.designer ? { savedAt: def.designer.savedAt, by: def.designer.by } : null },
    async reconcile(ctx, { signal, query, runSection, runSql }) {
      const checks = [];
      const kp = (await runSection(report, 'kpis', query, signal)).data.m;
      if (ctx.mode === 'live') { // the shared dataset against the report query summed straight in SQL (independent of the app's maths)
        const [[direct]] = await runSql(liveSql(def, 'kpis'), ctx.bind, { signal, timeoutMs: config.engine.datasetTimeoutMs });
        for (const k of [...def.measures, 'Lines']) {
          const e = Number(direct[k]) || 0, a = kp[k] || 0, diff = a - e;
          checks.push({ check: 'Headline = report query summed in SQL', measure: k, expected: e, actual: a, diff: Math.round(diff * 100) / 100, status: Math.abs(diff) <= 0.01 ? 'pass' : 'FAIL' });
        }
      }
      for (const f of def.dims) {
        const d = (await runSection(report, 'd-' + f, query, signal)).data;
        for (const k of [...def.measures, 'Lines']) {
          const s = d.rows.reduce((t, r) => t + (r.m[k] || 0), 0), diff = s - (kp[k] || 0);
          checks.push({ check: `Σ by ${f} = headline`, measure: k, expected: kp[k] || 0, actual: s, diff: Math.round(diff * 100) / 100, status: Math.abs(diff) <= 0.01 ? 'pass' : 'FAIL' });
        }
      }
      const failed = checks.filter((c) => c.status === 'FAIL').length;
      return { ok: !failed, failed, warnings: 0, params: ctx.p, at: new Date().toISOString(), mode: ctx.mode, checks };
    },
  };
  return report;
}

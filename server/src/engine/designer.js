// Report Designer: edit a converted report without touching code (the browser's MS Report Builder).
//   GET    /api/designer/:id              the editable model (parameters, datasets, columns, extra filters)
//   POST   /api/designer/:id              save: report.json on disk + RC26masterDB (webapp.ReportDefinition), live at once
//   POST   /api/designer/:id/test         run one dataset's SQL with parameter values: first 10 rows, columns, or the error
//   POST   /api/designer/:id/check        SQL Server 2008 R2 check of every SQL in the model (no database)
//   GET    /api/designer/:id/history      earlier versions;  GET /api/designer/:id/history/:hid  one of them (model)
//   POST   /api/designer/:id/restore/:hid put an earlier version back
// The model maps 1:1 to SSRS's Report Parameter Properties / Dataset Properties. Saving rebuilds the lists, cascades,
// "All" handling and the #raw column list from it, writes report.json (earlier one kept in history), re-writes the
// section SQL files and replaces the report in the running app. `npm run regenerate` keeps these edits (def.designer).
import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { isStudioAdmin } from '../tenant/auth.js';
import { check2008 } from '../../../shared/sql2008.js';
import { resultColumns } from '../../../shared/rdl/sqlColumns.js';
import { rewriteIn, rewriteInStrict, rewriteErpDate, commandWithFilters, SQLT, isoDaysAgo } from './convert.js';
import { DATA_DIR, writeDefinition } from './store.js';
import { addGeneric } from './registry.js';
import { genericReport } from './generic.js';
import { afterSave, dbHistory, keepLocalHistory, dbStatus } from './defStore.js';
import { getPool, sql } from '../db.js';
import { erpDateMode } from '../erpDate.js';

const DT = { DateTime: 'date', Integer: 'int', Float: 'float', Boolean: 'bool', String: 'string' };
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,99}$/;
const isTodayExpr = (v) => /^=\s*(Today|Now)\s*\(\s*\)\s*$/i.test(String(v));
const NUM_TYPES = /int|decimal|numeric|money|float|real/i;

/** the fields the designer manages: a regenerate from the RDL puts these back after converting */
export const DESIGNER_FIELDS = ['title', 'params', 'uiParams', 'paramOrder', 'command', 'columns', 'columnOrder', 'lookups', 'defaultLookups', 'cascades', 'layoutDatasets',
  'measures', 'dims', 'sub', 'info', 'fromP', 'toP', 'display', 'extraFilters', 'funcs', 'hideSections'];

const strip = (s) => String(s || '').replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').replace(/N?'(?:[^']|'')*'/g, "''");
/** @names a SQL text reads that it does not DECLARE itself (the dataset's parameters) */
export function sqlParams(text) {
  const s = strip(text);
  const declared = new Set();
  for (const m of s.matchAll(/\bDECLARE\s+([^;]*?)(?=;|\bSELECT\b|\bSET\b|\bINSERT\b|\bIF\b|\bWITH\b|$)/gis)) for (const v of m[1].matchAll(/@(\w+)\s+(?:AS\s+)?(?:TABLE|\w)/gi)) declared.add(v[1].toLowerCase());
  const out = new Map();
  for (const m of s.matchAll(/(?<![@\w])@(\w+)/g)) { const k = m[1].toLowerCase(); if (!declared.has(k) && !out.has(k)) out.set(k, m[1]); }
  return [...out.values()];
}

/* ---------------- report.json -> model ---------------- */
export function toModel(def) {
  const all = [...def.params, ...(def.uiParams || [])];
  const order = def.paramOrder || all.map((p) => p.name);
  const params = [...order.map((n) => all.find((p) => p.name === n)).filter(Boolean), ...all.filter((p) => !order.includes(p.name))].map((p) => {
    const defs = (p.defaults || []).map(String);
    const defaultsKind = p.defaultFrom ? 'dataset' : !defs.length ? 'none' : defs.length === 1 && isTodayExpr(defs[0]) ? 'today' : defs.some((v) => v.toLowerCase() === 'all') ? 'all' : 'static';
    const ds = p.list && p.list !== 'static' ? p.list : '';
    return {
      name: p.name, sqlName: p.sqlName || '', prompt: p.prompt || p.name, dataType: p.dataType || 'String', multi: !!p.multi,
      allowBlank: !!p.allowBlank, nullable: !!p.nullable, visibility: p.internal ? 'internal' : p.hidden ? 'hidden' : 'visible',
      listSource: ds ? 'dataset' : p.staticValues?.length ? 'static' : 'none',
      staticValues: (p.staticValues || []).map((o) => ({ label: String(o.label ?? o.value), value: String(o.value) })),
      dataset: ds, valueField: p.valueField || '', labelField: p.labelField || '',
      defaultsKind, defaults: defaultsKind === 'static' ? defs : [], defaultDataset: p.defaultFrom?.dataset || '', defaultField: p.defaultFrom?.valueField || '',
      firm: p.firm || '', uiOnly: !!p.uiOnly,
    };
  });
  const datasets = [{ name: def.dataset, role: 'main', command: def.command, fields: def.columns.map((c) => c.name).filter((n) => !n.startsWith('_unused')) }];
  const addDs = (name, command, role) => { if (name && !datasets.some((d) => d.name === name)) datasets.push({ name, role, command, fields: resultColumns(command) || [] }); };
  for (const l of def.lookups || []) addDs(l.dataset, l.command, 'list');
  for (const l of def.defaultLookups || []) addDs(l.dataset, l.command, 'list');
  for (const c of def.cascades || []) addDs(c.dataset, c.command, 'list');
  for (const x of def.layoutDatasets || []) addDs(x.name, x.command, 'layout');
  const kindOf = (n) => (def.measures.includes(n) ? 'measure' : def.dims.includes(n) ? 'dim' : (def.info || []).includes(n) ? 'info' : 'field');
  // display order: measures, dims, info in their own order, then the rest in SQL order
  const names = def.columns.map((c) => c.name).filter((n) => !n.startsWith('_unused'));
  const ordered = [...def.measures, ...def.dims, ...(def.info || []), ...names].filter((n, i, a) => names.includes(n) && a.indexOf(n) === i);
  const columns = ordered.map((n) => ({ name: n, kind: kindOf(n) }));
  return {
    id: def.id, title: def.title, source: def.source, savedAt: def.savedAt, designer: def.designer ? { savedAt: def.designer.savedAt, by: def.designer.by } : null,
    params, datasets, columns, sub: def.sub || '', fromP: def.fromP || '', toP: def.toP || '',
    display: def.display || {}, extraFilters: def.extraFilters || [], hideSections: def.hideSections || [],
    sections: ['kpis', ...def.dims.map((d) => 'd-' + d)], ratios: (def.ratios || []).map((r) => r.name),
    layout: !!def.layout,
  };
}

/* ---------------- model -> report.json ---------------- */
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

export function fromModel(def, m) {
  const errors = [];
  const main = (m.datasets || []).find((d) => d.role === 'main');
  if (!main || !String(main.command || '').trim()) throw bad('The main dataset needs its SQL.');
  const dsByName = new Map((m.datasets || []).map((d) => [d.name, d]));
  for (const d of m.datasets || []) if (!IDENT.test(d.name || '')) errors.push(`Dataset name “${d.name}”: letters, digits and _ only.`);

  // ---- parameters
  const seen = new Set();
  for (const p of m.params || []) {
    if (!IDENT.test(p.name || '')) errors.push(`Parameter name “${p.name}”: letters, digits and _ only, starting with a letter.`);
    if (seen.has(String(p.name).toLowerCase())) errors.push(`Parameter “${p.name}” is there twice.`);
    seen.add(String(p.name).toLowerCase());
    if (p.listSource === 'dataset' && !p.firm && !dsByName.has(p.dataset)) errors.push(`Parameter “${p.name}”: its list dataset “${p.dataset}” does not exist.`);
    if (p.listSource === 'static' && !(p.staticValues || []).length) errors.push(`Parameter “${p.name}”: add at least one available value, or pick “None”.`);
    if (p.dataType === 'DateTime' && p.multi) errors.push(`Parameter “${p.name}”: a date cannot take multiple values here.`);
  }
  const filters = (m.extraFilters || []).map((f, i) => ({ id: f.id || 'f' + (i + 1), label: String(f.label || '').trim(), param: f.param, sql: String(f.sql || '').trim(), target: f.target === 'query' ? 'query' : 'result', position: Number(f.position) || 0 }));
  for (const f of filters) {
    if (!(m.params || []).some((p) => p.name === f.param)) errors.push(`Filter “${f.label || f.param}”: pick the parameter it reads.`);
    if (!f.sql) errors.push(`Filter “${f.label || f.param}”: write its SQL condition, e.g. AND SiteCode IN (@Site).`);
    else if (/;|\b(INSERT|UPDATE|DELETE|DROP|ALTER|EXEC|EXECUTE|CREATE|TRUNCATE|MERGE|GRANT)\b/i.test(strip(f.sql))) errors.push(`Filter “${f.label || f.param}”: a filter is one condition (no ; and no INSERT / UPDATE / DELETE / EXEC …).`);
  }
  if (errors.length) throw Object.assign(bad(errors.join('\n')), { errors });

  const mainParams = new Set(sqlParams(main.command).map((x) => x.toLowerCase()));
  const filterParams = new Set(filters.map((f) => f.param));
  const toDef = (p) => {
    const dataType = DT[p.dataType] ? p.dataType : 'String';
    const multi = !!p.multi;
    const type = multi ? 'list' : DT[dataType];
    const hidden = p.visibility === 'hidden', internal = p.visibility === 'internal';
    const staticValues = p.listSource === 'static' ? (p.staticValues || []).filter((o) => String(o.value ?? '') !== '').map((o) => ({ value: String(o.value), label: String(o.label || o.value) })) : [];
    const list = p.listSource === 'dataset' ? p.dataset : staticValues.length ? 'static' : '';
    const ds = p.listSource === 'dataset' ? dsByName.get(p.dataset) : null;
    const valueField = ds ? p.valueField || ds.fields?.[0] || '' : '';
    const labelField = ds ? p.labelField || valueField : '';
    let defaults = [], defaultFrom = null;
    if (p.defaultsKind === 'today') defaults = ['=Today()'];
    else if (p.defaultsKind === 'all') defaults = ['All'];
    else if (p.defaultsKind === 'static') defaults = (p.defaults || []).map(String).filter((v) => v !== '');
    else if (p.defaultsKind === 'dataset' && p.defaultDataset) defaultFrom = { dataset: p.defaultDataset, valueField: p.defaultField || dsByName.get(p.defaultDataset)?.fields?.[0] || '' };
    const hasList = !!list;
    const sqlName = p.sqlName && IDENT.test(p.sqlName) ? p.sqlName : p.name;
    const bound = mainParams.has(sqlName.toLowerCase()) || filterParams.has(p.name);
    const out = {
      name: p.name, sqlName: bound ? sqlName : null, type, dataType, multi, nullable: !!p.nullable, allowBlank: !!p.allowBlank, hidden, internal,
      prompt: String(p.prompt || p.name).trim(), required: !hidden && !internal && !multi && !p.nullable && (type === 'date' || hasList),
      list, valueField, labelField, staticValues, defaults, defaultFrom, default: defaults.join(','),
    };
    if (!bound) { out.uiOnly = true; out.required = false; }
    if (p.firm) { Object.assign(out, { firm: p.firm, type: 'string', multi: false, required: false, list: p.dataset || '', valueField: p.valueField || '', labelField: p.labelField || '' }); if (p.defaultDataset) out.defaultFrom = { dataset: p.defaultDataset, valueField: p.defaultField || '' }; }
    return out;
  };
  const allDefs = (m.params || []).map(toDef);
  const params = allDefs.filter((p) => p.sqlName), uiParams = allDefs.filter((p) => !p.sqlName && !p.hidden && !p.internal);
  const missing = [...mainParams].filter((n) => !params.some((p) => p.sqlName.toLowerCase() === n));
  if (missing.length) throw bad(`The main dataset reads @${missing.join(', @')} but no parameter has that name. Add the parameter (Parameters tab) or change the SQL.`);
  // a filter-only parameter keeps "All" as All (the filter is skipped) instead of the whole list
  const command = rewriteIn(main.command.trim(), params);

  // ---- lists, defaults from queries, cascades, design datasets
  const lookups = [], defaultLookups = [], cascades = [];
  for (const p of allDefs) {
    if (p.firm) continue; // the company / database the session reads: no list query of its own
    if (p.list && p.list !== 'static') {
      const ds = dsByName.get(p.list), dsParams = sqlParams(ds.command);
      if (!dsParams.length) lookups.push({ param: p.name, dataset: ds.name, command: ds.command.trim(), valueField: p.valueField, labelField: p.labelField });
      else {
        const deps = dsParams.map((v) => { const dp = allDefs.find((x) => (x.sqlName || x.name).toLowerCase() === v.toLowerCase() || x.name.toLowerCase() === v.toLowerCase()); return dp ? { sqlName: v, param: dp.name, type: dp.type } : null; });
        if (deps.some((x) => !x)) throw bad(`Dataset ${ds.name} (list of ${p.name}) reads ${dsParams.map((x) => '@' + x).join(', ')}: each must be a parameter of this report.`);
        if (deps.some((x) => x.param === p.name)) throw bad(`Dataset ${ds.name} cannot read its own parameter @${p.name}.`);
        p.cascade = deps.map((x) => x.param);
        cascades.push({ param: p.name, dataset: ds.name, command: rewriteInStrict(ds.command.trim(), deps), valueField: p.valueField, labelField: p.labelField, deps });
      }
    }
    if (p.defaultFrom && p.defaultFrom.dataset !== p.list) {
      const ds = dsByName.get(p.defaultFrom.dataset);
      if (ds && !sqlParams(ds.command).length) defaultLookups.push({ param: p.name, dataset: ds.name, command: ds.command.trim(), valueField: p.defaultFrom.valueField });
    }
  }
  // "All" of a list with no All item: send every value (as SSRS does), unless the SQL has its own All branch
  for (const p of allDefs) {
    delete p.expandAll;
    if (p.type !== 'list' || p.cascade || (p.sqlName && !mainParams.has(p.sqlName.toLowerCase()))) continue; // filter-only: All = skip the filter
    const ds = p.list && p.list !== 'static' ? dsByName.get(p.list) : null;
    const listHasAll = p.staticValues.some((o) => String(o.value).toLowerCase() === 'all') || (ds ? /'all'/i.test(ds.command) : false);
    const shortcut = new RegExp(`@${p.sqlName}\\s*=\\s*N?'All'`, 'i').test(command);
    if (!listHasAll && !shortcut && (p.staticValues.length || ds)) p.expandAll = true;
  }
  const known = new Set(params.map((p) => p.sqlName.toLowerCase()));
  const layoutDatasets = (m.datasets || []).filter((d) => d.role === 'layout').map((d) => {
    const ps = sqlParams(d.command);
    const unknown = ps.filter((x) => !known.has(x.toLowerCase()));
    if (unknown.length) throw bad(`Dataset ${d.name} reads @${unknown.join(', @')}, which the main dataset does not read.`);
    return { name: d.name, command: rewriteIn(d.command.trim(), params), params: ps };
  });

  // ---- columns: the #raw table must match the SQL's result columns, in order
  const cols = m.columns || [];
  const kind = new Map(cols.map((c) => [c.name, c.kind]));
  // the names the report already uses for those positions (RDL field names, e.g. "itemcode" for SQL "Itemcode")
  const norm = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
  const oldCols = def.columns.map((c) => c.name);
  const sameSql = command === def.command;
  let parsed = resultColumns(command);
  if (parsed) parsed = parsed.map((n, i) => (sameSql && oldCols[i] && norm(oldCols[i]) === norm(n) ? oldCols[i] : oldCols.find((o) => o === n) || oldCols.find((o) => norm(o) === norm(n)) || n));
  const order = parsed || (sameSql ? oldCols.map((n) => (n.startsWith('_unused') ? null : n)) : null) || main.fields || cols.map((c) => c.name);
  const lower = new Map(order.filter(Boolean).map((n) => [n.toLowerCase(), n]));
  const unknownCols = cols.filter((c) => c.kind !== 'field' && !lower.has(c.name.toLowerCase())).map((c) => c.name);
  if (unknownCols.length) throw bad(`Columns ${unknownCols.join(', ')} are not returned by the main dataset's SQL${parsed ? '' : ' (press Test SQL to read its columns)'}. Add them to the SELECT, or remove them from the Columns tab.`);
  const byName = (list) => list.map((c) => lower.get(c.name.toLowerCase())).filter(Boolean);
  const measures = byName(cols.filter((c) => c.kind === 'measure'));
  const dims = byName(cols.filter((c) => c.kind === 'dim'));
  const info = byName(cols.filter((c) => c.kind === 'info'));
  const columns = sameSql && !parsed ? def.columns.map((c) => ({ name: c.name, type: measures.includes(c.name) ? 'DECIMAL(19,4)' : 'NVARCHAR(4000)' }))
    : order.map((n, i) => (n ? { name: n, type: measures.includes(n) ? 'DECIMAL(19,4)' : 'NVARCHAR(4000)' } : { name: `_unused${i + 1}`, type: 'NVARCHAR(4000)' }));
  void kind;
  const sub = m.sub && dims.includes(m.sub) ? m.sub : m.sub && order.includes(m.sub) ? m.sub : '';
  const fromP = params.find((p) => p.name === m.fromP && p.type === 'date')?.name || '';
  const toP = params.find((p) => p.name === m.toP && p.type === 'date')?.name || '';
  // ratios that still find their measures
  const ratios = (def.ratios || []).filter((r) => [...String(r.sql).matchAll(/\[(\w+)\]/g)].every((x) => measures.includes(x[1])));

  const paramOrder = (m.params || []).map((p) => p.name).filter((n) => [...params, ...uiParams].some((p) => p.name === n));
  // extra filters: position = place on the filter bar
  for (const f of [...filters].sort((a, b) => a.position - b.position)) {
    const i = paramOrder.indexOf(f.param);
    if (i >= 0 && f.position > 0) { paramOrder.splice(i, 1); paramOrder.splice(Math.min(f.position - 1, paramOrder.length), 0, f.param); }
    const p = params.find((x) => x.name === f.param);
    if (p && f.label) p.prompt = f.label;
  }
  const funcs = new Map();
  for (const t of [command, ...lookups.map((l) => l.command), ...cascades.map((c) => c.command)]) for (const x of strip(t).matchAll(/\bdbo\s*\.\s*\[?(\w+)\]?\s*\(/gi)) funcs.set(x[1].toLowerCase(), x[1]);

  const display = {};
  for (const [sec, cols2] of Object.entries(m.display || {})) {
    const o = {};
    for (const [k, v] of Object.entries(cols2 || {})) {
      const x = {};
      if (v.label) x.label = String(v.label).slice(0, 120);
      if (v.format) x.format = String(v.format).slice(0, 40);
      if (Number(v.width) > 0) x.width = Math.min(800, Number(v.width));
      if (v.visible === false) x.visible = false;
      if (Object.keys(x).length) o[k] = x;
    }
    if (Object.keys(o).length) display[sec] = o;
  }
  return {
    ...def,
    title: String(m.title || def.title).trim() || def.title,
    command, columns, columnOrder: parsed ? 'sql' : 'designer',
    params, uiParams, paramOrder, lookups, defaultLookups, cascades, layoutDatasets,
    measures, dims, sub, info, ratios, fromP, toP, display, extraFilters: filters,
    hideSections: (m.hideSections || []).filter((s) => typeof s === 'string'),
    funcs: [...funcs.values()],
  };
}

/** every SQL text of a model, for the 2008 check */
export function modelSql(m) {
  return [...(m.datasets || []).map((d) => ({ where: `Dataset ${d.name}`, text: d.command || '' })), ...(m.extraFilters || []).map((f) => ({ where: `Filter ${f.label || f.param}`, text: f.sql || '' }))];
}

/* ---------------- routes ---------------- */
export function designerRouter(reports) {
  const r = Router();
  const who = (req) => req.session?.user?.login || (config.multiTenant ? null : 'single-database');
  r.use((req, res, next) => {
    if (!config.multiTenant || isStudioAdmin(req.session?.user)) return next();
    res.status(403).json({ error: 'Only RDL Studio administrators (STUDIO_ADMINS) can open the Report Designer' });
  });
  const load = (id) => {
    if (!/^rdl-[a-z0-9-]+$/.test(id)) throw bad('Only reports converted from RDL can be designed here.');
    const f = path.join(DATA_DIR, id, 'report.json');
    if (!fs.existsSync(f)) throw Object.assign(new Error('Unknown report'), { status: 404 });
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  };

  r.get('/:id', async (req, res, next) => {
    try {
      const model = toModel(load(req.params.id));
      const storage = await dbStatus().catch((e) => ({ ready: false, message: e.message }));
      res.json({ ...model, storage });
    } catch (e) { next(e); }
  });

  r.post('/:id/check', (req, res) => {
    const hits = modelSql(req.body || {}).flatMap((s) => check2008(s.text).map((h) => ({ where: s.where, ...h })));
    res.json({ ok: !hits.length, hits });
  });

  r.post('/:id', async (req, res, next) => {
    try {
      const old = load(req.params.id), m = req.body || {};
      const hits = modelSql(m).flatMap((s) => check2008(s.text).map((h) => ({ where: s.where, ...h })));
      if (hits.length && !m.allowNewerSql) return res.status(400).json({ error: 'This SQL needs SQL Server 2012 or newer and would fail on SQL Server 2008 R2:\n' + hits.map((h) => `${h.where} line ${h.line}: ${h.rule}`).join('\n'), code: 'SQL2008', hits });
      const def = fromModel(old, m);
      const by = who(req);
      def.savedAt = new Date().toISOString();
      def.designer = { savedAt: def.savedAt, by, overrides: Object.fromEntries(DESIGNER_FIELDS.map((k) => [k, def[k]])) };
      try { genericReport(def); } catch (e) { throw bad('The app could not load this definition: ' + e.message); }
      keepLocalHistory(def.id, 'designer');
      addGeneric(reports, def);
      const files = writeDefinition(def);
      const db = await afterSave(def.id, { by, note: String(m.note || 'Report Designer').slice(0, 400) });
      res.json({ ok: true, model: toModel(def), files, db });
    } catch (e) { next(e); }
  });

  // Test SQL: one dataset, with the values from the designer's parameter boxes. First 10 rows only.
  r.post('/:id/test', async (req, res, next) => {
    try {
      const def = load(req.params.id), b = req.body || {};
      const text = String(b.command || '');
      if (!text.trim()) throw bad('No SQL to test.');
      const values = b.values || {}, ptypes = b.params || [];
      const names = sqlParams(text);
      const pool = await getPool();
      const erp = await erpDateMode((t, bind) => runPlain(pool, t, bind));
      const listP = ptypes.filter((p) => p.multi).map((p) => ({ type: 'list', sqlName: p.sqlName || p.name }));
      const cmd = rewriteErpDate(commandWithFilters({ ...def, extraFilters: [] }, b.role === 'main' ? rewriteIn(text, listP) : rewriteInStrict(text, listP.filter((x) => names.some((n) => n.toLowerCase() === x.sqlName.toLowerCase())))), erp);
      const decl = [], bind = {};
      for (const n of names) {
        const p = ptypes.find((x) => (x.sqlName || x.name).toLowerCase() === n.toLowerCase()) || { dataType: 'String' };
        const t = p.multi ? 'list' : DT[p.dataType] || 'string';
        let v = values[p.name ?? n];
        if (v == null || v === '') v = t === 'date' ? isoDaysAgo(0) : t === 'list' ? 'All' : null;
        // "All" of a list the SQL has no All branch for (Site = Branchid IN (@Branch)): every value, as the report sends it
        if (t === 'list' && String(v).toLowerCase() === 'all' && p.expandAll !== false) {
          const sp = [...def.params, ...(def.uiParams || [])].find((x) => x.name === p.name);
          const l = (def.lookups || []).find((x) => x.param === p.name);
          if (sp?.expandAll && sp.staticValues?.length) v = sp.staticValues.map((o) => o.value).filter((x) => String(x).toLowerCase() !== 'all').join(',');
          else if (sp?.expandAll && l) { const [rs] = await runPlain(pool, l.command, {}); v = rs.map((x) => String(x[l.valueField] ?? '')).filter((x) => x && x.toLowerCase() !== 'all').join(',') || 'All'; }
        }
        if (t === 'date' && v) v = new Date(String(v).slice(0, 10) + 'T00:00:00Z');
        if (t === 'int' && v != null) v = Math.trunc(Number(v));
        if (t === 'float' && v != null) v = Number(v);
        if (t === 'bool' && v != null) v = /^(true|1)$/i.test(String(v));
        decl.push(`@${n} ${SQLT[t]}`);
        bind[n] = [t === 'date' ? sql.DateTime : t === 'int' ? sql.Int : t === 'float' ? sql.Float : t === 'bool' ? sql.Bit : sql.NVarChar(sql.MAX), v];
      }
      bind.__cmd = [sql.NVarChar(sql.MAX), cmd];
      const t0 = Date.now();
      const out = await streamFirst(pool, `EXEC sp_executesql @__cmd${decl.length ? `, N'${decl.join(', ')}', ${names.map((n) => `@${n} = @${n}`).join(', ')}` : ''};`, bind, Number(b.max) || 10, config.engine.timeoutMs);
      const hits = check2008(text);
      res.json({ ...out, ms: Date.now() - t0, params: names, compat2008: hits, parsedColumns: resultColumns(text) });
    } catch (e) {
      if (e.status) return next(e);
      res.json({ ok: false, error: e.message, number: e.number, lineNumber: e.lineNumber });
    }
  });

  r.get('/:id/history', async (req, res, next) => { try { res.json(await dbHistory(req.params.id)); } catch (e) { next(e); } });
  r.get('/:id/history/:hid', async (req, res, next) => {
    try { const h = await dbHistory(req.params.id, req.params.hid); if (!h) return res.status(404).json({ error: 'No such version' }); res.json(toModel(JSON.parse(h.json))); } catch (e) { next(e); }
  });
  r.post('/:id/restore/:hid', async (req, res, next) => {
    try {
      const h = await dbHistory(req.params.id, req.params.hid);
      if (!h) return res.status(404).json({ error: 'No such version' });
      const def = JSON.parse(h.json);
      if (def.id !== req.params.id) throw bad('That version belongs to another report.');
      def.savedAt = new Date().toISOString();
      keepLocalHistory(def.id, 'before-restore');
      writeDefinition(def);
      addGeneric(reports, def);
      const db = await afterSave(def.id, { by: who(req), note: 'restored version ' + req.params.hid });
      res.json({ ok: true, model: toModel(def), db });
    } catch (e) { next(e); }
  });
  return r;
}

function runPlain(pool, text, bind) {
  const q = pool.request();
  for (const [k, [t, v]] of Object.entries(bind || {})) q.input(k, t, v);
  return q.query(text).then((r) => r.recordsets);
}

/** first n rows of the last result set, then cancel: a test never pulls a whole report */
function streamFirst(pool, text, bind, n, timeoutMs) {
  return new Promise((resolve, reject) => {
    const q = pool.request();
    q.stream = true;
    for (const [k, [t, v]] of Object.entries(bind)) q.input(k, t, v);
    let cols = [], rows = [], sets = 0, total = 0, done = false, cancelled = false;
    const timer = setTimeout(() => { cancelled = true; q.cancel(); }, timeoutMs);
    q.on('recordset', (c) => { sets++; cols = Object.values(c).sort((a, b) => a.index - b.index).map((x) => ({ name: x.name, type: x.type?.declaration || String(x.type?.name || ''), numeric: NUM_TYPES.test(x.type?.declaration || '') })); rows = []; total = 0; });
    q.on('row', (r) => { total++; if (rows.length < n) rows.push(r); else if (!cancelled) { cancelled = true; q.cancel(); } });
    q.on('error', (e) => { if (cancelled && /cancel/i.test(e.message)) return; if (!done) { done = true; clearTimeout(timer); reject(e); } });
    q.on('done', () => { if (done) return; done = true; clearTimeout(timer); resolve({ ok: true, columns: cols, rows, more: cancelled, rowCount: cancelled ? null : total, resultSets: sets }); });
    q.query(text);
  });
}

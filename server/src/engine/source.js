// "SQL files" panel (v2.7.1): everything SQL behind one converted report, read-only, for every user.
//   GET /api/reports/:id/source              -> tree: RDL datasets (original SQL), the query as the app runs it,
//                                               section SQL files, SQL pack, source RDL, database objects it calls
//   GET /api/reports/:id/source/object?name= -> the definition of one procedure / function it calls (OBJECT_DEFINITION)
// File bodies come from GET /api/studio/:id/files/<path> (already open to every signed-in user).
import fs from 'node:fs';
import path from 'node:path';
import sql from 'mssql';
import { DATA_DIR, listFiles } from './store.js';
import { readReport } from '../../../shared/rdl/studio.js';
import { hasMaster, dbGet } from './defStore.js';
import { runSql } from './runner.js';

// the hand-built Sales dashboard (#/sdashboard) is the RDL SDashBoard converted as rdl-sdashboard
const ALIAS = { sdashboard: 'rdl-sdashboard' };
export const folderOf = (id) => ALIAS[id] || id;

const IDENT = /^(\[?[A-Za-z_][\w$#@]*\]?\.)?\[?[A-Za-z_][\w$#@]*\]?$/;
const clean = (n) => String(n || '').trim().replace(/;$/, '');

/** procedures / functions the SQL calls: EXEC x, dbo.fn(…), and stored-procedure datasets */
function objectsIn(texts, funcs = []) {
  const out = new Map();
  const add = (n, how) => { n = clean(n); if (!n || !IDENT.test(n) || /^sp_executesql$/i.test(n.replace(/^.*\./, ''))) return; const k = n.replace(/[[\]]/g, '').toLowerCase(); if (!out.has(k)) out.set(k, { name: n.replace(/[[\]]/g, ''), how }); };
  for (const t of texts) {
    const s = String(t || '').replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of s.matchAll(/\bexec(?:ute)?\s+(?:@\w+\s*=\s*)?([\w.[\]$#@]+)/gi)) add(m[1], 'procedure');
    for (const m of s.matchAll(/\b((?:\[?dbo\]?|\[?\w+\]?)\.\[?(?:fn|udf|f_)\w*\]?)\s*\(/gi)) add(m[1], 'function');
  }
  for (const f of funcs) add(String(f).includes('.') ? f : 'dbo.' + f, 'function');
  return [...out.values()];
}

async function sourceText(id) {
  const dir = path.join(DATA_DIR, id);
  for (const n of ['source.rdl', 'source.sql']) { const p = path.join(dir, n); if (fs.existsSync(p)) return { name: n, text: fs.readFileSync(p, 'utf8'), from: 'file' }; }
  if (hasMaster()) { try { const d = await dbGet(id); if (d?.source) return { name: d.sourceName || 'source.rdl', text: d.source, from: 'db' }; } catch { /* master DB not reachable */ } }
  return null;
}

const cache = new Map(); // id -> { mtime, value }

export async function reportSource(id0) {
  const id = folderOf(id0);
  const dir = path.join(DATA_DIR, id);
  if (!/^rdl-[a-z0-9-]+$/.test(id) || !fs.existsSync(path.join(dir, 'report.json'))) throw Object.assign(new Error('This report has no converted SQL files'), { status: 404 });
  const mtime = fs.statSync(path.join(dir, 'report.json')).mtimeMs;
  const hit = cache.get(id);
  if (hit && hit.mtime === mtime) return hit.value;
  const def = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
  const src = await sourceText(id);

  // the RDL's own datasets, exactly as written in the RDL
  let datasets = [];
  if (src) {
    try {
      const R = readReport(src.text, src.name);
      datasets = (R.datasets || []).map((d) => ({ name: d.name, dataSource: d.source || '', commandType: d.type || 'Text', sql: String(d.command || ''), params: (d.qparams || []).map((q) => q.name || q).filter(Boolean) }));
    } catch { /* unreadable RDL: fall back to report.json below */ }
  }
  if (!datasets.length) {
    datasets = [{ name: def.dataset, commandType: 'Text', sql: def.command || '' },
      ...[...(def.lookups || []), ...(def.cascades || []), ...(def.defaultLookups || [])].map((l) => ({ name: l.dataset, commandType: 'Text', sql: l.command || l.sql || '' }))];
  }
  const used = new Map();
  used.set(def.dataset, 'Main query of the report (every section, KPI and view reads it)');
  for (const l of def.lookups || []) used.set(l.dataset, `List of the filter “${l.param}”`);
  for (const l of def.cascades || []) used.set(l.dataset, `List of the filter “${l.param}” (depends on other filters)`);
  for (const l of def.defaultLookups || []) used.set(l.dataset, `Default value of “${l.param}”`);
  for (const d of def.layoutDatasets || []) used.set(d.name || d, 'Used by the RDL layout');
  datasets = datasets.map((d) => ({ ...d, use: used.get(d.name) || 'Not used by the app' }));

  const files = listFiles(id).map(({ name, size, kind, what }) => ({ name, size, kind, what }));
  const value = {
    id, title: def.title, source: def.source, savedAt: def.savedAt,
    datasets,
    // the main query as the app runs it (Report Designer changes included), when it differs from the RDL
    runs: (() => { const o = datasets.find((d) => d.name === def.dataset); return def.command && (!o || o.sql.trim() !== String(def.command).trim()) ? { name: def.dataset, sql: def.command } : null; })(),
    files,
    rdl: src ? { name: src.name, from: src.from, size: Buffer.byteLength(src.text) } : null,
    objects: objectsIn([...datasets.map((d) => (d.commandType === 'StoredProcedure' ? 'EXEC ' + d.sql : d.sql)), def.command], def.funcs),
  };
  cache.set(id, { mtime, value });
  return value;
}

/** source RDL text (file, else RC26masterDB webapp.ReportDefinition) */
export async function reportRdl(id0) {
  const s = await sourceText(folderOf(id0));
  if (!s) throw Object.assign(new Error('The source RDL is not on this server or in the report definitions table'), { status: 404 });
  return s;
}

/** definition of a procedure / function the report calls; only names found in the report's own SQL */
export async function objectDefinition(id0, name) {
  const src = await reportSource(id0);
  const o = src.objects.find((x) => x.name.toLowerCase() === String(name || '').toLowerCase());
  if (!o) throw Object.assign(new Error('Not an object this report calls'), { status: 400 });
  const [rs] = await runSql(`SELECT OBJECT_DEFINITION(OBJECT_ID(@n)) AS Def, (SELECT type_desc FROM sys.objects WHERE object_id = OBJECT_ID(@n)) AS Kind, CASE WHEN OBJECT_ID(@n) IS NULL THEN 0 ELSE 1 END AS Found`,
    { n: [sql.NVarChar(300), o.name] }, { timeoutMs: 15000 });
  const r = rs?.[0] || {};
  return { name: o.name, how: o.how, found: !!r.Found, kind: r.Kind || null, sql: r.Def || null,
    note: !r.Found ? 'Not found in this company\'s database (or the app login cannot see it).' : !r.Def ? 'Found, but the app login has no VIEW DEFINITION right (or the object is encrypted). A DBA can run: GRANT VIEW DEFINITION ON ' + o.name + ' TO <app login>.' : null };
}

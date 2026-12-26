// Saved conversions: one folder per report under REPORTS_DATA_DIR (default server/reports-data).
//   <id>/report.json        the definition the app runs (dimensions, measures, params, dataset SQL)
//   <id>/source.rdl|.sql    the file as uploaded
//   <id>/studio-model.json  the Studio model used (dimensions / measures / ratios / dates)
//   <id>/sql/...            the full RDL Studio SQL pack (micro tables, agent job, validation, CLIQ jobs, docs)
//   <id>/sections/...       the exact SQL of every section of the app, runnable in SSMS, plus a tally check
// No database access here: saving never touches SQL Server.
import { check2008 } from '../../../shared/sql2008.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from '@xmldom/xmldom';
import { ENV, readReport, gen, zip } from '../../../shared/rdl/studio.js';
import { definitionFromStudio, sectionScripts, grantsSql, rewriteIn } from './convert.js';
import { parseLayout, layoutNeeds } from '../../../shared/rdl/layout.js';
import { filesMd, writeIndex, describe, ORDER } from './fileIndex.js';

ENV.DOMParser = DOMParser;

export const DATA_DIR = path.resolve(process.env.REPORTS_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../reports-data'));

export const reportId = (name) => 'rdl-' + String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
const isId = (id) => /^rdl-[a-z0-9-]+$/.test(id);
const dirOf = (id) => { if (!isId(id)) throw Object.assign(new Error('Bad report id'), { status: 400 }); return path.join(DATA_DIR, id); };

/** Parse, convert and write one RDL (or .sql). model = the Studio model from the screen (optional). */
export function saveReport({ fileName, text, model }, { index = true, keepDesigner = false } = {}) {
  if (!fileName || typeof text !== 'string' || !text.trim()) throw Object.assign(new Error('fileName and text are required'), { status: 400 });
  const R = readReport(text, fileName);
  if (model && model.ds && R.datasets.some((d) => d.name === model.ds)) R.model = { ...R.model, ...model };
  const id = reportId(R.name);
  let def = definitionFromStudio(R, { id, title: R.name, source: fileName, savedAt: new Date().toISOString() });
  if (R.kind !== 'sql') addLayout(def, R, text);
  // the report as it was: its report.json goes to _history; Report Designer edits survive a regenerate
  const prevFile = path.join(DATA_DIR, id, 'report.json');
  const prev = fs.existsSync(prevFile) ? (() => { try { return JSON.parse(fs.readFileSync(prevFile, 'utf8')); } catch { return null; } })() : null;
  if (prev) keepHistoryCopy(id, keepDesigner ? 'regenerate' : 'studio-save');
  if (keepDesigner && prev?.designer?.overrides) def = { ...def, ...prev.designer.overrides, designer: prev.designer, savedAt: prev.savedAt };
  const pack = gen(R);
  const files = {
    'report.json': JSON.stringify(def, null, 2),
    ['source.' + (R.kind === 'sql' ? 'sql' : 'rdl')]: text,
    'studio-model.json': JSON.stringify(R.model, null, 2),
    ...Object.fromEntries(Object.entries(pack).map(([k, v]) => ['sql/' + k, v])),
    ...sectionScripts(def),
    [`sql/00_grants_${def.microName}.sql`]: grantsSql(def),
  };
  files['FILES.md'] = filesMd(def, Object.keys(files));
  const dir = dirOf(id), tmp = dir + '.tmp-' + process.pid + '-' + Date.now();
  fs.mkdirSync(path.join(tmp, 'sql'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'sections'), { recursive: true });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(tmp, name), body);
  fs.rmSync(dir, { recursive: true, force: true }); // re-saving the same report replaces it
  fs.renameSync(tmp, dir);
  if (index) writeIndex(DATA_DIR, listSaved());
  const compat2008 = Object.entries(files).filter(([n]) => n.endsWith('.sql')).flatMap(([n, b]) => check2008(b).map((h) => ({ file: n, ...h })));
  return { id, title: def.title, def, files: Object.keys(files).sort(), findings: def.findings, dims: def.dims, measures: def.measures, compat2008 };
}

/**
 * The RDL design (layout.json in report.json): page items, tablix / matrix groups, expressions, formats.
 * Also the other datasets the design reads (run beside the main one) and how the rows can be cut down.
 */
export function addLayout(def, R, text) {
  try {
    const layout = parseLayout(text.replace(/^\uFEFF/, ''));
    layout.needs = layoutNeeds(layout);
    const known = new Set(def.params.map((p) => p.sqlName.toLowerCase()));
    def.layoutDatasets = Object.keys(layout.needs).filter((n) => n !== def.dataset).map((n) => {
      const d = R.datasets.find((x) => x.name === n);
      if (!d || d.infra) return null;
      const params = d.params.filter((x) => known.has(x.toLowerCase()));
      if (params.length !== d.params.length) { def.findings.push({ sev: 'med', t: `Dataset ${n} uses parameters this report does not ask for (${d.params.filter((x) => !known.has(x.toLowerCase())).join(', ')}): the design view leaves it empty.` }); return null; }
      return { name: n, command: rewriteIn(d.command.trim(), def.params), params };
    }).filter(Boolean);
    def.layout = layout;
    if (layout.code) def.findings.push({ sev: 'low', t: 'The RDL has custom code (Code.*): the design view shows those values empty.' });
  } catch (e) {
    def.layout = null;
    def.findings.push({ sev: 'med', t: `The RDL design could not be read (${e.message}): the report shows its sections only.` });
  }
  return def;
}

/** a copy of report.json before it changes (reports-data/_history/<id>/), last 50 kept */
export function keepHistoryCopy(id, note = '') {
  const f = path.join(DATA_DIR, id, 'report.json');
  if (!fs.existsSync(f)) return;
  const dir = path.join(DATA_DIR, '_history', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(f, path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}${note ? '-' + note.replace(/[^a-z0-9-]+/gi, '_').slice(0, 40) : ''}.json`));
  const all = fs.readdirSync(dir).sort();
  for (const old of all.slice(0, Math.max(0, all.length - 50))) fs.rmSync(path.join(dir, old), { force: true });
}

/**
 * Report Designer save: report.json + the files made from it (section SQL, grants, FILES.md). The RDL, the
 * studio model and the RDL Studio SQL pack stay as they are.
 */
export function writeDefinition(def) {
  const dir = dirOf(def.id);
  if (!fs.existsSync(dir)) throw Object.assign(new Error('Unknown report'), { status: 404 });
  const files = { 'report.json': JSON.stringify(def, null, 2), ...sectionScripts(def), [`sql/00_grants_${def.microName}.sql`]: grantsSql(def) };
  // section files of dimensions that are gone
  const secDir = path.join(dir, 'sections');
  if (fs.existsSync(secDir)) for (const f of fs.readdirSync(secDir)) if (!files['sections/' + f]) fs.rmSync(path.join(secDir, f), { force: true });
  const existing = listFiles(def.id).map((f) => f.name);
  files['FILES.md'] = filesMd(def, [...new Set([...existing, ...Object.keys(files)])]);
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    const tmp = path.join(dir, name + '.tmp-' + process.pid);
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, path.join(dir, name));
  }
  writeIndex(DATA_DIR, listSaved());
  return Object.keys(files).sort();
}

export function listSaved() {
  if (!fs.existsSync(DATA_DIR)) return [];
  const out = [];
  for (const d of fs.readdirSync(DATA_DIR, { withFileTypes: true })) {
    if (!d.isDirectory() || !isId(d.name)) continue;
    try {
      const def = JSON.parse(fs.readFileSync(path.join(DATA_DIR, d.name, 'report.json'), 'utf8'));
      // reports saved before the design view: read the design from the saved source.rdl
      const src = path.join(DATA_DIR, d.name, 'source.rdl');
      if (def.layout === undefined && fs.existsSync(src)) { const text = fs.readFileSync(src, 'utf8'); addLayout(def, readReport(text, def.source || 'report.rdl'), text); }
      out.push(def);
    }
    catch (e) { console.warn(`Skipped saved report ${d.name}: ${e.message}`); }
  }
  return out;
}

export function listFiles(id) {
  const dir = dirOf(id);
  if (!fs.existsSync(dir)) throw Object.assign(new Error('Unknown report'), { status: 404 });
  const out = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r); else out.push({ name: r, size: fs.statSync(path.join(dir, r)).size, ...describe(r) });
    }
  };
  walk('');
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function readFile(id, name) {
  const dir = dirOf(id), full = path.resolve(dir, name);
  if (!full.startsWith(dir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) throw Object.assign(new Error('No such file'), { status: 404 });
  return fs.readFileSync(full);
}

export function packZip(id) {
  return zip(listFiles(id).map((f) => [id + '/' + f.name, new Uint8Array(readFile(id, f.name))]));
}

export function deleteSaved(id) {
  const dir = dirOf(id);
  if (!fs.existsSync(dir)) throw Object.assign(new Error('Unknown report'), { status: 404 });
  keepHistoryCopy(id, 'deleted');
  fs.rmSync(dir, { recursive: true, force: true });
  writeIndex(DATA_DIR, listSaved());
}

/** Every converted report with its files described (the developer index). */
export function rebuildIndex() { writeIndex(DATA_DIR, listSaved()); }

export function fullIndex() {
  return listSaved().sort((a, b) => a.title.localeCompare(b.title)).map((d) => ({ id: d.id, title: d.title, source: d.source, savedAt: d.savedAt, dims: d.dims, measures: d.measures,
    files: listFiles(d.id).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name)) }));
}

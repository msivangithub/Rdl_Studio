// Report definitions in RC26masterDB (server/sql/master/02_report_definitions.sql), so nothing is lost on a reinstall.
//   disk      server/reports-data/<id>/  report.json, source.rdl|.sql, sql/*, sections/*, docs   (what the app runs)
//   database  webapp.ReportDefinition (report.json + RDL), webapp.ReportDefinitionFile (every other file),
//             webapp.ReportDefinitionHistory (each earlier report.json)
// Every save (RDL Studio, Report Designer) writes disk first, then the database. At start-up:
//   a database row newer than report.json on disk (or whose folder is missing) is written to disk (the database wins),
//   a report.json newer than its row (or with no row) is copied into the database (REPORTS_DB_SYNC=both, the default).
// Single-database mode (no MASTER_SERVER): disk only, plus reports-data/_history/<id>/ copies of every earlier report.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';
import { config } from '../config.js';
import { getMasterPool, sql } from '../db.js';
import { DATA_DIR, keepHistoryCopy } from './store.js';

const SQL_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../sql/master/02_report_definitions.sql');
const isId = (id) => /^rdl-[a-z0-9-]+$/.test(id);
const TEXT = /\.(json|rdl|sql|md|js|txt|csv|xml)$/i;
const SKEW_MS = 2000; // datetime keeps 3 ms; file systems round mtimes

export const syncMode = () => String(process.env.REPORTS_DB_SYNC || 'both').toLowerCase(); // both | pull | push | off

/** the report folder's files: report.json, the source, everything else (relative paths, text only) */
export function readFolder(id) {
  const dir = path.join(DATA_DIR, id);
  if (!fs.existsSync(path.join(dir, 'report.json'))) return null;
  const files = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) walk(r);
      else if (TEXT.test(e.name)) files.push(r);
    }
  };
  walk('');
  const json = fs.readFileSync(path.join(dir, 'report.json'), 'utf8');
  const srcName = files.find((f) => /^source\.(rdl|sql)$/i.test(f)) || null;
  return {
    id, json, def: JSON.parse(json), mtime: fs.statSync(path.join(dir, 'report.json')).mtime,
    sourceName: srcName, source: srcName ? fs.readFileSync(path.join(dir, srcName), 'utf8') : null,
    files: files.filter((f) => f !== 'report.json' && f !== srcName).map((f) => ({ path: f, content: fs.readFileSync(path.join(dir, f), 'utf8') })),
  };
}

const localIds = () => (fs.existsSync(DATA_DIR) ? fs.readdirSync(DATA_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && isId(d.name)).map((d) => d.name) : []);

/** the earlier report.json before a change, on disk (works with or without a master database) */
export const keepLocalHistory = keepHistoryCopy;

/* ---------------- database ---------------- */
export const hasMaster = () => !!config.master && syncMode() !== 'off';

export async function dbStatus() {
  if (!config.master) return { ready: false, kind: 'disk', message: 'No master database (MASTER_SERVER not set): reports are kept on disk only (reports-data, with _history copies).' };
  const pool = await getMasterPool();
  const r = await pool.request().query(`SELECT OBJECT_ID(N'webapp.ReportDefinition', N'U') AS t, OBJECT_ID(N'webapp.usp_ReportDefinition_Save', N'P') AS p,
    HAS_PERMS_BY_NAME(N'webapp.usp_ReportDefinition_Save', N'OBJECT', N'EXECUTE') AS canExec`);
  const x = r.recordset[0];
  if (!x.t || !x.p) return { ready: false, kind: 'master', message: `The report definitions table is not installed in ${config.master.database}. A DBA runs server/sql/master/02_report_definitions.sql once (or npm run reports:install).` };
  if (!x.canExec) return { ready: false, kind: 'master', message: `The master login ${config.master.user} cannot run the report definition procedures. Run the GRANT part at the end of server/sql/master/02_report_definitions.sql.` };
  return { ready: true, kind: 'master' };
}

/** Creates the tables and procedures (needs CREATE TABLE in the master database). */
export async function installDefinitions({ user, password, log = () => {} } = {}) {
  if (!config.master) throw new Error('MASTER_SERVER is not set: report definitions are kept on disk only in single database mode.');
  const appUser = config.master.user;
  const text = fs.readFileSync(SQL_FILE, 'utf8').replace(/DECLARE @AppUser sysname = N'master_app'/g, `DECLARE @AppUser sysname = N'${appUser.replace(/'/g, "''")}'`);
  const batches = text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean);
  const pool = await new mssql.ConnectionPool({
    server: config.master.server, port: config.master.port, database: config.master.database,
    user: user || config.master.user, password: password || config.master.password, options: { ...config.sql.options, appName: 'rdl-definitions-install' },
  }).connect();
  try { for (const b of batches) { const r = await pool.request().batch(b); for (const set of r.recordsets || []) for (const row of set) log(row); } }
  finally { await pool.close(); }
}

export async function autoInstallDefinitions() {
  if (!config.master) return dbStatus();
  let s = await dbStatus();
  if (s.ready || String(process.env.REPORTS_DB_AUTO_INSTALL || 'true').toLowerCase() === 'false') return s;
  try {
    await installDefinitions({ user: process.env.MASTER_ADMIN_USER, password: process.env.MASTER_ADMIN_PASSWORD });
    s = await dbStatus();
    if (s.ready) return { ready: true, kind: 'master', message: 'installed automatically at start-up' };
  } catch (e) { return { ...s, message: `${s.message} (Tried to install it automatically: ${e.message.split('\n')[0]})` }; }
  return s;
}

export async function dbList() {
  const r = await (await getMasterPool()).request().input('IncludeDeleted', sql.Bit, 0).execute('webapp.usp_ReportDefinition_List');
  return r.recordset.map((x) => ({ id: x.ReportId, name: x.ReportName, version: x.Version, updatedAt: x.UpdatedAt, updatedBy: x.UpdatedBy, files: x.Files }));
}

export async function dbGet(id) {
  const r = await (await getMasterPool()).request().input('ReportId', sql.NVarChar(200), id).input('WithFiles', sql.Bit, 1).execute('webapp.usp_ReportDefinition_Get');
  const row = r.recordsets[0][0];
  if (!row) return null;
  return { id: row.ReportId, name: row.ReportName, json: row.ReportJson, source: row.SourceRdl, sourceName: row.SourceName, version: row.Version, updatedAt: row.UpdatedAt, deleted: !!row.IsDeleted,
    files: (r.recordsets[1] || []).map((f) => ({ path: f.FilePath, content: f.Content })) };
}

/** disk -> database for one report (definition, RDL, every file). at = the time to store (default: report.json's mtime). */
export async function pushReport(id, { by = null, note = null, at = null } = {}) {
  const f = readFolder(id);
  if (!f) throw Object.assign(new Error(`No report.json for ${id}`), { status: 404 });
  const pool = await getMasterPool();
  const r = await pool.request()
    .input('ReportId', sql.NVarChar(200), id).input('ReportName', sql.NVarChar(500), f.def.title || id)
    .input('ReportJson', sql.NVarChar(sql.MAX), f.json).input('SourceRdl', sql.NVarChar(sql.MAX), f.source)
    .input('SourceName', sql.NVarChar(260), f.sourceName).input('By', sql.NVarChar(200), by).input('Note', sql.NVarChar(400), note)
    .input('UpdatedAt', sql.DateTime, at || f.mtime)
    .execute('webapp.usp_ReportDefinition_Save');
  for (const x of f.files) {
    await pool.request().input('ReportId', sql.NVarChar(200), id).input('FilePath', sql.NVarChar(250), x.path).input('Content', sql.NVarChar(sql.MAX), x.content)
      .execute('webapp.usp_ReportDefinition_SaveFile');
  }
  await pool.request().input('ReportId', sql.NVarChar(200), id).input('Keep', sql.NVarChar(sql.MAX), f.files.map((x) => x.path).join('|')).execute('webapp.usp_ReportDefinition_KeepFiles');
  // the file's time = the row's time, so the next start-up sees them as equal
  const t = r.recordset[0]?.UpdatedAt;
  if (t) { const p = path.join(DATA_DIR, id, 'report.json'); fs.utimesSync(p, t, t); }
  return { id, version: r.recordset[0]?.Version, files: f.files.length };
}

/** database -> disk for one report: report.json, the source and every file. */
export async function pullReport(id) {
  if (!isId(id)) throw new Error('Bad report id ' + id);
  const row = await dbGet(id);
  if (!row || row.deleted) return null;
  JSON.parse(row.json); // never write a broken definition
  const dir = path.join(DATA_DIR, id);
  if (fs.existsSync(path.join(dir, 'report.json'))) keepLocalHistory(id, 'before-pull');
  const write = (rel, body) => {
    const full = path.resolve(dir, rel);
    if (!full.startsWith(dir + path.sep)) throw new Error('Bad file path ' + rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  };
  for (const x of row.files) write(x.path, x.content);
  if (row.source != null) write(row.sourceName || 'source.rdl', row.source);
  write('report.json', row.json);
  fs.utimesSync(path.join(dir, 'report.json'), row.updatedAt, row.updatedAt);
  return { id, version: row.version, files: row.files.length };
}

export async function pushAll({ by = 'reports:push', log = () => {} } = {}) {
  const out = [];
  for (const id of localIds()) {
    try { out.push({ ok: true, ...(await pushReport(id, { by, note: 'push' })) }); log(`pushed ${id}`); }
    catch (e) { out.push({ ok: false, id, error: e.message }); log(`FAILED ${id}: ${e.message}`); }
  }
  return out;
}

export async function pullAll({ log = () => {} } = {}) {
  const out = [];
  for (const r of await dbList()) {
    try { const x = await pullReport(r.id); if (x) { out.push({ ok: true, ...x }); log(`pulled ${r.id} (version ${x.version})`); } }
    catch (e) { out.push({ ok: false, id: r.id, error: e.message }); log(`FAILED ${r.id}: ${e.message}`); }
  }
  return out;
}

/**
 * Start-up: the newer side wins, per report. Returns what changed. Never throws (the app starts from disk).
 */
export async function syncAtStartup({ log = () => {} } = {}) {
  const mode = syncMode();
  if (!config.master || mode === 'off') return { skipped: true };
  const st = await autoInstallDefinitions().catch((e) => ({ ready: false, message: e.message }));
  if (!st.ready) { log(`not in the database: ${st.message}`); return { ready: false, message: st.message }; }
  const rows = new Map((await dbList()).map((r) => [r.id, r]));
  const pulled = [], pushed = [];
  if (mode === 'both' || mode === 'pull') {
    for (const [id, r] of rows) {
      const f = path.join(DATA_DIR, id, 'report.json');
      const mt = fs.existsSync(f) ? fs.statSync(f).mtime.getTime() : 0;
      if (!mt || new Date(r.updatedAt).getTime() > mt + SKEW_MS) {
        try { await pullReport(id); pulled.push(id); } catch (e) { log(`could not restore ${id}: ${e.message}`); }
      }
    }
  }
  if (mode === 'both' || mode === 'push') {
    for (const id of localIds()) {
      const r = rows.get(id), mt = fs.statSync(path.join(DATA_DIR, id, 'report.json')).mtime.getTime();
      if (!r || mt > new Date(r.updatedAt).getTime() + SKEW_MS) {
        try { await pushReport(id, { by: 'start-up', note: r ? 'newer on disk' : 'first copy' }); pushed.push(id); } catch (e) { log(`could not copy ${id} to the database: ${e.message}`); }
      }
    }
  }
  log(`${rows.size} in the database; restored to disk: ${pulled.join(', ') || 'none'}; copied to the database: ${pushed.join(', ') || 'none'}`);
  return { ready: true, pulled, pushed };
}

/** after a save on disk: copy to the database when there is one (never fails the save) */
export async function afterSave(id, { by, note } = {}) {
  if (!hasMaster()) return { db: false, message: 'disk only (no master database)' };
  try {
    const s = await dbStatus();
    if (!s.ready) return { db: false, message: s.message };
    const r = await pushReport(id, { by, note, at: new Date() });
    return { db: true, version: r.version };
  } catch (e) { return { db: false, message: e.message }; }
}

export async function dbHistory(id, historyId) {
  if (!hasMaster()) {
    const dir = path.join(DATA_DIR, '_history', id);
    const list = fs.existsSync(dir) ? fs.readdirSync(dir).sort().reverse() : [];
    if (historyId) { const f = list.find((x) => x === historyId); return f ? { json: fs.readFileSync(path.join(dir, f), 'utf8') } : null; }
    return list.map((x) => ({ id: x, savedAt: x.slice(0, 19).replace(/-(\d\d)-(\d\d)$/, ':$1:$2'), note: x.slice(25, -5) }));
  }
  const req = (await getMasterPool()).request().input('ReportId', sql.NVarChar(200), id).input('HistoryId', sql.Int, historyId ? Number(historyId) : null);
  const r = await req.execute('webapp.usp_ReportDefinition_History');
  if (historyId) { const x = r.recordset[0]; return x ? { json: x.ReportJson } : null; }
  return r.recordset.map((x) => ({ id: String(x.HistoryId), version: x.Version, savedAt: x.SavedAt, savedBy: x.SavedBy, replacedAt: x.ReplacedAt, replacedBy: x.ReplacedBy, note: x.Note }));
}

export async function dbDelete(id, by) {
  if (!hasMaster()) return;
  try { await (await getMasterPool()).request().input('ReportId', sql.NVarChar(200), id).input('By', sql.NVarChar(200), by || null).execute('webapp.usp_ReportDefinition_Delete'); } catch { /* disk delete already done */ }
}

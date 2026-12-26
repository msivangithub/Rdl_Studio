// Every report the app serves:
//   hand-built   server/src/reports/<id>/report.js (default export = report definition)
//   converted    reports-data/<id>/report.json, saved by RDL Studio (served by the generic engine)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listSaved } from './store.js';
import { genericReport } from './generic.js';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reports');

export async function loadReports() {
  const reports = new Map();
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, d.name, 'report.js');
    if (!d.isDirectory() || !fs.existsSync(file)) continue;
    const mod = await import(pathToFileURL(file).href);
    const r = mod.default;
    if (!r?.id || !r.sections) { console.warn(`Skipped ${file}: needs id and sections`); continue; }
    reports.set(r.id, r);
  }
  for (const def of listSaved()) addGeneric(reports, def);
  return reports;
}

/** Register (or replace) a converted report without restarting the server. */
export function addGeneric(reports, def) {
  try { reports.set(def.id, genericReport(def)); } catch (e) { console.warn(`Skipped converted report ${def.id}: ${e.message}`); }
}

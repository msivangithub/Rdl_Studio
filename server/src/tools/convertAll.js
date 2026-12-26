// Convert a whole folder of SSRS reports in one go (same result as "Save as report" in RDL Studio).
//   npm run convert-all --prefix server -- "D:\SSRS\Reports"          (folders are searched recursively; .zip files are read too)
// Each .rdl (or .sql) becomes reports-data/rdl-<name>/ with report.json, the SQL pack and section SQL.
// Needs no database connection. Restart the server, or POST /api/studio/reload, to see them in the menu.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { saveReport, rebuildIndex, DATA_DIR } from '../engine/store.js';

const root = process.argv[2];
if (!root || !fs.existsSync(root)) { console.error('Usage: npm run convert-all -- <folder with .rdl files>'); process.exit(2); }

/** .rdl / .sql entries of a .zip (stored or deflated) */
function zipEntries(file) {
  const b = fs.readFileSync(file); let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file');
  const out = []; let p = b.readUInt32LE(e + 16);
  for (let i = 0, n = b.readUInt16LE(e + 10); i < n; i++) {
    const method = b.readUInt16LE(p + 10), csize = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl); p += 46 + nl + xl + cl;
    if (!/\.(rdl|sql)$/i.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
    const start = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), data = b.subarray(start, start + csize);
    if (method === 0 || method === 8) out.push({ src: file + ':' + name, name: path.basename(name), text: (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8') });
  }
  return out;
}

const files = []; // {src, name, text?}
const add = (f) => { if (/\.zip$/i.test(f)) { try { files.push(...zipEntries(f)); } catch (e) { files.push({ src: f, name: path.basename(f), error: e.message }); } } else if (/\.(rdl|sql)$/i.test(f)) files.push({ src: f, name: path.basename(f) }); };
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else add(f); } };
fs.statSync(root).isDirectory() ? walk(root) : add(root);

let ok = 0, bad = 0;
const ids = new Map();
const log = [];
for (const f of files.sort((a, b) => a.src.localeCompare(b.src))) {
  try {
    if (f.error) throw new Error(f.error);
    const s = saveReport({ fileName: f.name, text: f.text ?? fs.readFileSync(f.src, 'utf8') }, { index: false });
    if (ids.has(s.id)) console.warn(`  ! ${f.src} has the same report name as ${ids.get(s.id)}: it replaced it`);
    ids.set(s.id, f.src);
    for (const h of s.compat2008) console.warn(`  ! SQL Server 2008: ${h.file} line ${h.line}: ${h.rule}`);
    const high = s.findings.filter((x) => x.sev === 'high').length;
    console.log(`  ok   ${s.id.padEnd(40)} ${String(s.dims.length).padStart(2)} dims ${String(s.measures.length).padStart(2)} measures${high ? `  (${high} high security findings)` : ''}`);
    log.push({ file: f.src, id: s.id, ok: true, dims: s.dims.length, measures: s.measures.length, high });
    ok++;
  } catch (e) {
    console.log(`  FAIL ${f.src}: ${e.message}`);
    log.push({ file: f.src, ok: false, error: e.message });
    bad++;
  }
}
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, '_convert-log.json'), JSON.stringify({ at: new Date().toISOString(), root, ok, failed: bad, files: log }, null, 2));
rebuildIndex();
console.log(`\n${ok} converted, ${bad} failed -> ${DATA_DIR}  (INDEX.md lists every report and its files; log: _convert-log.json)`);
process.exit(bad ? 1 : 0);

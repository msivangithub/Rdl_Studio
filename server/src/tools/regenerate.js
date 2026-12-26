// npm run regenerate   Re-builds every converted report (reports-data/rdl-*) from its saved source.rdl and
// studio-model.json with the current converter: use it after updating the app, so the section SQL, the
// micro-table packs and PRERUN_ALL.sql get every fix (e.g. SQL Server 2008 R2 compatibility). No database needed.
// Report Designer edits (report.json → designer.overrides) are kept; the report.json before is copied to reports-data/_history.
import fs from 'node:fs';
import path from 'node:path';
import { saveReport, listSaved, rebuildIndex, DATA_DIR } from '../engine/store.js';

let ok = 0, bad = 0;
for (const def of listSaved()) {
  const dir = path.join(DATA_DIR, def.id);
  const src = ['source.rdl', 'source.sql'].map((f) => path.join(dir, f)).find((f) => fs.existsSync(f));
  try {
    if (!src) throw new Error('no source.rdl / source.sql saved');
    const modelFile = path.join(dir, 'studio-model.json');
    const model = fs.existsSync(modelFile) ? JSON.parse(fs.readFileSync(modelFile, 'utf8')) : undefined;
    const r = saveReport({ fileName: def.source || path.basename(src), text: fs.readFileSync(src, 'utf8'), model }, { index: false, keepDesigner: true });
    console.log(`✓ ${r.id}`); for (const h of r.compat2008) console.log(`   SQL Server 2008: ${h.file} line ${h.line}: ${h.rule}`); ok++;
  } catch (e) { console.log(`✗ ${def.id}: ${e.message}`); bad++; }
}
rebuildIndex();
console.log(`${ok} regenerated, ${bad} failed. Restart the server (or POST /api/studio/reload).`);
process.exitCode = bad ? 1 : 0;

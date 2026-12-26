// npm run check-sql2008 [-- <file or folder> ...]
// Checks every .sql of the converted reports (reports-data), the master scripts (server/sql) and any file you
// name (e.g. a SQL_TRACE_FILE of everything the app ran) for syntax SQL Server 2008 R2 does not have.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check2008 } from '../../../shared/sql2008.js';
import { DATA_DIR } from '../engine/store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const roots = process.argv.slice(2).length ? process.argv.slice(2) : [DATA_DIR, path.resolve(here, '../../sql')];
const files = [];
const walk = (p) => { if (!fs.existsSync(p)) return; if (fs.statSync(p).isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e)); else if (/\.(sql|log|txt)$/i.test(p) || process.argv.includes(p)) files.push(p); };
roots.forEach(walk);
let bad = 0;
for (const f of files) {
  const hits = check2008(fs.readFileSync(f, 'utf8'));
  if (!hits.length) continue;
  bad += hits.length;
  console.log(`\n${f}`);
  for (const h of hits) console.log(`  line ${h.line}: ${h.rule}\n      ${h.text}`);
}
console.log(`\n${files.length} files checked: ${bad ? bad + ' problem(s) for SQL Server 2008 R2' : 'all SQL Server 2008 R2 compatible'}.`);
process.exitCode = bad ? 1 : 0;

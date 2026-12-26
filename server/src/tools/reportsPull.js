// npm run reports:pull   Writes every report kept in RC26masterDB back to server/reports-data (restore after a reinstall).
// The report.json on disk before the pull is kept in reports-data/_history/<id>/. Restart the app (or RDL Studio → Reload) afterwards.
import { config } from '../config.js';
import { pullAll, dbStatus } from '../engine/defStore.js';
import { rebuildIndex } from '../engine/store.js';

try {
  if (!config.master) throw new Error('MASTER_SERVER is not set in server/.env: there is no master database to restore from.');
  const s = await dbStatus();
  if (!s.ready) throw new Error(s.message);
  const r = await pullAll({ log: (m) => console.log(m) });
  rebuildIndex();
  const bad = r.filter((x) => !x.ok);
  console.log(`${r.length - bad.length} of ${r.length} reports written to reports-data.`);
  if (bad.length) process.exitCode = 1;
} catch (e) { console.error('Pull failed: ' + e.message); process.exitCode = 1; }
process.exit();

// npm run reports:push   Copies every report folder (report.json, the RDL, SQL pack, section SQL, docs) into RC26masterDB
// (webapp.ReportDefinition / ReportDefinitionFile). Run once after a DBA installed server/sql/master/02_report_definitions.sql
// (or after npm run reports:install). Earlier versions go to webapp.ReportDefinitionHistory.
import { config } from '../config.js';
import { pushAll, dbStatus } from '../engine/defStore.js';

try {
  if (!config.master) throw new Error('MASTER_SERVER is not set in server/.env: there is no master database to copy to.');
  const s = await dbStatus();
  if (!s.ready) throw new Error(s.message);
  const r = await pushAll({ log: (m) => console.log(m) });
  const bad = r.filter((x) => !x.ok);
  console.log(`${r.length - bad.length} of ${r.length} reports copied to ${config.master.database}.`);
  if (bad.length) process.exitCode = 1;
} catch (e) { console.error('Push failed: ' + e.message); process.exitCode = 1; }
process.exit();

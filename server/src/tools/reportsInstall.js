// npm run reports:install   Creates webapp.ReportDefinition (+ files, history, procedures) in the master database
// (server/sql/master/02_report_definitions.sql). Needs MASTER_ADMIN_USER / MASTER_ADMIN_PASSWORD (falls back to MASTER_USER).
import { config } from '../config.js';
import { installDefinitions } from '../engine/defStore.js';

try {
  await installDefinitions({ user: process.env.MASTER_ADMIN_USER, password: process.env.MASTER_ADMIN_PASSWORD, log: (r) => console.log(r) });
  console.log(`Report definitions installed in ${config.master.database}; EXECUTE granted to ${config.master.user}. Next: npm run reports:push`);
} catch (e) {
  console.error('Install failed: ' + e.message + '\nRun server/sql/master/02_report_definitions.sql in SSMS as a DBA instead.');
  process.exitCode = 1;
}
process.exit();

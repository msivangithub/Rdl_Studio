// npm run templates:install   Installs (or updates) the templates table and procedures in the master database
// (server/sql/master/01_report_templates.sql). Needs a login that may create tables there:
// MASTER_ADMIN_USER / MASTER_ADMIN_PASSWORD (falls back to MASTER_USER). The app's own login only needs EXECUTE.
import { config } from '../config.js';
import { installTemplates } from '../templates/install.js';

try {
  await installTemplates({ user: process.env.MASTER_ADMIN_USER, password: process.env.MASTER_ADMIN_PASSWORD, log: (r) => console.log(r) });
  console.log(`Templates installed in ${config.master.database}; EXECUTE granted to ${config.master.user}.`);
} catch (e) {
  console.error('Install failed: ' + e.message + '\nRun server/sql/master/01_report_templates.sql in SSMS as a DBA instead.');
  process.exitCode = 1;
}

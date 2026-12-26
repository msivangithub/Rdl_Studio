// Installs the templates table and procedures in the master database (server/sql/master/01_report_templates.sql).
// Used by `npm run templates:install` and, at start-up, automatically when the table is missing and the login
// may create it (TEMPLATES_AUTO_INSTALL=false turns that off).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mssql from 'mssql';
import { config } from '../config.js';
import { templateStore } from './store.js';

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../sql/master/01_report_templates.sql');

export async function installTemplates({ user, password, log = () => {} } = {}) {
  if (!config.master) throw new Error('MASTER_SERVER is not set: templates are kept in a file in single database mode.');
  const appUser = config.master.user;
  const text = fs.readFileSync(file, 'utf8').replace(/DECLARE @AppUser sysname = N'master_app'/g, `DECLARE @AppUser sysname = N'${appUser.replace(/'/g, "''")}'`);
  const batches = text.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean);
  const pool = await new mssql.ConnectionPool({
    server: config.master.server, port: config.master.port, database: config.master.database,
    user: user || config.master.user, password: password || config.master.password, options: { ...config.sql.options, appName: 'rdl-templates-install' },
  }).connect();
  try {
    for (const b of batches) { const r = await pool.request().batch(b); for (const set of r.recordsets || []) for (const row of set) log(row); }
  } finally { await pool.close(); }
}

/** start-up: ready, or install when possible, or say exactly what a DBA has to do */
export async function autoInstallTemplates() {
  const store = templateStore();
  let s = await store.status();
  if (s.ready || store.kind !== 'master' || String(process.env.TEMPLATES_AUTO_INSTALL || 'true').toLowerCase() === 'false') return s;
  try {
    await installTemplates({ user: process.env.MASTER_ADMIN_USER, password: process.env.MASTER_ADMIN_PASSWORD });
    s = await store.status();
    if (s.ready) return { ready: true, message: 'installed automatically at start-up' };
  } catch (e) {
    return { ready: false, message: `${s.message} (Tried to install it automatically: ${e.message.split('\n')[0]})` };
  }
  return s;
}

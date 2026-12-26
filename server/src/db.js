import sql from 'mssql';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { config } from './config.js';
import { currentTenant } from './tenant/context.js';

// SQL_TRACE_FILE=<file>: append every SQL text the app sends (to check it with npm run check-sql2008 -- <file>)
if (process.env.SQL_TRACE_FILE) {
  for (const m of ['query', 'batch']) {
    const orig = sql.Request.prototype[m];
    sql.Request.prototype[m] = function traced(text, ...rest) {
      try { fs.appendFileSync(process.env.SQL_TRACE_FILE, String(text) + '\n/*--next--*/\n'); } catch { /* tracing must never break a query */ }
      return orig.call(this, text, ...rest);
    };
  }
}

const pools = new Map(); // one pool per database: the single database, or each tenant's ERP database

const base = () => ({ requestTimeout: 0, options: config.sql.options, pool: config.sql.pool });

function open(key, cfg) {
  if (!pools.has(key)) {
    pools.set(key, new sql.ConnectionPool({ ...base(), ...cfg }).connect().catch((err) => { pools.delete(key); throw err; }));
  }
  return pools.get(key);
}

// SQLServerId "host\\instance" -> options.instanceName; port only when given
function tenantCfg(c) {
  const cfg = { server: c.server, database: c.database, user: c.user, password: c.password, options: { ...config.sql.options } };
  if (c.port) cfg.port = c.port;
  if (c.instanceName) cfg.options.instanceName = c.instanceName;
  return cfg;
}

/** Pool of the current tenant's ERP database (multi-tenant), or of MSSQL_* (single database). */
export function getPool() {
  const t = currentTenant();
  if (t) return open('t:' + t.key + ':' + crypto.createHash('sha1').update(String(t.conn.password)).digest('hex').slice(0, 8), tenantCfg(t.conn)); // new password in master -> new pool
  if (config.multiTenant) return Promise.reject(Object.assign(new Error('Not signed in'), { status: 401 }));
  return open('single', config.sql);
}

/** Pool of the master database (RC26masterDB): logins and tenant list only. */
export function getMasterPool() {
  if (!config.master) throw new Error('MASTER_SERVER is not set');
  return open('master', config.master);
}

/** Name of the database the current request reads (for display). */
export const currentDatabase = () => currentTenant()?.conn.database || config.sql.database;

export { sql };

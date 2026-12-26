import 'dotenv/config';

const bool = (v, d = false) => (v == null || v === '' ? d : /^(1|true|yes)$/i.test(String(v)));
const need = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. Copy server/.env.example to server/.env and fill it in.`);
  return v;
};

// Multi-tenant mode: MASTER_SERVER is set. Users log in against the master database (RC26masterDB) and every
// session reads its own tenant's ERP database. Single-database mode (no MASTER_SERVER): MSSQL_* below, no login.
const multi = !!process.env.MASTER_SERVER;
const opt = (name) => (multi ? process.env[name] || '' : need(name));

export const config = {
  port: Number(process.env.PORT || 4000),
  multiTenant: multi,
  master: multi ? {
    server: need('MASTER_SERVER'),
    port: Number(process.env.MASTER_PORT || 1433),
    database: process.env.MASTER_DATABASE || 'RC26masterDB',
    user: need('MASTER_USER'),
    password: need('MASTER_PASSWORD'),
  } : null,
  auth: {
    sessionIdleMinutes: Number(process.env.SESSION_IDLE_MINUTES || 60),
    sessionMaxHours: Number(process.env.SESSION_MAX_HOURS || 12),
    secureCookie: bool(process.env.COOKIE_SECURE, false),
    mapFile: process.env.TENANT_MAP_FILE || '',
    // who may save / delete reports in RDL Studio: logins and/or type:<UserType> (converted reports are shared by every tenant)
    studioAdmins: (process.env.STUDIO_ADMINS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  },
  prerun: {
    onLogin: bool(process.env.PRERUN_ON_LOGIN, true),
    refreshDays: Number(process.env.PRERUN_REFRESH_DAYS || 35),
  },
  sql: {
    server: opt('MSSQL_SERVER'),
    port: Number(process.env.MSSQL_PORT || 1433),
    database: opt('MSSQL_DATABASE'),
    user: opt('MSSQL_USER'),
    password: opt('MSSQL_PASSWORD'),
    requestTimeout: 0, // the engine applies its own per-section timeout and cancels the query
    options: {
      encrypt: bool(process.env.MSSQL_ENCRYPT, false),
      trustServerCertificate: bool(process.env.MSSQL_TRUST_CERT, true),
      appName: 'rdl-reports',
    },
    pool: { max: Number(process.env.DB_POOL_MAX || 10), min: 0, idleTimeoutMillis: 30000 },
  },
  engine: {
    maxConcurrent: Number(process.env.DB_MAX_CONCURRENT || 4),
    timeoutMs: Number(process.env.SECTION_TIMEOUT_SECONDS || 120) * 1000,
    cacheSeconds: Number(process.env.CACHE_SECONDS || 60),
    cacheEntries: Number(process.env.CACHE_ENTRIES || 500),
    // the report's dataset runs ONCE per filter set; every section is then cut from that result in memory
    datasetTimeoutMs: Number(process.env.DATASET_TIMEOUT_SECONDS || 600) * 1000,
    datasetSeconds: Number(process.env.DATASET_CACHE_SECONDS || 300),
    datasetEntries: Number(process.env.DATASET_CACHE_ENTRIES || 20),
    datasetMaxRows: Number(process.env.DATASET_MAX_ROWS || 500000),
    // a section request waits this long for the dataset, then answers "still loading" and the page asks again,
    // so no proxy (IIS / nginx, often 60-120 s) ever cuts a request into a 504
    waitMs: Number(process.env.SECTION_WAIT_SECONDS || 20) * 1000,
  },
  erpDate: {
    mode: (process.env.ERP_DATE_MODE || 'auto').toLowerCase(),
    epoch: process.env.ERP_DATE_EPOCH || '1900-01-01',
    offset: Number(process.env.ERP_DATE_OFFSET || 0),
  },
  companyName: (process.env.COMPANY_NAME || '').trim(), // single database: the firm name in report titles (RDL parameter TradeName)
  itemFallback: bool(process.env.ITEM_FALLBACK, true),
  itemFallbackTable: process.env.ITEM_FALLBACK_TABLE || 'Mya_ItemDetails',
  defaultDays: Number(process.env.DEFAULT_DAYS || 1), // 1 = today, as the RDLs (=Today())
};

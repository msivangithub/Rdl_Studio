// The ERP stores dates (M_SalesInvoice.Invdate) as integers. The RDLs convert with dbo.englishHBS(CONVERT(varchar, @Date, 105))
// and back with dbo.ConvertHBSDate(Invdate). A read-only login often may not EXECUTE those functions, and a scalar function
// called once per row is slow. So the app works out, once per database, how the integers are made and uses plain SQL:
//
//   ERP_DATE_MODE=auto (default)  1. if this login can run dbo.englishHBS: ask it for a few dates and check whether the
//                                    result is yyyymmdd or a day count (then plain arithmetic is used from then on);
//                                 2. if it cannot: compare Invdate with each real date column of M_SalesInvoice;
//                                 3. if neither tells: use dbo.englishHBS as the RDL does (needs EXECUTE; error says so).
//   ERP_DATE_MODE=hbs        the ERP's englishHBS encoding: (year - 1950) * 416 + month * 32 + day
//   ERP_DATE_MODE=yyyymmdd | days (+ ERP_DATE_EPOCH / ERP_DATE_OFFSET) | function   force one.
import { config } from './config.js';
import { sql } from './db.js';
import { tenantKey } from './tenant/context.js';

const DAY = 86400000;
const isoToUtc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const utcToIso = (t) => new Date(t).toISOString().slice(0, 10);
const EPOCH = '1900-01-01';
const daysFromEpoch = (iso) => Math.round((isoToUtc(iso) - isoToUtc(EPOCH)) / DAY);

const resolved = new Map(); // tenant -> Promise<{ mode, epoch, offset, how }>

/** How this database stores ERP dates. run(text, bind) -> recordsets. Cached per database for the server's life. */
export function erpDateMode(run) {
  const c = config.erpDate;
  const key = tenantKey();
  if (!resolved.has(key)) {
    const job = c.mode === 'auto' ? detect(run) : checked(run, { mode: c.mode, epoch: c.epoch, offset: c.offset, how: 'ERP_DATE_MODE in .env' });
    job.catch(() => resolved.delete(key));
    resolved.set(key, job);
  }
  return resolved.get(key);
}

/** pairs [iso, int] -> yyyymmdd / days, or null. share: how many pairs must agree. */
function fit(pairs, share = 0.95) {
  if (!pairs.length) return null;
  const ok = (f) => pairs.filter(([d, n]) => f(d) === Number(n)).length / pairs.length;
  if (ok((d) => Number(d.replaceAll('-', ''))) >= share) return { mode: 'yyyymmdd', epoch: EPOCH, offset: 0 };
  if (ok(hbsOf) >= share) return { mode: 'hbs', epoch: EPOCH, offset: 0 };
  const counts = new Map();
  for (const [d, n] of pairs) { const off = Number(n) - daysFromEpoch(d); counts.set(off, (counts.get(off) || 0) + 1); }
  const [off, cnt] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return cnt / pairs.length >= share ? { mode: 'days', epoch: EPOCH, offset: off } : null;
}
/** the ERP's own encoding (dbo.englishHBS): (year - 1950) * 416 + month * 32 + day. Keeps date order, so ranges work. */
export const hbsOf = (iso) => (+iso.slice(0, 4) - 1950) * 416 + +iso.slice(5, 7) * 32 + +iso.slice(8, 10);
export const hbsToIso = (n) => { n = Number(n); const y = Math.floor(n / 416) + 1950, r = n % 416; return `${y}-${String(Math.floor(r / 32)).padStart(2, '0')}-${String(r % 32).padStart(2, '0')}`; };
const SAMPLE_DAYS = ['2000-01-01', '2004-02-29', '2013-07-15', '2020-12-31', '2026-03-01', '2039-11-30'];
const d105 = (iso) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

/** Runs the body of dbo.englishHBS as a plain batch (no EXECUTE right needed, only VIEW DEFINITION) for sample dates. */
async function viaDefinition(run) {
  const [[r]] = await run(`SELECT OBJECT_DEFINITION(OBJECT_ID('dbo.englishHBS')) AS def`, {});
  const def = r?.def?.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').trim();
  if (!def) return null; // no VIEW DEFINITION right
  const head = def.match(/FUNCTION\s+[\w.[\]]+\s*\(([\s\S]*?)\)\s*RETURNS\s+([\w() ,]+?)\s+(?:WITH\s+\w+\s+)?AS\s+BEGIN\b/i);
  if (!head) return null;
  const params = head[1].split(',').map((x) => x.trim().match(/^(@\w+)\s+(.+?)(?:\s*=.*)?$/)).filter(Boolean);
  if (params.length !== 1) return null;
  const body = def.slice(head.index + head[0].length).replace(/\bEND\s*;?\s*$/i, '');
  const pairs = [];
  for (const day of SAMPLE_DAYS) {
    const batch = `DECLARE ${params[0][1]} ${params[0][2]} = '${d105(day)}'; DECLARE @__r ${head[2]};
${body.replace(/\bRETURN\b/gi, 'SELECT @__r =')}
SELECT @__r AS n;`;
    const rs = await run(batch, {});
    const last = rs[rs.length - 1]?.[0];
    if (last?.n == null) return null;
    pairs.push([day, last.n]);
  }
  return fit(pairs);
}

/** Any table with an integer "...date" column next to a real date column (the ERP fills both on the same day). */
async function viaColumns(run) {
  const [cands] = await run(`
SELECT TOP 80 s.name AS sch, t.name AS tbl, i.name AS icol, d.name AS dcol
  FROM sys.tables t JOIN sys.schemas s ON s.schema_id = t.schema_id
  JOIN sys.columns i ON i.object_id = t.object_id AND i.system_type_id IN (56, 127) AND i.name LIKE '%date%'
  JOIN sys.columns d ON d.object_id = t.object_id AND d.system_type_id IN (40, 42, 43, 58, 61)
 ORDER BY CASE WHEN t.name = 'M_SalesInvoice' THEN 0 WHEN t.name LIKE '%invoice%' OR t.name LIKE '%sales%' THEN 1 ELSE 2 END,
          CASE WHEN d.name LIKE '%date%' THEN 0 ELSE 1 END`, {});
  for (const c of cands) {
    const q = (n) => `[${n.replace(/]/g, ']]')}]`;
    try {
      const [rows] = await run(`SELECT TOP 300 CONVERT(char(10), CAST(${q(c.dcol)} AS date), 23) AS d, ${q(c.icol)} AS n
        FROM ${q(c.sch)}.${q(c.tbl)} WITH (NOLOCK) WHERE ${q(c.dcol)} > '2000-01-01' AND ${q(c.icol)} > 0 ORDER BY ${q(c.icol)} DESC`, {});
      if (rows.length < 20) continue;
      const f = fit(rows.map((r) => [r.d, r.n]), 0.8); // entry time can be a day off now and then
      if (f) return { ...f, how: `${c.tbl}.${c.icol} matches ${c.tbl}.${c.dcol}` };
    } catch { /* no read right on that table */ }
  }
  return null;
}

/** a format set in .env is used, unless the database itself proves it wrong (then the proven one is used and logged) */
async function checked(run, set) {
  if (set.mode === 'function') return set;
  const found = await detect(run).catch(() => null);
  if (!found || found.mode === 'function' || /not detected/.test(found.how)) return set;
  const same = found.mode === set.mode && (set.mode !== 'days' || (found.offset === set.offset + daysFromEpoch(set.epoch) - daysFromEpoch(EPOCH)));
  if (same) return set;
  console.warn(`ERP_DATE_MODE=${set.mode} in .env does not match this database (${found.how}): using ${found.mode}. Fix .env.`);
  return { ...found, how: `${found.how}; ERP_DATE_MODE=${set.mode} in .env was wrong for this database` };
}

async function detect(run) {
  // 1. the function itself, for dates spread over 40 years
  try {
    const [rows] = await run(`SELECT d, dbo.englishHBS(CONVERT(varchar(10), CAST(d AS date), 105)) AS n FROM (VALUES ${SAMPLE_DAYS.map((d) => `('${d}')`).join(',')}) v(d)`, {});
    const f = fit(rows.map((r) => [r.d, r.n]));
    if (f) return { ...f, how: 'dbo.englishHBS (checked, replaced by plain SQL)' };
    return { mode: 'function', epoch: EPOCH, offset: 0, how: 'dbo.englishHBS (not a plain day count)' };
  } catch { /* no EXECUTE right */ }
  // 2. the function's own code, run as a plain batch
  try { const f = await viaDefinition(run); if (f) return { ...f, how: 'dbo.englishHBS code (read with VIEW DEFINITION)' }; } catch { /* no right */ }
  // 3. an integer date next to a real date in any table
  try { const f = await viaColumns(run); if (f) return f; } catch { /* no catalog access */ }
  // 4. the ERP's own encoding read straight off Invdate: every value must decode to a real date (month 1-12, day 1-31)
  //    and the newest within the last 15 years. A day count fails this at once (it hits month 0 / 13 / day 0).
  try {
    const [rows] = await run(`SELECT TOP 1000 Invdate AS n FROM M_SalesInvoice WITH (NOLOCK) WHERE Invdate > 0 ORDER BY Invdate DESC`, {});
    const ns = rows.map((r) => Number(r.n));
    const valid = (n) => { const r = n % 416, m = Math.floor(r / 32), d = r % 32; return m >= 1 && m <= 12 && d >= 1 && d <= 31; };
    if (ns.length >= 30 && new Set(ns).size >= 3 && ns.every(valid)) {
      const newest = hbsToIso(ns[0]), today = new Date().toISOString().slice(0, 10);
      if (newest <= today && newest >= `${+today.slice(0, 4) - 15}${today.slice(4)}`) return { mode: 'hbs', epoch: EPOCH, offset: 0, how: `Invdate values are the ERP encoding (newest = ${newest})` };
    }
  } catch { /* no M_SalesInvoice */ }
  return { mode: 'function', epoch: EPOCH, offset: 0, how: 'not detected: dbo.englishHBS is used (needs EXECUTE)' };
}

/** Returns { fromInt, toInt, toIso(int) } for a date range. runSql(text, bind) -> recordsets. */
export async function erpRange(from, to, runSql) {
  const { mode, epoch, offset } = await erpDateMode(runSql);
  if (mode === 'yyyymmdd') {
    const toInt = (iso) => Number(iso.replaceAll('-', ''));
    const toIso = (n) => { const s = String(n); return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`; };
    return { fromInt: toInt(from), toInt: toInt(to), toIso };
  }
  if (mode === 'hbs') return { fromInt: hbsOf(from), toInt: hbsOf(to), toIso: hbsToIso };
  if (mode === 'days') {
    const e = isoToUtc(epoch);
    const toInt = (iso) => Math.round((isoToUtc(iso) - e) / DAY) + offset;
    const toIso = (n) => utcToIso(e + (Number(n) - offset) * DAY);
    return { fromInt: toInt(from), toInt: toInt(to), toIso };
  }
  // function: ask SQL Server (exactly like the RDL) for every day in the range, keep the map for turning results back
  const key = tenantKey() + '|' + from + '|' + to;
  if (!fnCache.has(key)) {
    const job = runSql(
      `WITH d AS (SELECT CAST(@from AS date) AS dt UNION ALL SELECT DATEADD(day, 1, dt) FROM d WHERE dt < CAST(@to AS date))
       SELECT CONVERT(varchar(10), dt, 105) AS d, dbo.englishHBS(CONVERT(varchar(10), dt, 105)) AS n FROM d OPTION (MAXRECURSION 0)`,
      { from: [sql.VarChar(10), from], to: [sql.VarChar(10), to] },
    ).then(([rows]) => {
      const map = new Map(rows.map((r) => [Number(r.n), `${r.d.slice(6, 10)}-${r.d.slice(3, 5)}-${r.d.slice(0, 2)}`]));
      const ints = rows.map((r) => Number(r.n));
      return { fromInt: Math.min(...ints), toInt: Math.max(...ints), toIso: (n) => map.get(Number(n)) || '' };
    }).catch((e) => { throw permissionHint(e); });
    job.catch(() => fnCache.delete(key));
    if (fnCache.size > 200) fnCache.delete(fnCache.keys().next().value);
    fnCache.set(key, job);
  }
  return fnCache.get(key);
}
const fnCache = new Map();

/** turn "EXECUTE permission was denied on dbo.englishHBS" into what to do about it */
export function permissionHint(e) {
  if (/permission/i.test(e.message) && /englishhbs|converthbsdate/i.test(e.message) && !e.message.startsWith('This login may not run')) {
    e.message = 'This login may not run dbo.englishHBS, and the ERP date format could not be worked out from the database. '
      + 'Fix it once (then restart the app): in SSMS, as a login that may run the function, run  '
      + "SELECT dbo.englishHBS(CONVERT(varchar(10), GETDATE(), 105)) AS erp_today, DATEDIFF(day, '1900-01-01', GETDATE()) AS days_today;  "
      + 'If erp_today equals (year - 1950) * 416 + month * 32 + day (the usual englishHBS), put ERP_DATE_MODE=hbs in server/.env. If it looks like 20261215, put ERP_DATE_MODE=yyyymmdd. '
      + 'Otherwise put ERP_DATE_MODE=days, ERP_DATE_EPOCH=1900-01-01 and ERP_DATE_OFFSET=(erp_today minus days_today). Or let the app read the function once: GRANT VIEW DEFINITION ON dbo.englishHBS TO <app login>. '
      + `(SQL Server said: ${e.message})`;
  }
  return e;
}

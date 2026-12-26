// Shows how this database stores ERP dates (M_SalesInvoice.Invdate) and what ERP_DATE_MODE=auto decided. Read-only.
//   npm run check-dates --prefix server
import { getPool } from '../db.js';
import { runSql } from '../engine/runner.js';
import { erpDateMode, erpRange } from '../erpDate.js';
import { config } from '../config.js';

const pool = await getPool();
const q = async (t) => (await pool.request().query(t)).recordset;
try {
  try { const r = await q(`SELECT dbo.englishHBS(CONVERT(varchar(10), GETDATE(), 105)) AS n`); console.log(`dbo.englishHBS(today) = ${r[0].n}: this login may run it.`); }
  catch (e) { console.log(`dbo.englishHBS cannot be run by this login (${e.message.split('.')[0]}).`); }
  const cols = await q(`SELECT name FROM sys.columns WHERE object_id = OBJECT_ID('M_SalesInvoice') AND system_type_id IN (40,42,43,58,61)`);
  const extra = cols.map((c) => `[${c.name}]`).join(', ');
  console.table(await q(`SELECT TOP 5 Invdate${extra ? ', ' + extra : ''}, invtime FROM M_SalesInvoice ORDER BY Invdate DESC`));
  const m = await erpDateMode((t, b) => runSql(t, b));
  console.log(`ERP_DATE_MODE=${config.erpDate.mode} -> ${m.mode}${m.mode === 'days' ? ` (epoch ${m.epoch}, offset ${m.offset})` : ''}: ${m.how}`);
  if (m.mode === 'function') console.log('The report SQL will call dbo.englishHBS: the login needs EXECUTE on it, or set ERP_DATE_MODE=yyyymmdd / days in server/.env.');
  else {
    const today = new Date().toISOString().slice(0, 10);
    const r = await erpRange(today, today, (t, b) => runSql(t, b));
    console.log(`Today (${today}) = Invdate ${r.fromInt}. Compare with the newest Invdate above.`);
    console.log(`To fix this in server/.env instead of detecting it at start: ERP_DATE_MODE=${m.mode}${m.mode === 'days' ? `  ERP_DATE_EPOCH=${m.epoch}  ERP_DATE_OFFSET=${m.offset}` : ''}`);
  }
} finally { await pool.close(); process.exit(0); }

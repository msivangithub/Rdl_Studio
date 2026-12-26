#!/usr/bin/env node
/* CLIQinteliQ micro files for DashBoard: one small gzip JSON per month from rcq.DashBoard_Agg, for screens that must open instantly.
   npm i mssql   ·   set MICRO_SQL_SERVER, MICRO_SQL_PORT, MICRO_SQL_DB, MICRO_SQL_USER, MICRO_SQL_PASSWORD (read-only login, e.g. cliq_reader)
   node micro-export-DashBoard.js [months=2] [outDir=./micro]      → micro/DashBoard/YYYY-MM.json.gz + micro/DashBoard/index.json
   Format: {"cols":["Dt","Dim","Member","Sub","SumNet","NoOfBills","ExchBills","CancelBills","ExchAmt","CancelAmt","Lines"],"rows":[[...],...]} */
const sql = require('mssql'), zlib = require('zlib'), fs = require('fs'), path = require('path');
const months = +(process.argv[2] || 2), out = path.resolve(process.argv[3] || './micro', 'DashBoard');
(async () => {
  const pool = await sql.connect({ server: process.env.MICRO_SQL_SERVER, port: +(process.env.MICRO_SQL_PORT || 1433), database: process.env.MICRO_SQL_DB,
    user: process.env.MICRO_SQL_USER, password: process.env.MICRO_SQL_PASSWORD, options: { encrypt: process.env.MICRO_SQL_ENCRYPT !== '0', trustServerCertificate: true }, requestTimeout: 120000 });
  fs.mkdirSync(out, { recursive: true });
  const idx = fs.existsSync(path.join(out, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'index.json'))) : { report: 'DashBoard', months: {} };
  for (let k = months - 1; k >= 0; k--) {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k);
    const ym = d.toISOString().slice(0, 7), from = ym + '-01', to = new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10);
    const r = await pool.request().input('f', sql.Date, from).input('t', sql.Date, to)
      .query("SELECT CONVERT(CHAR(10), Dt, 126) AS Dt, Dim, Member, Sub, [SumNet], [NoOfBills], [ExchBills], [CancelBills], [ExchAmt], [CancelAmt], Lines FROM rcq.DashBoard_Agg WHERE Dt BETWEEN @f AND @t ORDER BY Dim, Dt");
    const cols = ['Dt', 'Dim', 'Member', 'Sub', "SumNet", "NoOfBills", "ExchBills", "CancelBills", "ExchAmt", "CancelAmt", 'Lines'];
    const body = JSON.stringify({ report: 'DashBoard', month: ym, cols, rows: r.recordset.map(x => cols.map(c => x[c] == null ? null : (typeof x[c] === 'number' ? Math.round(x[c] * 100) / 100 : x[c]))) });
    const gz = zlib.gzipSync(body, { level: 9 }); fs.writeFileSync(path.join(out, ym + '.json.gz'), gz);
    idx.months[ym] = { rows: r.recordset.length, bytes: gz.length, at: new Date().toISOString() };
    console.log(ym, r.recordset.length, 'rows', gz.length, 'bytes');
  }
  fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify(idx, null, 1)); await pool.close();
})().catch(e => { console.error(e.message); process.exit(1); });

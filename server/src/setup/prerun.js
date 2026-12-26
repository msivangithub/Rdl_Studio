// Pre-run: install every converted report's micro pack on a tenant's ERP database, then fill it.
// Runs in the background the first time a tenant logs in, and again whenever a report's pack changed
// (rcq.AppSetup keeps what is installed). One report at a time, one connection, never blocks the pages:
// until a report is installed it simply runs live.
import { config } from '../config.js';
import { getPool } from '../db.js';
import { erpDateMode } from '../erpDate.js';
import { runSql } from '../engine/runner.js';
import { rewriteErpDate } from '../engine/convert.js';
import { withTenant } from '../tenant/context.js';
import { DATA_DIR, listSaved } from '../engine/store.js';
import { packs, batches, SETUP_TABLE, dropTables, refreshSql, recordSql } from './packs.js';

const status = new Map(); // tenant key -> { state, total, done, items, at }

export const setupStatus = (key) => status.get(key) || { state: 'idle', total: 0, done: 0, items: [] };

/** start (or join) the pre-run of a tenant. tenant = null: single-database mode. */
export function startPrerun(tenant, { force = false, days = config.prerun.refreshDays, log = () => {} } = {}) {
  const key = tenant?.key || '_';
  const cur = status.get(key);
  if (cur?.state === 'running') return cur.promise;
  const st = { state: 'running', total: 0, done: 0, items: [], at: new Date().toISOString() };
  status.set(key, st);
  const run = async () => {
    const pool = await getPool();
    // the packs call dbo.englishHBS like the RDL: replace it with plain SQL when the date format is known
    const erp = await erpDateMode((t, b) => runSql(t, b)).catch(() => ({ mode: 'function' }));
    const exec = async (text) => { for (const b of batches(text)) await pool.request().batch(rewriteErpDate(b, erp)); };
    try { await exec(SETUP_TABLE); }
    catch (e) {
      st.state = 'failed';
      st.error = `This database login cannot create the rcq tables (${e.message}). Reports still work, live. Ask the DBA to run PRERUN_ALL.sql.`;
      log(st.error); return st;
    }
    const have = new Map((await pool.request().query('SELECT Report, PackHash, Status FROM rcq.AppSetup')).recordset.map((r) => [r.Report, r]));
    const list = packs(DATA_DIR, listSaved());
    st.total = list.length;
    st.items = list.map((p) => ({ id: p.id, title: p.title, status: 'waiting' }));
    for (const [i, p] of list.entries()) {
      const it = st.items[i], h = have.get(p.micro), t0 = Date.now();
      if (!force && h && h.PackHash === p.hash && h.Status === 'OK') { it.status = 'up to date'; st.done++; continue; }
      it.status = 'installing';
      try {
        if (h && h.PackHash !== p.hash) await exec(dropTables(p.micro));
        await exec(recordSql(p, 'RUNNING')); // reports read live data until this says OK
        await exec(p.text);
        it.status = 'filling';
        await exec(refreshSql(p.micro, days));
        await exec(recordSql(p, 'OK'));
        it.status = 'ready'; it.ms = Date.now() - t0;
        log(`  ok   ${p.title} (${it.ms} ms)`);
      } catch (e) {
        it.status = 'failed'; it.error = e.message;
        log(`  FAIL ${p.title}: ${e.message}`);
        try { await exec(recordSql(p, 'FAILED', e.message)); } catch { /* keep going */ }
      }
      st.done++;
    }
    st.state = st.items.some((x) => x.status === 'failed') ? 'done with errors' : 'done';
    st.finished = new Date().toISOString();
    return st;
  };
  st.promise = (tenant ? withTenant(tenant, run) : run()).catch((e) => { st.state = 'failed'; st.error = e.message; log('pre-run failed: ' + e.message); return st; });
  return st.promise;
}

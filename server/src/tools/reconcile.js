// Reconciliation against live SQL Server. Exit code 1 if any section does not tally.
//   npm run reconcile --prefix server -- --from 2026-10-01 --to 2026-11-05 [--branch 1,2] [--div ..] [--dep ..] [--sup ..]
//       [--expect_n 18061000.00 --expect_q 12345 --expect_g ... --expect_t ...]   (figures read off the SSRS report)
import { loadReports } from '../engine/registry.js';
import { prepare, runSection, runSql } from '../engine/runner.js';
import { parseParams } from '../engine/params.js';
import { getPool } from '../db.js';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split(/\s*--/).filter(Boolean).map((a) => { const [k, ...v] = a.split(/\s+/); return [k, v.join(' ')]; }));
const id = args.report || 'sdashboard';
const reports = await loadReports();
const rep = reports.get(id);
if (!rep?.reconcile) { console.error(`Report ${id} has no reconciliation`); process.exit(2); }
let code = 0;
try {
  const p = parseParams(rep.params, args);
  const ctx = await prepare(rep, p);
  const r = await rep.reconcile(ctx, { query: args, runSection, runSql });
  const fmt = (v) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  console.log(`\n${rep.title} — ${r.database} — ${JSON.stringify(r.params)}\n`);
  console.table(r.checks.map((c) => ({ status: c.status, check: c.check, measure: c.measure, expected: fmt(c.expected), actual: fmt(c.actual), diff: fmt(c.diff) })));
  console.log(r.ok ? `\nPASS: all ${r.checks.length} checks tally (${r.warnings} warnings).` : `\nFAIL: ${r.failed} checks do not tally.`);
  console.log(r.note);
  code = r.ok ? 0 : 1;
} catch (e) { console.error(e.message); code = 2; }
await (await getPool()).close();
process.exit(code);

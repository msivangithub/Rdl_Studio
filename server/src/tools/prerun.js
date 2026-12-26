// Pre-run from the command line (same as what happens at a tenant's first login):
//   npm run prerun --prefix server                     single database (MSSQL_* in .env)
//   npm run prerun --prefix server -- --client 12      one company (ClientId in webapp.clientmaster)
//   npm run prerun --prefix server -- --all            every company database in the master DB
//   add --force to reinstall every report even when unchanged
import { config } from '../config.js';
import { startPrerun } from '../setup/prerun.js';
import { allTenants } from '../tenant/master.js';

const args = process.argv.slice(2), force = args.includes('--force');
const client = args.includes('--client') ? String(args[args.indexOf('--client') + 1]) : null;
let failed = 0;
const one = async (t) => {
  console.log(`\n== ${t ? `${t.name} (${t.conn.database} on ${t.conn.server})` : `${config.sql.database} (single database)`}`);
  const st = await startPrerun(t, { force, log: (m) => console.log(m) });
  for (const it of st.items || []) if (it.status === 'up to date') console.log(`  same ${it.title}: up to date`);
  if (st.error) console.log('  ' + st.error);
  console.log(`  -> ${st.state}`);
  if (st.state !== 'done') failed++;
};
if (!config.multiTenant) await one(null);
else {
  if (!client && !args.includes('--all')) { console.error('Multi-tenant mode: pass --client <ClientId> or --all'); process.exit(2); }
  const list = (await allTenants()).filter((t) => !client || t.clientId === client);
  if (!list.length) { console.error('No company database found' + (client ? ` for ClientId ${client}` : '')); process.exit(1); }
  const seen = new Set();
  for (const t of list) { if (seen.has(t.key)) continue; seen.add(t.key); await one(t); }
}
process.exit(failed ? 1 : 0);

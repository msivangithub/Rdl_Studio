// Which password format does RC26masterDB use? Tries every supported format on one test login.
//   npm run check-password --prefix server -- <login> <password>
// Prints only the format names that match, never the password or the stored value.
import { checkLogin, passwordMatches, tenantMap } from '../tenant/master.js';
import { getMasterPool, sql } from '../db.js';

const [login, password] = process.argv.slice(2);
if (!login || !password) { console.error('usage: npm run check-password -- <login> <password>'); process.exit(2); }
const m = tenantMap();
const q = (n) => n.split('.').map((p) => `[${p}]`).join('.');
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const modes = ['plain', 'md5', 'sha1', 'sha256', 'sha512', 'bcrypt'];
const pool = await getMasterPool();
for (const side of ['users', 'clients']) {
  const t = m[side];
  if (side === 'clients' && !t.ownerCanLogin) continue;
  const pw = list(t.password), who = list(t.login);
  const r = pool.request().input('login', sql.NVarChar(200), login);
  const rows = (await r.query(`SELECT ${pw.map((c) => q(c)).join(', ')} FROM ${q(t.table)} WHERE ${who.map((c) => `${q(c)} = @login`).join(' OR ')}`)).recordset;
  console.log(`${t.table}: ${rows.length} row(s) for this login`);
  for (const row of rows) for (const c of pw) {
    const v = row[c];
    if (v == null || String(v).trim() === '') { console.log(`  ${c}: empty`); continue; }
    const hit = modes.filter((md) => { try { return passwordMatches(password, v, md); } catch { return false; } });
    console.log(`  ${c}: ${hit.length ? 'matches ' + hit.join(', ') : 'no supported format matches'}`);
  }
}
const u = await checkLogin(login, password);
console.log(u ? `Login works with passwordMode "${m.passwordMode || 'auto'}": ${u.tenants.length} company database(s)` : `Login does NOT work with passwordMode "${m.passwordMode || 'auto'}" (check Status too)`);
process.exit(0);

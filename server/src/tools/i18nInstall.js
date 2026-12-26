// npm run i18n:install [-- --user <admin login> --password <pwd>]
// Runs server/sql/master/03_globalization.sql on RC26masterDB: a read-only check of webapp.clientmaster.Country and the
// existing translation / format tables. Creates and alters nothing.
import { installI18n, ensureI18nTables } from '../i18n/store.js';

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
try {
  await installI18n({ user: arg('user') || process.env.MASTER_ADMIN_USER, password: arg('password') || process.env.MASTER_ADMIN_PASSWORD, log: (m) => console.log(m) });
  const s = await ensureI18nTables({ log: (m) => console.log(m) });
  console.log(s.ready ? `Ready: ${s.message}` : `Not ready: ${s.message}`);
  process.exit(s.ready ? 0 : 1);
} catch (e) { console.error(e.message); process.exit(1); }

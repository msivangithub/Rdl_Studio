import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { getPool, getMasterPool, currentDatabase } from './db.js';
import { loadReports } from './engine/registry.js';
import { templatesRouter } from './templates/router.js';
import { templateStore } from './templates/store.js';
import { autoInstallTemplates } from './templates/install.js';
import { APP_VERSION } from '../../shared/version.js';
import { reportsRouter } from './engine/router.js';
import { studioRouter } from './engine/studio.js';
import { authRouter, requireTenant } from './tenant/auth.js';
import { setupRouter } from './setup/router.js';
import { exportRouter } from './export/router.js';
import { startPrerun } from './setup/prerun.js';

import { designerRouter } from './engine/designer.js';
import { syncAtStartup } from './engine/defStore.js';
import { i18nRouter, ensureI18nTables } from './i18n/router.js';

// report definitions kept in RC26masterDB: restore what is missing or newer there, copy what is new on disk (never blocks start-up)
const defSync = config.master ? await Promise.race([
  syncAtStartup({ log: (m) => console.log('[report definitions] ' + m) }).catch((e) => ({ error: e.message })),
  new Promise((r) => setTimeout(() => r({ error: 'master database did not answer within 20 s' }), 20000)),
]) : { skipped: true };
if (defSync.error) console.log('[report definitions] not synced: ' + defSync.error);
const reports = await loadReports();
const app = express();
app.set('trust proxy', 'loopback');
if (!config.multiTenant) app.use(cors()); // with logins the app is served from one origin (cookie)
app.use(express.json({ limit: process.env.STUDIO_MAX_UPLOAD || '50mb' }));

app.get('/api/health', async (req, res) => {
  try {
    if (config.multiTenant) { await (await getMasterPool()).request().query('SELECT 1 AS ok'); return res.json({ ok: true, version: APP_VERSION, client: clientVersion(), mode: 'multi-tenant', master: config.master.database, reports: reports.size }); }
    await (await getPool()).request().query('SELECT 1 AS ok'); res.json({ ok: true, version: APP_VERSION, client: clientVersion(), mode: 'single', database: config.sql.database, reports: reports.size });
  } catch (e) { res.status(503).json({ ok: false, error: e.message }); }
});

app.get('/api/version', (req, res) => res.json({ version: APP_VERSION, client: clientVersion() }));

const prerunLog = (t) => (m) => console.log(`[pre-run ${t?.name || config.sql.database}] ${m}`);
app.use('/api/i18n', i18nRouter()); // globalization (v2.7.0): public locale lists / dictionaries, admin edits
app.use('/api/auth', authRouter({ onLogin: (t) => { if (config.prerun.onLogin) startPrerun(t, { log: prerunLog(t) }); } }));
app.use('/api/reports', requireTenant, reportsRouter(reports));
app.use('/api/studio', requireTenant, studioRouter(reports));
app.use('/api/designer', requireTenant, designerRouter(reports));
app.use('/api/templates', requireTenant, templatesRouter(reports));
app.use('/api/setup', requireTenant, setupRouter());
app.use('/api/export', requireTenant, exportRouter());
app.get('/api/whoami', requireTenant, (req, res) => res.json({ database: currentDatabase() }));

// Serve the built React app (npm run build) from the same port.
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
function clientVersion() { try { return JSON.parse(fs.readFileSync(path.join(dist, 'version.json'), 'utf8')); } catch { return null; } }
if (fs.existsSync(dist)) {
  // index.html is never cached, so a new build shows at the next page load (the hashed assets may be cached)
  app.use(express.static(dist, { setHeaders: (res, p) => { if (/index\.html$|version\.json$/.test(p)) res.setHeader('Cache-Control', 'no-cache'); } }));
  app.get(/^\/(?!api\/).*/, (req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Server error' });
});

app.listen(config.port, () => {
  const cv = clientVersion();
  console.log(`Version ${APP_VERSION}. Screen (client/dist): ${cv ? `${cv.version}, built ${cv.builtAt}` : 'NOT BUILT'}`);
  if (!cv || cv.version !== APP_VERSION) console.warn(`\n*** The screen in client/dist is ${cv ? 'version ' + cv.version : 'missing or older than 1.5.0'}, the server is ${APP_VERSION}: you will not see the new features.\n*** Run "npm run build" in the project folder (or "npm run build --prefix client"), then restart.\n`);
  console.log(`Reports API on http://localhost:${config.port}  (${reports.size} reports, ${config.multiTenant ? `multi-tenant, master ${config.master.database}` : `database ${config.sql.database}`})`);
  // single database: install / update the report SQL once at start-up (same as a tenant's first login)
  if (!config.multiTenant && config.prerun.onLogin) startPrerun(null, { log: prerunLog(null) });
  ensureI18nTables({ log: (m) => console.log('[i18n] ' + m) }).then((s) => console.log(`[i18n] ${s.mode === 'master' ? 'RC26masterDB' : 'shipped translations'}: ${s.ready ? 'ready' : 'NOT READY'}${s.message ? ' · ' + s.message : ''}`));
  autoInstallTemplates().then((s) => console.log(`[templates] ${templateStore().kind}: ${s.ready ? 'ready' : 'NOT READY'}${s.message ? ' · ' + s.message : ''}`), (e) => console.log('[templates] cannot check the master database: ' + e.message));
});

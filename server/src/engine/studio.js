// RDL Studio API: every save converts the RDL into a full-stack report and stores its SQL files.
//   POST   /api/studio/save              {fileName, text, model?}      -> saved report (appears in the menu at once)
//   POST   /api/studio/save-all          {items:[{fileName, text, model?}]} -> one result per file
//   GET    /api/studio/:id/files         list of the report's files (SQL pack, section SQL, source)
//   GET    /api/studio/:id/files/<path>  one file (download)
//   GET    /api/studio/:id/pack.zip      everything of the report in one zip
//   DELETE /api/studio/:id               remove a converted report
//   GET    /api/studio/index             every converted report with its files and what each does
//   POST   /api/studio/reload            pick up reports converted by `npm run convert-all` without a restart
import { Router } from 'express';
import { config } from '../config.js';
import { saveReport, listFiles, readFile, packZip, deleteSaved, listSaved, fullIndex, rebuildIndex, DATA_DIR } from './store.js';
import fs from 'node:fs';
import path from 'node:path';
import { addGeneric } from './registry.js';
import { isStudioAdmin } from '../tenant/auth.js';
import { afterSave, dbDelete } from './defStore.js';

export function studioRouter(reports) {
  const r = Router();
  // multi-tenant: only STUDIO_ADMINS may change the shared report list
  r.use((req, res, next) => {
    if (req.method === 'GET' || !config.multiTenant) return next();
    if (isStudioAdmin(req.session?.user)) return next();
    res.status(403).json({ error: 'Only RDL Studio administrators (STUDIO_ADMINS) can save or remove reports' });
  });
  const by = (req) => req.session?.user?.login || 'rdl-studio';
  // disk first, then RC26masterDB (webapp.ReportDefinition): a reinstall gets the report back
  const one = async (item, req) => {
    const s = saveReport(item);
    addGeneric(reports, s.def);
    const { def, ...rest } = s;
    void def;
    return { ...rest, db: await afterSave(rest.id, { by: by(req), note: 'RDL Studio: ' + String(item.fileName || '').slice(0, 300) }) };
  };

  r.post('/save', async (req, res, next) => { try { res.json(await one(req.body || {}, req)); } catch (e) { next(e); } });

  r.post('/save-all', async (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const out = [];
    for (const it of items) { try { out.push({ ok: true, fileName: it.fileName, ...(await one(it, req)) }); } catch (e) { out.push({ ok: false, fileName: it.fileName, error: e.message }); } }
    res.json(out);
  });

  r.post('/reload', (req, res) => {
    for (const [id, rep] of reports) if (rep.generic) reports.delete(id);
    const defs = listSaved();
    for (const def of defs) addGeneric(reports, def);
    rebuildIndex();
    res.json({ ok: true, converted: defs.length });
  });

  r.get('/index', (req, res, next) => { try { res.json(fullIndex()); } catch (e) { next(e); } });

  r.get('/INDEX.md', (req, res, next) => {
    try { rebuildIndex(); res.type('text/markdown; charset=utf-8').attachment('INDEX.md').send(fs.readFileSync(path.join(DATA_DIR, 'INDEX.md'))); } catch (e) { next(e); }
  });

  r.get('/:id/files', (req, res, next) => { try { res.json(listFiles(req.params.id)); } catch (e) { next(e); } });

  r.get(/^\/([a-z0-9-]+)\/files\/(.+)$/, (req, res, next) => {
    try {
      const name = req.params[1];
      const body = readFile(req.params[0], name);
      res.type(/\.json$/.test(name) ? 'application/json' : /\.(rdl)$/.test(name) ? 'application/xml' : 'text/plain; charset=utf-8');
      if (req.query.download) res.attachment(name.split('/').pop());
      res.send(body);
    } catch (e) { next(e); }
  });

  r.get('/:id/pack.zip', (req, res, next) => {
    try { const z = packZip(req.params.id); res.type('application/zip').attachment(req.params.id + '.zip').send(Buffer.from(z)); } catch (e) { next(e); }
  });

  r.delete('/:id', (req, res, next) => {
    try {
      const rep = reports.get(req.params.id);
      if (rep && !rep.generic) return res.status(400).json({ error: 'Only converted reports can be removed here' });
      deleteSaved(req.params.id);
      reports.delete(req.params.id);
      dbDelete(req.params.id, by(req)).catch(() => {}); // kept in the database as deleted (restorable)
      res.json({ ok: true });
    } catch (e) { next(e); }
  });
  return r;
}

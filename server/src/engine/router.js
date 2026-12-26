// One generic API for every report:
//   GET /api/reports                          -> list
//   GET /api/reports/:id                      -> params and section ids
//   GET /api/reports/:id/sections/:section    -> one section's data (query string = report params)
//   GET /api/reports/:id/sections/:section/sql -> the SQL that section runs for these filters (admins)
//   GET /api/reports/:id/source             -> SQL files panel (see source.js)
//   GET /api/reports/:id/reconcile            -> tally check (reports that define reconcile())
import { Router } from 'express';
import { runSection, runSectionWith, prepare, sectionSql, runSql } from './runner.js';
import { config } from '../config.js';
import { isStudioAdmin } from '../tenant/auth.js';
import { parseParams } from './params.js';
import sql from 'mssql';
import { erpDateMode, erpRange } from '../erpDate.js';
import { reportSource, reportRdl, objectDefinition } from './source.js';

// "No data" helper: what the report asked for, decoded, against what the invoice table holds
const IDENT = /^[A-Za-z_][\w]*(\.[A-Za-z_][\w]*)?$/;
const DC_TABLE = IDENT.test(process.env.DATE_CHECK_TABLE || '') ? process.env.DATE_CHECK_TABLE : 'dbo.M_SalesInvoice';
const DC_COL = IDENT.test(process.env.DATE_CHECK_COLUMN || '') ? process.env.DATE_CHECK_COLUMN : 'Invdate';
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function reportsRouter(reports) {
  const r = Router();

  r.get('/', (req, res) => res.json([...reports.values()].map(({ id, title, source, generic, meta }) => ({ id, title, source, generic: !!generic, savedAt: meta?.savedAt }))
    .sort((a, b) => (a.generic - b.generic) || a.title.localeCompare(b.title))));

  r.get('/:id', (req, res) => {
    const rep = reports.get(req.params.id);
    if (!rep) return res.status(404).json({ error: 'Unknown report' });
    res.json({ id: rep.id, title: rep.title, source: rep.source, generic: !!rep.generic, params: rep.params, sections: Object.keys(rep.sections), meta: rep.meta });
  });

  r.get('/:id/datecheck', async (req, res, next) => {
    try {
      const rep = reports.get(req.params.id);
      if (!rep) return res.status(404).json({ error: 'Unknown report' });
      // the report's SQL ignores its dates (date lines commented out in the RDL): the other filters emptied it
      if (rep.meta?.datesUsed === false) {
        const filters = (rep.meta.params || []).filter((p) => !p.hidden && !p.internal && !p.uiOnly && !p.firm)
          .map((p) => ({ name: p.name, prompt: p.prompt, value: String(req.query[p.name] ?? '') }));
        return res.json({ datesUsed: false, filters });
      }
      const dateKeys = Object.entries(rep.params || {}).filter(([, d]) => d.type === 'date').map(([k]) => k);
      const from = String(req.query[dateKeys[0]] || ''), to = String(req.query[dateKeys[1]] || from);
      if (!ISO.test(from) || !ISO.test(to)) return res.status(400).json({ error: 'Give the report dates' });
      const run = (t, b) => runSql(t, b, { timeoutMs: 60000 });
      const mode = await erpDateMode(run);
      const range = await erpRange(from, to, run);
      const out = { mode: mode.mode, how: mode.how || '', from, to, fromInt: range.fromInt, toInt: range.toInt, table: DC_TABLE, column: DC_COL };
      try {
        const [[x]] = await run(`SELECT COUNT(*) AS n, MIN(${DC_COL}) AS mn, MAX(${DC_COL}) AS mx,
          SUM(CASE WHEN ${DC_COL} BETWEEN @f AND @t THEN 1 ELSE 0 END) AS inRange FROM ${DC_TABLE}`, { f: [sql.Int, range.fromInt], t: [sql.Int, range.toInt] });
        const dec = (n) => { if (n == null) return ''; try { return range.toIso(n) || ''; } catch { return ''; } };
        Object.assign(out, { rows: Number(x.n) || 0, inRange: Number(x.inRange) || 0, firstInt: x.mn, lastInt: x.mx, first: mode.mode === 'function' ? '' : dec(x.mn), last: mode.mode === 'function' ? '' : dec(x.mx) });
      } catch (e) { out.tableError = e.message; }
      res.json(out);
    } catch (e) { next(e); }
  });

  r.get('/:id/sections/:section', async (req, res, next) => {
    const rep = reports.get(req.params.id);
    if (!rep) return res.status(404).json({ error: 'Unknown report' });
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); }); // browser scrolled away / filters changed
    try {
      res.json(await runSection(rep, req.params.section, req.query, ac.signal, { waitMs: config.engine.waitMs }));
    } catch (e) {
      if (e.name === 'AbortError') return;
      next(e);
    }
  });

  // "Build your own view": which fields can go on rows / columns / values, and the grouped result
  r.get('/:id/explore/fields', (req, res) => {
    const rep = reports.get(req.params.id);
    if (!rep?.explore) return res.status(404).json({ error: 'This report has no field list' });
    res.json(rep.explore.fields());
  });
  r.get('/:id/explore', async (req, res, next) => {
    const rep = reports.get(req.params.id);
    if (!rep?.explore) return res.status(404).json({ error: 'This report has no field list' });
    const allowed = new Set(rep.explore.fields().dims.map((d) => d.name)); // whitelist: only the query's own columns
    const pick = (v) => String(v || '').split(',').filter(Boolean);
    const by = [...pick(req.query._rows), ...pick(req.query._cols)];
    const bad = by.filter((f) => !allowed.has(f));
    if (bad.length) return res.status(400).json({ error: `Not a field of this report: ${bad.join(', ')}` });
    if (by.length > 8 || new Set(by).size !== by.length) return res.status(400).json({ error: 'Use each field once, at most 8 fields' });
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });
    const query = Object.fromEntries(Object.entries(req.query).filter(([k]) => !k.startsWith('_')));
    try {
      const out = await runSectionWith(rep, 'explore|' + by.join(','), rep.explore.section(by), query, ac.signal, { waitMs: config.engine.waitMs });
      if (out.data?.rows?.length > 20000) return res.status(413).json({ error: `${out.data.rows.length.toLocaleString('en-IN')} groups: too many to show. Use fewer or broader fields, or a shorter date range.` });
      res.json(out);
    } catch (e) { if (e.name !== 'AbortError') next(e); }
  });

  r.get('/:id/sections/:section/sql', async (req, res, next) => {
    const rep = reports.get(req.params.id);
    if (!rep) return res.status(404).json({ error: 'Unknown report' });
    if (config.multiTenant && !isStudioAdmin(req.session?.user)) return res.status(403).json({ error: 'Only RDL Studio admins (STUDIO_ADMINS) can see the SQL' });
    try { res.json(await sectionSql(rep, req.params.section, req.query)); } catch (e) { next(e); }
  });

  // "SQL files" panel: RDL datasets, section SQL, SQL pack, source RDL, called procedures (read-only, every user)
  r.get('/:id/source', async (req, res, next) => { try { res.json(await reportSource(req.params.id)); } catch (e) { next(e); } });
  r.get('/:id/source/rdl', async (req, res, next) => {
    try { const s = await reportRdl(req.params.id); res.type('application/xml; charset=utf-8'); if (req.query.download) res.attachment(s.name); res.send(s.text); } catch (e) { next(e); }
  });
  r.get('/:id/source/object', async (req, res, next) => { try { res.json(await objectDefinition(req.params.id, req.query.name)); } catch (e) { next(e); } });

  r.get('/:id/reconcile', async (req, res, next) => {
    const rep = reports.get(req.params.id);
    if (!rep?.reconcile) return res.status(404).json({ error: 'This report has no reconciliation' });
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableEnded) ac.abort(); });
    try {
      const p = parseParams(rep.params, req.query);
      const ctx = await prepare(rep, p, ac.signal);
      res.json(await rep.reconcile(ctx, { signal: ac.signal, query: req.query, runSection, runSql }));
    } catch (e) {
      if (e.name === 'AbortError') return;
      next(e);
    }
  });

  return r;
}

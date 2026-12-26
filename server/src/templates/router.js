// /api/templates: list, check a name, save, delete. Who may save at which scope:
//   USER     anyone signed in (their own templates, in the company they are signed in to)
//   COMPANY  TEMPLATE_COMPANY_EDITORS (default "type:ADMIN") and Studio admins
//   APP      TEMPLATE_APP_EDITORS (default: the STUDIO_ADMINS list)
// Single database mode (no login): everything allowed, kept in a file.
import { Router } from 'express';
import { config } from '../config.js';
import { currentTenant } from '../tenant/context.js';
import { isStudioAdmin } from '../tenant/auth.js';
import { templateStore, TemplateError, cleanName, badName, takenMsg } from './store.js';

const listEnv = (v, d) => (v == null || v === '' ? d : v).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const matches = (user, list) => !!user && (list.includes(String(user.login || '').toLowerCase()) || (!!user.type && list.includes('type:' + String(user.type).toLowerCase())));

function who(req) {
  if (!config.multiTenant) return { clientId: '_', login: 'local', company: true, app: true };
  const u = req.session.user, admin = isStudioAdmin(u);
  return {
    clientId: String(currentTenant().clientId), login: u.login, user: u,
    company: admin || matches(u, listEnv(process.env.TEMPLATE_COMPANY_EDITORS, 'type:ADMIN')),
    app: admin || matches(u, listEnv(process.env.TEMPLATE_APP_EDITORS, (process.env.STUDIO_ADMINS || ''))),
  };
}
const may = (w, scope) => scope === 'USER' || (scope === 'COMPANY' && w.company) || (scope === 'APP' && w.app);
const canEdit = (w, t) => (t.scope === 'USER' ? t.ownerLogin?.toLowerCase() === w.login.toLowerCase() && t.clientId === w.clientId
  : t.scope === 'COMPANY' ? w.company && t.clientId === w.clientId : w.app);

const ID = /^[\w-]{1,128}$/;
const strs = (a, max, ok) => {
  if (a == null) return [];
  if (!Array.isArray(a) || a.length > max) throw new TemplateError(400, 'BAD_INPUT', 'Bad list in the template.');
  return a.map((x) => { const v = String(x); if (ok && !ok(v)) throw new TemplateError(400, 'BAD_INPUT', `Not a field of this report: ${v}`); return v; });
};

/** keep only what the page can render, checked against the report's own parameters, fields and sections */
function cleanDef(rep, kind, body) {
  const d = body.def || {};
  const P = rep.params || {};
  const dates = d.dates === 'fixed' ? 'fixed' : 'today';
  const filters = {};
  for (const [k, v] of Object.entries(d.filters || {})) {
    if (!P[k]) continue;
    if (P[k].type === 'date' && dates !== 'fixed') continue;
    if (Array.isArray(v)) filters[k] = strs(v, 100).map((x) => x.slice(0, 200));
    else if (v != null && v !== '' && String(v).length <= 200) filters[k] = String(v);
  }
  const out = { v: 1, dates, filters };
  // chosen columns of the saved section(s): { sectionId: [column keys in order] }
  if (d.columns && typeof d.columns === 'object' && !Array.isArray(d.columns)) {
    const c = {};
    for (const [sec, keys] of Object.entries(d.columns).slice(0, 300)) if (ID.test(sec) && Array.isArray(keys) && keys.length) c[sec] = strs(keys, 80).map((k) => k.slice(0, 80));
    if (Object.keys(c).length) out.columns = c;
  }
  if (kind === 'VIEW') {
    if (!rep.explore) throw new TemplateError(400, 'BAD_INPUT', 'This report has no “Build your own view”.');
    const f = rep.explore.fields();
    const dims = new Set(f.dims.map((x) => x.name)), vals = new Set([...f.measures.map((x) => x.name), ...f.ratios.map((x) => x.name)]);
    const rows = strs(d.rows, 8, (x) => dims.has(x)), cols = strs(d.cols, 8, (x) => dims.has(x)), v = strs(d.vals, 40, (x) => vals.has(x));
    if (new Set([...rows, ...cols]).size !== rows.length + cols.length || rows.length + cols.length > 8) throw new TemplateError(400, 'BAD_INPUT', 'Use each field once, at most 8 fields.');
    if (!v.length) throw new TemplateError(400, 'BAD_INPUT', 'Pick at least one value.');
    Object.assign(out, { component: 'pivot', rows, cols, vals: v, subtotals: d.subtotals !== false });
  } else if (kind === 'SECTION') {
    const s = String(body.sectionId || '');
    if (!ID.test(s)) throw new TemplateError(400, 'BAD_INPUT', 'Bad section.');
    Object.assign(out, { component: 'section', section: s, title: String(d.title || s).slice(0, 120) });
  } else if (kind === 'REPORT') {
    const secs = strs(d.sections, 300, (x) => ID.test(x));
    if (!secs.length) throw new TemplateError(400, 'BAD_INPUT', 'Open at least one section to save the report.');
    Object.assign(out, { component: 'report', sections: secs });
  } else throw new TemplateError(400, 'BAD_INPUT', 'Bad template kind.');
  if (JSON.stringify(out).length > 32000) throw new TemplateError(400, 'BAD_INPUT', 'Template too large.');
  return out;
}

export function templatesRouter(reports) {
  const r = Router();
  const store = templateStore();
  const wrap = (fn) => async (req, res, next) => {
    try { await fn(req, res); } catch (e) {
      if (e instanceof TemplateError) return res.status(e.status).json({ error: e.message, code: e.code, clash: e.clash });
      next(e);
    }
  };
  const ready = async () => { const s = await store.status(); if (!s.ready) throw new TemplateError(503, 'NOT_READY', s.message); return s; };

  r.get('/', wrap(async (req, res) => {
    const w = who(req), s = await store.status();
    const items = s.ready ? (await store.list(w)).filter((t) => reports.has(t.reportId)).map((t) => ({ ...t, canEdit: canEdit(w, t) })) : [];
    res.json({ store: store.kind, ready: s.ready, message: s.message || '', canCompany: w.company, canApp: w.app, login: w.login, items });
  }));

  r.get('/check', wrap(async (req, res) => {
    await ready();
    const w = who(req), name = cleanName(req.query.name), scope = String(req.query.scope || 'USER').toUpperCase();
    const bad = badName(name);
    if (bad) return res.json({ ok: false, reason: bad });
    if (!['USER', 'COMPANY', 'APP'].includes(scope)) return res.json({ ok: false, reason: 'Bad scope.' });
    const sameAsReport = [...reports.values()].find((x) => x.title && x.title.trim().toLowerCase() === name.toLowerCase());
    if (sameAsReport) return res.json({ ok: false, reason: `“${sameAsReport.title}” is the name of a report in the sidebar. Pick another name.` });
    const c = await store.check(w, name, scope, req.query.id || null);
    res.json(c ? { ok: false, reason: takenMsg(c, w), clash: { scope: c.scope, name: c.name } } : { ok: true, name });
  }));

  r.post('/', wrap(async (req, res) => {
    await ready();
    const w = who(req), b = req.body || {};
    const rep = reports.get(String(b.reportId || ''));
    if (!rep) throw new TemplateError(400, 'BAD_INPUT', 'Unknown report.');
    const scope = String(b.scope || 'USER').toUpperCase(), kind = String(b.kind || '').toUpperCase();
    if (!may(w, scope)) throw new TemplateError(403, 'NO_RIGHT', scope === 'APP' ? 'Only application admins can save templates for the whole application.' : 'Only company admins can save templates for the whole company.');
    const name = cleanName(b.name), bad = badName(name);
    if (bad) throw new TemplateError(400, 'BAD_INPUT', bad);
    const sameAsReport = [...reports.values()].find((x) => x.title && x.title.trim().toLowerCase() === name.toLowerCase());
    if (sameAsReport) throw new TemplateError(409, 'NAME_TAKEN', `“${sameAsReport.title}” is the name of a report in the sidebar. Pick another name.`);
    let ownerLogin = null;
    if (b.id) { // change an existing one: only who may edit it, and only to a scope they may use
      const cur = await store.get(b.id);
      if (!cur) throw new TemplateError(404, 'NOT_FOUND', 'This template was deleted.');
      if (!canEdit(w, cur)) throw new TemplateError(403, 'NO_RIGHT', 'You cannot change this template. Use “Save as new” to keep your own copy.');
      if (cur.scope === 'USER' && scope === 'USER') ownerLogin = cur.ownerLogin;
    }
    const def = cleanDef(rep, kind, b);
    const t = await store.save(w, { id: b.id || null, rowVer: b.rowVer || null, name, scope, kind, reportId: rep.id, sectionId: kind === 'SECTION' ? def.section : null, def, description: String(b.description || '').slice(0, 400), ownerLogin });
    res.json({ ...t, canEdit: true });
  }));

  r.delete('/:id', wrap(async (req, res) => {
    await ready();
    const w = who(req), cur = await store.get(req.params.id);
    if (!cur) throw new TemplateError(404, 'NOT_FOUND', 'This template was already deleted.');
    if (!canEdit(w, cur)) throw new TemplateError(403, 'NO_RIGHT', 'You cannot delete this template.');
    await store.remove(w, cur.id, req.query.rowVer || null);
    res.json({ ok: true });
  }));
  return r;
}

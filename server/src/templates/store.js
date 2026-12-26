// Report templates: one row per saved template in RC26masterDB (webapp.ReportTemplate), read and written only
// through the procedures of server/sql/master/01_report_templates.sql. Without a master database (single
// database mode) the same rules run on a JSON file, <REPORTS_DATA_DIR>/_templates.json.
//
// A template = { id, name, scope: USER|COMPANY|APP, kind: VIEW|SECTION|REPORT, reportId, sectionId, def, rowVer, ... }
// def holds everything the page needs to render it (component, fields, sections, filters); see TEMPLATES.md.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { getMasterPool, sql } from '../db.js';
import { DATA_DIR } from '../engine/store.js';

export class TemplateError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; Object.assign(this, extra); }
}

/** the same normalisation as the SQL procedure: trim, collapse inner spaces */
export const cleanName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
export const nameKey = (s) => cleanName(s).toLowerCase();
export function badName(n) {
  if (n.length < 3 || n.length > 80) return 'The name must be 3 to 80 characters.';
  if (/[<>\u0000-\u001f]/.test(n)) return 'The name cannot contain < or > or control characters.';
  return '';
}
const SCOPE_ORDER = { APP: 0, COMPANY: 1, USER: 2 };

/** VISIBLE rule (the one chosen): no user ever sees two templates with the same name */
function clashes(rule, t, want) {
  if (rule === 'GLOBAL') return true;
  if (rule === 'SCOPE') return t.scope === want.scope && (t.clientId || '') === (want.scope === 'APP' ? '' : want.clientId) && (t.ownerLogin || '') === (want.scope === 'USER' ? want.login : '');
  if (want.scope === 'APP' || t.scope === 'APP') return true;
  if (want.scope === 'COMPANY') return t.clientId === want.clientId;
  return t.clientId === want.clientId && (t.scope === 'COMPANY' || t.ownerLogin === want.login);
}

const fromRow = (r) => r && ({
  id: String(r.TemplateId), name: r.TemplateName, scope: r.Scope, clientId: r.ClientId ?? null, ownerLogin: r.OwnerLogin ?? null,
  kind: r.Kind, reportId: r.ReportId, sectionId: r.SectionId ?? null, def: JSON.parse(r.Definition || '{}'), description: r.Description ?? '',
  rowVer: r.RowVer, createdBy: r.CreatedBy, createdAt: r.CreatedAt, updatedBy: r.UpdatedBy ?? null, updatedAt: r.UpdatedAt ?? null,
});

/* ---------------- RC26masterDB ---------------- */
const masterStore = {
  kind: 'master',
  async status() {
    const pool = await getMasterPool();
    const r = await pool.request().query(`SELECT OBJECT_ID(N'webapp.ReportTemplate', N'U') AS t, OBJECT_ID(N'webapp.usp_ReportTemplate_Save', N'P') AS p,
      HAS_PERMS_BY_NAME(N'webapp.usp_ReportTemplate_Save', N'OBJECT', N'EXECUTE') AS canExec`);
    const x = r.recordset[0];
    if (!x.t || !x.p) return { ready: false, message: `The templates table is not installed in ${config.master.database}. A DBA runs server/sql/master/01_report_templates.sql once (see TEMPLATES.md).` };
    if (!x.canExec) return { ready: false, message: `The master login ${config.master.user} cannot run the template procedures. Run the GRANT part at the end of server/sql/master/01_report_templates.sql.` };
    return { ready: true };
  },
  async list(who) {
    const r = await (await getMasterPool()).request().input('ClientId', sql.NVarChar(50), who.clientId).input('Login', sql.NVarChar(128), who.login)
      .execute('webapp.usp_ReportTemplate_List');
    return r.recordset.map(fromRow);
  },
  async get(id) {
    const r = await (await getMasterPool()).request().input('TemplateId', sql.Int, Number(id)).execute('webapp.usp_ReportTemplate_Get');
    return fromRow(r.recordset[0]) || null;
  },
  async check(who, name, scope, id) {
    const r = await (await getMasterPool()).request().input('Name', sql.NVarChar(200), name).input('Scope', sql.VarChar(10), scope)
      .input('ClientId', sql.NVarChar(50), who.clientId).input('Login', sql.NVarChar(128), who.login).input('TemplateId', sql.Int, id ? Number(id) : null)
      .execute('webapp.usp_ReportTemplate_CheckName');
    const c = r.recordset[0];
    return c ? { name: c.TemplateName, scope: c.Scope, owner: c.OwnerLogin || '' } : null;
  },
  async save(who, t) {
    try {
      const r = await (await getMasterPool()).request()
        .input('TemplateId', sql.Int, t.id ? Number(t.id) : null).input('RowVer', sql.VarChar(20), t.rowVer || null)
        .input('Name', sql.NVarChar(200), t.name).input('Scope', sql.VarChar(10), t.scope).input('ClientId', sql.NVarChar(50), who.clientId)
        .input('Login', sql.NVarChar(128), t.ownerLogin || who.login).input('Kind', sql.VarChar(10), t.kind).input('ReportId', sql.NVarChar(128), t.reportId)
        .input('SectionId', sql.NVarChar(128), t.sectionId || null).input('Definition', sql.NVarChar(sql.MAX), JSON.stringify(t.def))
        .input('Description', sql.NVarChar(400), t.description || null).input('By', sql.NVarChar(128), who.login)
        .execute('webapp.usp_ReportTemplate_Save');
      return fromRow(r.recordset[0]);
    } catch (e) { throw sqlError(e, who); }
  },
  async remove(who, id, rowVer) {
    try {
      await (await getMasterPool()).request().input('TemplateId', sql.Int, Number(id)).input('RowVer', sql.VarChar(20), rowVer || null)
        .input('By', sql.NVarChar(128), who.login).execute('webapp.usp_ReportTemplate_Delete');
    } catch (e) { throw sqlError(e); }
  },
};
// the procedures raise "TPL5000x|..." with RAISERROR (SQL Server 2008: no THROW)
function sqlError(e, who) {
  const m = String(e.message || '').match(/TPL(500\d\d)\|([\s\S]*)$/);
  const n = m ? Number(m[1]) : e.number || e.originalError?.info?.number, text = m ? m[2] : e.message;
  if (n === 50001) { const [, scope, owner, ...rest] = text.split('|'); const c = { scope, owner, name: rest.join('|') }; return new TemplateError(409, 'NAME_TAKEN', takenMsg(c, who), { clash: { scope, name: c.name } }); }
  if (n === 50002) return new TemplateError(409, 'CHANGED', 'Someone changed or deleted this template after you opened it. Reload the page and try again.');
  if (n === 50003) return new TemplateError(404, 'NOT_FOUND', 'This template was deleted.');
  if (n === 50004 || n === 50005) return new TemplateError(400, 'BAD_INPUT', text);
  if (n === 2601 || n === 2627) return new TemplateError(409, 'NAME_TAKEN', 'This name is already used. Pick another name.');
  return e;
}
const whose = (c, who) => (c.scope === 'APP' ? 'an application template' : c.scope === 'COMPANY' ? 'a company template'
  : who && c.owner && c.owner.toLowerCase() === String(who.login).toLowerCase() ? 'one of your templates' : 'another user’s template in this company');
export const takenMsg = (c, who) => `“${c.name}” is already used by ${whose(c, who)}. Pick another name.`;

/* ---------------- file (single database, no master) ---------------- */
const file = () => path.join(DATA_DIR, '_templates.json');
const readAll = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return { rule: 'VISIBLE', next: 1, items: [] }; } };
const writeAll = (d) => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(file() + '.tmp', JSON.stringify(d, null, 2)); fs.renameSync(file() + '.tmp', file()); };
let lock = Promise.resolve(); // one write at a time (same as the SERIALIZABLE transaction)
const locked = (fn) => { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; };
const visible = (t, who) => t.active && (t.scope === 'APP' || (t.clientId === who.clientId && (t.scope === 'COMPANY' || t.ownerLogin === who.login)));

const fileStore = {
  kind: 'file',
  async status() { return { ready: true, message: 'Templates are kept in a file because no master database is set (single database mode).' }; },
  async list(who) {
    return readAll().items.filter((t) => visible(t, who)).sort((a, b) => SCOPE_ORDER[b.scope] - SCOPE_ORDER[a.scope] || a.name.localeCompare(b.name)).map(({ active, key, ...t }) => t);
  },
  async get(id) { const t = readAll().items.find((x) => x.id === String(id) && x.active); if (!t) return null; const { active, key, ...rest } = t; return rest; },
  async check(who, name, scope, id) {
    const d = readAll(), k = nameKey(name);
    const want = { scope, clientId: who.clientId, login: who.login };
    const c = d.items.filter((t) => t.active && t.key === k && t.id !== String(id || '') && clashes(d.rule, t, want)).sort((a, b) => SCOPE_ORDER[a.scope] - SCOPE_ORDER[b.scope])[0];
    return c ? { name: c.name, scope: c.scope, owner: c.ownerLogin || '' } : null;
  },
  save(who, t) {
    return locked(async () => {
      const d = readAll(), n = cleanName(t.name);
      const bad = badName(n); if (bad) throw new TemplateError(400, 'BAD_INPUT', bad);
      let cur = null;
      if (t.id) {
        cur = d.items.find((x) => x.id === String(t.id) && x.active);
        if (!cur) throw new TemplateError(404, 'NOT_FOUND', 'This template was deleted.');
        if (cur.rowVer !== t.rowVer) throw new TemplateError(409, 'CHANGED', 'Someone changed or deleted this template after you opened it. Reload the page and try again.');
      }
      const owner = t.ownerLogin || who.login;
      const c = await this.check({ ...who, login: owner }, n, t.scope, t.id);
      if (c) throw new TemplateError(409, 'NAME_TAKEN', takenMsg(c, who), { clash: { scope: c.scope, name: c.name } });
      const now = new Date().toISOString();
      const row = {
        ...(cur || { id: String(d.next++), createdBy: who.login, createdAt: now }), name: n, key: nameKey(n), scope: t.scope,
        clientId: t.scope === 'APP' ? null : who.clientId, ownerLogin: t.scope === 'USER' ? owner : null, kind: t.kind, reportId: t.reportId,
        sectionId: t.sectionId || null, def: t.def, description: t.description || '', active: true, rowVer: crypto.randomBytes(8).toString('hex'),
        ...(cur ? { updatedBy: who.login, updatedAt: now } : {}),
      };
      d.items = [...d.items.filter((x) => x.id !== row.id), row];
      writeAll(d);
      const { active, key, ...out } = row; return out;
    });
  },
  remove(who, id, rowVer) {
    return locked(async () => {
      const d = readAll(), cur = d.items.find((x) => x.id === String(id) && x.active);
      if (!cur || (rowVer && cur.rowVer !== rowVer)) throw new TemplateError(409, 'CHANGED', 'Template not found or changed after you opened it.');
      Object.assign(cur, { active: false, updatedBy: who.login, updatedAt: new Date().toISOString() });
      writeAll(d);
    });
  },
};

export function templateStore() {
  const want = (process.env.TEMPLATES_STORE || 'auto').toLowerCase();
  return want === 'file' || !config.multiTenant ? fileStore : masterStore;
}

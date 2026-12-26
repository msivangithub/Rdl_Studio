// Templates (saved in RC26masterDB, webapp.ReportTemplate): the list for the signed-in user and company,
// the template the page is showing, and the "Save as template" dialog any section can open.
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';
import { tr } from './i18n.js';

export const TemplatesContext = createContext({ list: null, template: null, openSave: () => {}, reload: () => {} });
export const useTemplates = () => useContext(TemplatesContext);

/** does the page show this section? (all of them unless a section or report template is open) */
export function shows(template, id) {
  if (!template) return true;
  const d = template.def;
  if (template.kind === 'SECTION') return d.section === id;
  if (template.kind === 'REPORT') return d.sections.includes(id);
  return false; // VIEW: only the view
}

export function useTemplateList(tenant) {
  const [list, setList] = useState(null);
  const reload = useCallback(() => api.templates().then(setList, (e) => setList({ ready: false, message: e.message, items: [] })), []);
  useEffect(() => { reload(); }, [reload, tenant]);
  return [list, reload];
}

export const KIND_LABEL = { VIEW: 'view', SECTION: 'section', REPORT: 'report' };
export const SCOPE_TITLE = { USER: 'My templates', COMPANY: 'Company templates', APP: 'Application templates' };

/** page level: "Save as template" knows the report and its current filters (dates kept apart) */
export function usePageTemplates(reportId, params, dateKeys, columns) {
  const app = useTemplates();
  const dk = dateKeys.join(',');
  return React.useMemo(() => {
    if (!app.openSaveApp) return app;
    const filters = {}, dateValues = {};
    for (const [k, v] of Object.entries(params || {})) (dk.split(',').includes(k) ? dateValues : filters)[k] = v;
    // the columns chosen in the saved section(s) go with the template
    const colsOf = (ids) => Object.fromEntries(ids.filter((id) => columns?.[id]).map((id) => [id, columns[id]]));
    return { ...app, openSave: (r) => app.openSaveApp({ ...r, reportId, def: { ...r.def, filters, columns: colsOf(r.kind === 'SECTION' ? [r.sectionId] : r.def.sections || []) }, dateValues }) };
  }, [app, reportId, params, dk, columns]);
}

const SCOPE_WORD = { USER: 'only you', COMPANY: 'everyone in this company', APP: 'every company' };
/** the line under the filters: which template is open, or the button to save the report as one */
export function TemplateBar({ template, reportId, onSaveReport }) {
  const { openSave } = useTemplates();
  if (template) return (
    <p className="tpl-bar"><b>Template: {template.name}</b> <span className="note">{KIND_LABEL[template.kind]} · seen by {SCOPE_WORD[template.scope]}{template.def.dates === 'fixed' ? ' · saved dates' : ''}</span>
      {onSaveReport && template.kind === 'REPORT' && openSave && <button type="button" className="linkish" onClick={onSaveReport}>Save changes</button>}
      <a href={'#/' + reportId}>Open the full report</a></p>
  );
  return openSave && onSaveReport ? <p className="tpl-bar"><button type="button" onClick={onSaveReport}>{tr('save_report_template', 'Save report as template')}</button> <span className="note">keeps the open sections and the filters; pick a section's own “Save section as template” for one section.</span></p> : null;
}

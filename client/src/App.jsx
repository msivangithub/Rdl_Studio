// App shell: left menu with every report (hand-built and converted by RDL Studio) and RDL Studio itself.
// URL hash: #/<report id>, #/studio, #/t/<template id>.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { reports as builtIn } from './reports/index.js';
import GenericReport from './reports/GenericReport.jsx';
import StudioPage from './studio/StudioPage.jsx';
import DesignerPage from './designer/DesignerPage.jsx';
import ProgressBar from './components/ProgressBar.jsx';
import SqlIndex from './reports/SqlIndex.jsx';
import { api } from './lib/api.js';
import Login from './Login.jsx';
import SetupBanner from './SetupBanner.jsx';
import SaveTemplate from './components/SaveTemplate.jsx';
import ThemePicker from './components/ThemePicker.jsx';
import { useThemeFor } from './lib/theme.js';
import { APP_VERSION } from '../../shared/version.js';
import { TemplatesContext, useTemplateList, SCOPE_TITLE, KIND_LABEL } from './lib/templates.jsx';
import ManchalaI18n, { tr } from './lib/i18n.js';
import { useI18n, LanguageSwitcher } from './lib/i18n.react.jsx';
import { useDevMode, setDevAllowed, canUseDev } from './lib/mode.js';

const idFromHash = () => (location.hash.match(/^#\/(studio\/designer\/[\w-]+|t\/[\w-]+|[\w-]+)/) || [])[1];

function DevToggle() {
  const [dev, setDev, can] = useDevMode();
  if (!can) return null;
  return (
    <p className="side-dev">
      <button type="button" className={'dev-toggle' + (dev ? ' on' : '')} aria-pressed={dev} onClick={() => setDev(!dev)}
        title={dev ? 'Developer mode: Designer, Build your own view, columns and templates are shown. Press to go back to report mode.' : 'Report mode (what clients see). Press for developer mode: Designer, Build your own view, columns, templates.'}>🔧 Dev</button>
      <span className="note">{dev ? 'Developer mode' : 'Report mode'}</span>
    </p>
  );
}

function Sidebar({ list, err, current, q, setQ, onRetry, open, setOpen, me, onSwitch, onLogout, tpl, onDeleteTemplate }) {
  const [dev] = useDevMode();
  const ql = q.trim().toLowerCase();
  const shown = list.filter((r) => !ql || r.title.toLowerCase().includes(ql) || (r.source || '').toLowerCase().includes(ql));
  const hand = shown.filter((r) => !r.generic), conv = shown.filter((r) => r.generic);
  const canDesign = (!me?.auth || !!me?.studioAdmin) && dev; // report mode: no edit links
  const link = (r) => <li key={r.id} className={r.generic && canDesign ? 'with-design' : undefined}><a href={'#/' + r.id} aria-current={current === r.id ? 'page' : undefined} title={r.source} onClick={() => setOpen(false)}>{r.title}</a>
    {r.generic && canDesign && <a className={'design-link' + (current === 'studio/designer/' + r.id ? ' on' : '')} href={'#/studio/designer/' + r.id} title={`Report Designer: change ${r.title} (parameters, SQL, columns, filters)`} aria-label={`Design ${r.title}`} onClick={() => setOpen(false)}>✎</a>}</li>;
  return (
    <aside className={'side' + (open ? ' open' : '') + (dev ? ' dev' : '')} aria-label={tr('reports', 'Reports')}>
      {dev && <p className="side-head"><span className="dev-badge" title="Developer mode is on">DEV</span></p>}
      {me?.auth && (
        <div className="who">
          <b>{me.user.name}</b>
          {me.tenants.length > 1
            ? <select aria-label="Company" value={me.tenant} onChange={(e) => onSwitch(e.target.value)}>{me.tenants.map((t) => <option key={t}>{t}</option>)}</select>
            : <span className="note">{me.tenant}</span>}
          <button type="button" onClick={onLogout}>{tr('sign_out', 'Sign out')}</button>
        </div>
      )}
      {dev && <a className={'side-studio' + (current === 'studio' ? ' on' : '')} href="#/studio" onClick={() => setOpen(false)}>{tr('rdl_studio', 'RDL Studio')} <small>attach · convert · save</small></a>}
      <a className={'side-link' + (current === 'sql-index' ? ' on' : '')} href="#/sql-index" onClick={() => setOpen(false)}>{tr('sql_index', 'SQL files index')}</a>
      <input type="search" placeholder={`${tr('search_reports', 'Search reports')} (${list.length})`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr('search_reports', 'Search reports')} />
      {err && <p className="note sec-err">{err} <button type="button" onClick={onRetry}>{tr('try_again', 'Try again')}</button></p>}
      {tpl && !tpl.ready && tpl.message && <p className="note sec-err">{tpl.message}</p>}
      {dev && tpl && !(tpl.items || []).length && <><h4>{tr('templates', 'Templates')}</h4><p className="note side-hint">{tpl.ready ? 'None yet. Open a report and press “Save report as template”, “Save section as template” or, in Build your own view, “Save as template”.' : 'Templates are not installed yet (see above).'}</p></>}
      {['USER', 'COMPANY', 'APP'].map((sc) => {
        const items = (tpl?.items || []).filter((t) => t.scope === sc && (!ql || t.name.toLowerCase().includes(ql)));
        if (!items.length) return null;
        return (
          <React.Fragment key={sc}>
            <h4>{SCOPE_TITLE[sc]} <span className="note">{items.length}</span></h4>
            <ul className="views">{items.map((t) => (
              <li key={t.id}><a href={'#/t/' + t.id} aria-current={current === 't/' + t.id ? 'page' : undefined} onClick={() => setOpen(false)}>{t.name} <small>{KIND_LABEL[t.kind]} · {(list.find((r) => r.id === t.reportId) || {}).title || t.reportId}</small></a>
                {t.canEdit && <button type="button" className="x" aria-label={`Delete template ${t.name}`} title="Delete this template" onClick={() => onDeleteTemplate(t)}>✕</button>}</li>))}</ul>
          </React.Fragment>
        );
      })}
      {hand.length > 0 && <><h4>{tr('reports', 'Reports')}</h4><ul>{hand.map(link)}</ul></>}
      <h4>{tr('converted', 'Converted from RDL')} <span className="note">{conv.length}</span></h4>
      {conv.length ? <ul>{conv.map(link)}</ul> : <p className="note">{ql ? 'No match.' : 'None yet. Open RDL Studio, attach .rdl files and press “Save as report”.'}</p>}
      <LanguageSwitcher companyLocale={me?.locale} />
      <ThemePicker />
      <DevToggle />
      <p className="note side-ver" title={`Screen built ${__BUILT_AT__}`}>{tr('version', 'Version')} {APP_VERSION}{me?.version && me.version !== APP_VERSION ? ` · server ${me.version}` : ''}</p>
    </aside>
  );
}

export default function App() {
  useI18n(); // the whole screen follows a language change
  const [me, setMe] = useState(undefined); // undefined = checking, null = must sign in
  const checkMe = useCallback(() => api.me().then(setMe, (e) => setMe(e.status === 401 ? null : { auth: false })), []);
  useEffect(() => { checkMe(); }, [checkMe]);
  useEffect(() => { const on = () => setMe(null); addEventListener('auth:lost', on); return () => removeEventListener('auth:lost', on); }, []);
  if (me === undefined) return <main className="login"><p className="note">Loading…</p></main>;
  if (me === null) return <Login onDone={checkMe} />;
  return <Shell me={me} setMe={setMe} checkMe={checkMe} />;
}

function Shell({ me, checkMe }) {
  useLayoutEffect(() => { setDevAllowed(canUseDev(me)); }, [me]);
  const [dev] = useDevMode();
  api.canSeeSql = (!me.auth || !!me.studioAdmin) && dev; // per-section "Show SQL": developer mode only
  // I18N_APPLY_COMPANY_LOCALE=true: the company's locale (webapp.clientmaster.Country) once per sign-in;
  // otherwise (default) nothing is applied until the user picks a language in the menu
  useEffect(() => {
    if (!me.applyCompanyLocale || !me.locale) return;
    const k = 'rdl.lang.auto:' + (me.tenant || '');
    try { if (sessionStorage.getItem(k) || sessionStorage.getItem('rdl.lang')) return; sessionStorage.setItem(k, '1'); } catch { /* private mode */ }
    ManchalaI18n.setLang(me.locale);
  }, [me.applyCompanyLocale, me.locale, me.tenant]);
  useThemeFor(me.auth ? me.user?.login : null);
  const [id, setId] = useState(idFromHash() || builtIn[0].id);
  const [list, setList] = useState(builtIn.map((r) => ({ id: r.id, title: r.title, generic: false })));
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);

  const [tpl, reloadTpl] = useTemplateList(me.tenant);
  const [saving, setSaving] = useState(null); // the "Save as template" request on screen
  const onDeleteTemplate = async (t) => {
    if (!window.confirm(`Delete the template “${t.name}”? Everyone who could open it loses it.`)) return;
    try { await api.deleteTemplate(t.id, t.rowVer); } catch (e) { window.alert(e.message); }
    reloadTpl();
    if (id === 't/' + t.id) location.hash = '#/' + t.reportId;
  };
  const onSavedTemplate = (t) => { setSaving(null); reloadTpl(); location.hash = '#/t/' + t.id; };
  const load = useCallback(() => { setErr(''); api.reports().then(setList, (e) => setErr('Could not load the report list: ' + e.message)); }, []);
  useEffect(load, [load]);
  const [gen, setGen] = useState(0); // bumps on company switch: every page reloads its data
  const onSwitch = async (t) => { await api.switchTenant(t); await checkMe(); setGen((g) => g + 1); setOpen(false); };
  const onLogout = async () => { await api.logout().catch(() => {}); try { Object.keys(sessionStorage).filter((k) => k.startsWith('rdl.lang')).forEach((k) => sessionStorage.removeItem(k)); } catch { /* private mode */ } ManchalaI18n.reset(); checkMe(); };
  useEffect(() => {
    const on = () => { const h = idFromHash(); if (h) setId(h); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  const designId = id.startsWith('studio/designer/') ? id.slice('studio/designer/'.length) : null;
  const tplId = id.startsWith('t/') ? id.slice(2) : null;
  const template = tplId ? (tpl?.items || []).find((t) => t.id === tplId) || null : null;
  const rid = template ? template.reportId : id;
  const tctx = useMemo(() => ({ list: tpl, template, reload: reloadTpl, openSaveApp: tpl && dev ? setSaving : null }), [tpl, template, reloadTpl, dev]);
  const hand = designId ? null : builtIn.find((r) => r.id === rid);
  const entry = useMemo(() => list.find((r) => r.id === rid), [list, rid]);
  const title = designId ? 'Report Designer · ' + (list.find((r) => r.id === designId)?.title || designId) : template ? template.name : id === 'studio' ? 'RDL Studio' : id === 'sql-index' ? 'SQL files index' : hand?.title || entry?.title || 'Reports';
  useEffect(() => { document.title = title; }, [title]);
  useEffect(() => { window.scrollTo(0, 0); }, [id]);

  let page;
  if (designId && (!me.auth || me.studioAdmin)) page = <DesignerPage key={designId} id={designId} onSaved={load} />;
  else if (designId) page = <div className="band top"><h1>Report Designer</h1><p className="note">Changing a report changes it for every company, so only RDL Studio admins (STUDIO_ADMINS in server/.env) can use the Report Designer. You are signed in as <b>{me.user?.login}</b>.</p></div>;
  else if (id === 'studio' && (!me.auth || me.studioAdmin)) page = <StudioPage onSaved={load} />;
  else if (id === 'studio') page = <div className="band top"><h1>RDL Studio</h1><p className="note">Converting RDL files (one or many, or a .zip) changes the reports of every company, so only Studio admins can use it. You are signed in as <b>{me.user?.login}</b>{me.user?.type ? ` (${me.user.type})` : ''}. Ask your administrator to add your login, or <code>type:{me.user?.type || 'YOURTYPE'}</code>, to <code>STUDIO_ADMINS</code> in <code>server/.env</code> and restart the server.</p></div>;
  else if (id === 'sql-index') page = <SqlIndex />;
  else if (tplId && !template) page = <div className="band top"><p className="note">{tpl ? 'This template was deleted, or you cannot open it in this company.' : 'Loading the template…'}</p></div>;
  else if (hand) { const C = hand.component; page = <C key={id} template={template} />; }
  else if (entry?.generic || rid.startsWith('rdl-')) page = <GenericReport key={id} id={rid} template={template} />;
  else page = <div className="band top"><p className="note">Unknown report “{id}”. Pick one from the menu.</p></div>;

  return (
    <div className="shell">
      <button type="button" className="side-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>☰ {tr('reports', 'Reports')}</button>
      <Sidebar list={list} err={err} current={id} q={q} setQ={setQ} onRetry={load} open={open} setOpen={setOpen} me={me} onSwitch={onSwitch} onLogout={onLogout} tpl={tpl} onDeleteTemplate={onDeleteTemplate} />
      <TemplatesContext.Provider value={tctx}>
        <main className="page" key={gen}><ProgressBar />{me.version && me.version !== APP_VERSION && <p className="note sec-err band" role="alert"><b>This screen is version {APP_VERSION} but the server is {me.version}.</b> In the project folder run <code>npm run build</code>, restart the server, then reload this page (Ctrl+F5).</p>}{me.auth && <SetupBanner tenant={me.tenant} />}{page}</main>
        {saving && <SaveTemplate req={saving} existing={template} info={tpl} company={me.auth ? me.tenant : ''} onClose={() => setSaving(null)} onSaved={onSavedTemplate} />}
      </TemplatesContext.Provider>
    </div>
  );
}

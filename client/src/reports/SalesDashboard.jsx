// SDashBoard.rdl as a React page. Same layout and figures as the HTML dashboard; every section is
// collapsible and loads its own data (its own SQL query) when it scrolls into view.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Filters, { PendingFilters, keeps, multiValues } from '../components/Filters.jsx';
import ExportMenu from '../components/ExportMenu.jsx';
import { reportDoc } from '../lib/exportDoc.js';
import Kpis from '../components/Kpis.jsx';
import BranchBars from '../components/BranchBars.jsx';
import HourlyChart from '../components/HourlyChart.jsx';
import DrillTable, { sectionTotal } from '../components/DrillTable.jsx';
import LazySection, { SectionError } from '../components/LazySection.jsx';
import Tally from '../components/Tally.jsx';
import { Daily, Exceptions, FormulasTable, Needs, ScoreTable } from '../components/Panels.jsx';
import Collapsible from '../components/Collapsible.jsx';
import Pivot from '../components/Pivot.jsx';
import { useSummaryOnChange } from '../lib/useSummary.js';
import { usePivotOpen } from '../components/PivotSection.js';
import { TemplatesContext, usePageTemplates, shows, TemplateBar } from '../lib/templates.jsx';
import { ColumnsContext, usePageColumns } from '../lib/columns.jsx';
import OwnData from '../components/OwnData.jsx';
import NoData from '../components/NoData.jsx';
import { ReportContext, useReport } from '../lib/report.jsx';
import { useSection } from '../lib/useSection.js';
import { api } from '../lib/api.js';
import { dmy, int } from '../lib/format.jsx';
import { TABLES, finish, localSection } from '../../../shared/sdashboard.js';
import { tr, trLabel } from '../lib/i18n.js';
import { useDevMode } from '../lib/mode.js';
import SqlSource from '../components/SqlSource.jsx';

const REPORT = 'sdashboard';
const EMPTY = { sites: [], divisions: [], departments: [], suppliers: [] };
const ALL = { branch: 'All', div: 'All', dep: 'All', sup: 'All' };
const EXTRA = [['formulas', 'All formulas'], ['abc-cat', 'Category ABC'], ['abc-sup', 'Supplier scorecard'], ['abc-brand', 'Brand ABC'], ['sm-card', 'Salesman scorecard'], ['daily', 'Daily trend'], ['exceptions', 'Exceptions'], ['needs', 'Needs more data']];
const opts = (rows, key) => [...new Set(rows.map((r) => r[key]))].sort().map((v) => ({ value: v, label: v }));

/** Headline figures + the "From … to …" line: the first section on the page. */
function Headline({ f, siteLabel, onKpis }) {
  const s = useSection('kpis', true, { title: 'Headline figures' });
  const a = s.status === 'done' ? finish(s.data.m) : null;
  const rc = useReport();
  useEffect(() => { onKpis(s.status === 'done' ? s.data.m : null); }, [s.status, s.data, onKpis]);
  return (
    <>
      <p className="sub" id="summary">From : {dmy(f.from)}  to : {dmy(f.to)}  ·  {siteLabel}  ·  {a ? int(a.l) + ' invoice lines' : 'loading…'}</p>
      {s.status === 'error' ? <><Kpis a={null} /><SectionError error={s.error} retry={s.retry} /></> : <Kpis a={a} />}
      {a && !a.l && !rc.local && <NoData report={rc.report} params={rc.params} />}
    </>
  );
}

export default function SalesDashboard({ template }) {
  const view = template?.kind === 'VIEW' ? template : null;
  const [lookups, setLookups] = useState(null);
  const [lookErr, setLookErr] = useState('');
  const [f, setF] = useState({ from: '', to: '', ...ALL });
  const f0 = f;
  const [applied, setApplied] = useState(null); // filters the sections are loading for
  const [csv, setCsv] = useState(null);
  const [shut, setShut] = useState(() => new Set(view ? [] : ['pivot']));
  usePivotOpen(view, true);
  const [dev] = useDevMode(); // report mode hides Build your own view, templates, columns
  const [srcOpen, setSrcOpen] = useState(false);
  const [head, setHead] = useState(null); // headline sums, for the tally check

  const isOpen = (id) => !shut.has(id);
  const toggle = useCallback((id) => setShut((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; }), []);
  const openOnly = (id) => setShut((p) => { if (!p.has(id)) return p; const n = new Set(p); n.delete(id); return n; });

  // filter lists (RDL DataSet2..5)
  const loadLookups = useCallback(() => {
    setLookErr('');
    api.section(REPORT, 'lookups', {}).then((r) => { setLookups(r.data); setF((p) => ({ ...p, ...r.data.defaults, ...(template?.def.filters || {}) })); })
      .catch((e) => setLookErr(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps (the page is re-mounted per template)
  useEffect(loadLookups, [loadLookups]);

  // queries run only when "View report" is pressed (never on each filter change)
  const localRows = useMemo(() => {
    if (!csv) return null;
    const f = applied || f0;
    return csv.filter((r) => (!r.Date || ((!f.from || r.Date >= f.from) && (!f.to || r.Date <= f.to)))
      && keeps(f.branch, r.SiteName) && keeps(f.div, r.Division) && keeps(f.dep, r.Department) && keeps(f.sup, r.Supplier));
  }, [csv, applied, f0]);

  const ctx = useMemo(() => ({
    report: REPORT,
    params: applied || {},
    key: csv ? 'csv' : applied && applied.from <= applied.to ? JSON.stringify(applied) : '',
    local: localRows,
    localSection,
  }), [applied, csv, localRows]);

  useSummaryOnChange(ctx.key);

  const lists = csv
    ? { sites: opts(csv, 'SiteName'), divisions: opts(csv, 'Division'), departments: opts(csv, 'Department'), suppliers: opts(csv, 'Supplier') }
    : (lookups || EMPTY);
  const fb = (applied || f).branch;
  const fbs = multiValues(fb);
  const siteLabel = !fbs ? 'all sites' : fbs.length === 1 ? (lists.sites.find((s) => s.value === fbs[0]) || {}).label || fbs[0] : `${fbs.length} sites`;

  const loadCsv = (rows) => { const ds = rows.map((r) => r.Date).filter(Boolean).sort(); setCsv(rows); setF({ from: ds[0] || '', to: ds[ds.length - 1] || '', ...ALL }); };
  const resetCsv = () => { setCsv(null); setF({ ...(lookups?.defaults || { from: f.from, to: f.to }), ...ALL }); };

  const DATE_KEYS = useMemo(() => ['from', 'to'], []);
  const colCtx = usePageColumns(REPORT, template);
  const tctx = usePageTemplates(REPORT, csv ? null : applied, DATE_KEYS, colCtx.cols);
  const ALL_SECTIONS = ['chart-branch', 'chart-hourly', ...TABLES.map((t) => t[0]), ...EXTRA.map((e) => e[0])];
  const saveReport = () => tctx.openSave?.({ kind: 'REPORT', def: { sections: ALL_SECTIONS.filter((x) => isOpen(x) && shows(template, x)) } });
  const sec = (id, title, body, extra = {}) => !shows(template, id) ? null : (
    <LazySection key={id} id={id} title={typeof title === 'string' ? trLabel(title, title) : title} open={isOpen(id)} onToggle={toggle} {...extra}>{body}</LazySection>
  );

  return (
    <TemplatesContext.Provider value={tctx}>
    <ColumnsContext.Provider value={colCtx}>
    <ReportContext.Provider value={ctx}>
      <div className="band top">
        <h1>Sales dashboard</h1>
        {lookErr && <p className="note sec-err" role="alert"><b>Could not reach the database:</b> {lookErr} <button type="button" onClick={loadLookups}>Try again</button></p>}
        {csv ? <p className="note">Showing your loaded data: {int(csv.length)} rows.</p>
          : lookups ? <p className="note"><b>Live data, read-only.</b> Report logic (DataSet1) run on {lookups.database}.</p> : null}
        <Filters f={f} set={setF} lookups={lists} onSubmit={() => setApplied({ ...f })} />
        <PendingFilters f={f} applied={applied} />
        {ctx.key ? <Headline f={applied || f} siteLabel={siteLabel} onKpis={setHead} /> : <Kpis a={null} />}

        {!csv && <TemplateBar template={template} reportId={REPORT} onSaveReport={saveReport} />}
        {ctx.key && <div className="rep-tools"><ExportMenu label="Export report" getDoc={() => reportDoc(document.querySelector('.band.top'), template?.name || 'Sales dashboard')} /><span className="note">every open section, as on screen</span></div>}
        {((!template && dev) || view) && <Collapsible id="pivot" title={view ? view.name : tr('build_view', 'Build your own view (rows × columns)')} open={isOpen('pivot')} onToggle={toggle}>{isOpen('pivot') && <Pivot key={view?.id || 'new'} template={view} />}</Collapsible>}
        {!view && <>
        <div className="grid2">
          {sec('chart-branch', 'Branch wise sales and gross profit', (d) => <>
            <div className="legend"><span><i style={{ background: 'var(--s1)' }} />Net sales</span><span><i style={{ background: 'var(--s2)' }} />Gross profit</span><span>in lakhs</span></div>
            <BranchBars rows={d.rows} />
          </>, { as: 'div', section: 'branches' })}
          {sec('chart-hourly', 'Hourly traffic analysis, 24 hour format', (d) => <>
            <div className="legend"><span>Net sales by invoice hour, in lakhs</span></div>
            <HourlyChart rows={d.rows} />
          </>, { as: 'div', section: 'hourly' })}
        </div>

        {!template && <nav className="nav">
          {dev && <a href="#pivot" onClick={() => openOnly('pivot')}>Build your own view</a>}
          <a href="#sql-source" aria-haspopup="dialog" onClick={(e) => { e.preventDefault(); setSrcOpen(true); }}>{tr('sql_files', 'SQL files')}</a>
          {TABLES.map((s) => <a key={s[0]} href={'#' + s[0]} onClick={() => openOnly(s[0])}>{s[1].replace(/ sales performance| performance/, '')}</a>)}
          {EXTRA.map((s) => <a key={s[0]} href={'#' + s[0]} onClick={() => openOnly(s[0])}>{s[1]}</a>)}
        </nav>}


        {(
          <>
            <div>
              {TABLES.map(([id, title, field, all]) => sec(id, title, (d) => <>
                {field !== 'SiteName' && <p className="note">Press a row to show its sites.</p>}
                <Tally m={sectionTotal(d.rows)} head={head} />
                <DrillTable rows={d.rows} field={field} allLabel={all} />
              </>))}
            </div>
            <div>
              {sec('formulas', 'All formulas', (d) => <><Tally m={d.a} head={head} /><FormulasTable data={d} /></>, { skeletonRows: 12 })}
              {sec('abc-cat', 'Category ABC and Pareto', (d) => <>
                <p className="note">A = categories making the first 80% of sales, B = next 15%, C = last 5%.</p>
                <Tally m={sectionTotal(d.rows)} head={head} /><ScoreTable rows={d.rows} label="Category" />
              </>)}
              {sec('abc-sup', 'Supplier scorecard', (d) => <><Tally m={sectionTotal(d.rows)} head={head} /><ScoreTable rows={d.rows} label="Supplier" /></>)}
              {sec('abc-brand', 'Brand ABC', (d) => <><Tally m={sectionTotal(d.rows)} head={head} /><ScoreTable rows={d.rows} label="Brand" /></>)}
              {sec('sm-card', 'Salesman scorecard', (d) => <>
                <p className="note">Ranked by sales ex-GST. Disc(%) shows who gives the most discount.</p>
                <ScoreTable rows={d.rows} label="Salesman" />
              </>)}
              {sec('daily', 'Daily trend and weekday index', (d) => <><Tally m={sectionTotal(d.rows)} head={head} /><Daily rows={d.rows} /></>)}
              {sec('exceptions', 'Exceptions', (d) => <Exceptions data={d} />)}
              {shows(template, 'needs') && <Collapsible id="needs" title="Formulas that need more columns" open={isOpen('needs')} onToggle={toggle}><Needs /></Collapsible>}
            </div>
          </>
        )}

        </>}
        {!template && <OwnData onLoad={loadCsv} onReset={resetCsv} />}
        {srcOpen && <SqlSource id={REPORT} title="Sales dashboard" onClose={() => setSrcOpen(false)} />}
      </div>
    </ReportContext.Provider>
    </ColumnsContext.Provider>
    </TemplatesContext.Provider>
  );
}

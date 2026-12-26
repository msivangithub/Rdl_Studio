// Page for any report converted by RDL Studio. Same engine as the sales dashboard: every section runs its
// own SQL when it scrolls into view, and every section is checked against the headline totals.
//   filters  = the RDL's parameters (lists filled from the RDL's own list datasets)
//   headline = totals of the measures + the report's ratios
//   sections = one per dimension, each row opens to its split by the drill field
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { ReportContext, useReport } from '../lib/report.jsx';
import { useSection } from '../lib/useSection.js';
import LazySection, { SectionError } from '../components/LazySection.jsx';
import Collapsible from '../components/Collapsible.jsx';
import Pivot from '../components/Pivot.jsx';
import NoData from '../components/NoData.jsx';
import RdlLayout, { designNow } from '../components/RdlLayout.jsx';
import { ratioFn } from '../../../shared/ratio.js';
import { PendingFilters, ParamFilters, missingParams } from '../components/Filters.jsx';
import ExportMenu from '../components/ExportMenu.jsx';
import { reportDoc, sectionDoc } from '../lib/exportDoc.js';
import { useSummaryOnChange } from '../lib/useSummary.js';
import { usePivotOpen } from '../components/PivotSection.js';
import { TemplatesContext, usePageTemplates, shows, TemplateBar } from '../lib/templates.jsx';
import { ColumnsContext, usePageColumns, useColumns } from '../lib/columns.jsx';
import { int, nf, num, pct, fmtNet } from '../lib/format.jsx';
import { tr, trLabel, formatDateTime } from '../lib/i18n.js';
import { useI18n } from '../lib/i18n.react.jsx';
import { useDevMode } from '../lib/mode.js';
import SqlSource from '../components/SqlSource.jsx';

const label = (s) => String(s).replace(/_pct$/, ' %').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
const isCount = (k) => /bills|count|^no(of)?[A-Z_]|lines/i.test(k);
const fmt = (v, isPct, k = '') => (isPct === 'info' ? (v ?? '—') : v == null || !isFinite(v) ? '—' : isPct ? pct(v) : isCount(k) && Number.isInteger(v) ? int(v) : num(v));
// Report Designer display settings: all sections ('*'), then the section's own (label, format, width, visible)
const disp = (meta, sec, k) => ({ ...(meta.display?.['*']?.[k] || {}), ...(meta.display?.[sec]?.[k] || {}) });
// shown label: the designer's label, else the field name spaced out; in the picked language (reports.<field>, then the glossary)
const lbl = (meta, sec, k) => trLabel(k, disp(meta, sec, k).label || label(k));
const colsOf = (meta, sec) => [...meta.measures.map((k) => [k, false]), ...meta.ratios.map((r) => [r.name, r.pct]), ...(meta.info || []).map((k) => [k, 'info']), ['Lines', false]]
  .filter(([k]) => disp(meta, sec, k).visible !== false);
/** a value as the designer formatted it (else the report's own style) */
const show = (meta, sec, k, v, isPct) => { const f = disp(meta, sec, k).format; return f && isPct !== 'info' ? fmtNet(f, v) : k === 'Lines' ? int(v || 0) : fmt(v, isPct, k); };

/** add the summed measures of rows (ratios are worked out again from these sums where they are shown) */
const sumOf = (rows, keys) => { const t = Object.fromEntries(keys.map((k) => [k, 0])); for (const r of rows) for (const k of keys) t[k] += r.m[k] || 0; return t; };

function Tally({ rows, head, keys, meta }) {
  if (!head || !rows) return null;
  const s = sumOf(rows, keys);
  const bad = keys.filter((k) => Math.abs((s[k] || 0) - (head[k] || 0)) > 0.01);
  if (!bad.length) return null;
  return <p className="note sec-err" role="alert"><b>Does not tally with the headline figures:</b> {bad.map((k) => `${lbl(meta, '*', k)} ${nf.format(s[k])} vs ${nf.format(head[k] || 0)}`).join(' · ')}. Reload the page; if it stays, run “Check tally”.</p>;
}

function Headline({ meta, onHead }) {
  const s = useSection('kpis', true, { title: tr('headline', 'Headline figures') });
  const m = s.status === 'done' ? s.data.m : null;
  const rc = useReport();
  useEffect(() => { onHead(m); }, [m, onHead]);
  if (s.status === 'error') return <SectionError error={s.error} retry={s.retry} />;
  const items = colsOf(meta, 'kpis');
  return (
    <div className="kpis gen" id="summary" aria-busy={!m || undefined}>
      {items.map(([k, isPct]) => <div className="kpi" key={k}><span>{lbl(meta, 'kpis', k)}</span><b className={m ? '' : 'wait'}>{m ? show(meta, 'kpis', k, m[k], isPct) : '…'}</b></div>)}
      {s.status === 'done' && s.data.mode === 'micro' && <p className="note" style={{ gridColumn: '1/-1' }}>Read from the micro tables (rcq).</p>}
      {m && !Number(m.Lines) && <div style={{ gridColumn: '1/-1' }}><NoData report={rc.report} params={rc.params} /></div>}
    </div>
  );
}

function DimTable({ data, field, meta }) {
  const sec = 'd-' + field;
  const { version } = useI18n(); // labels follow the picked language
  const allCols = useMemo(() => colsOf(meta, sec).map(([k, isPct]) => ({ key: k, label: lbl(meta, sec, k), isPct, width: disp(meta, sec, k).width })), [meta, sec, version]);
  const { shown, picker } = useColumns(allCols);
  const cols = useMemo(() => shown.map((c) => [c.key, c.isPct, c.label, c.width]), [shown]);
  const [st, setSt] = useState({ c: meta.measures[0] || 'Lines', d: -1 });
  const [open, setOpen] = useState(() => new Set());
  const drill = meta.sub && meta.sub !== field && data.subRows.length > 0;
  const subs = useMemo(() => { const m = new Map(); for (const r of data.subRows) { if (!m.has(r.k)) m.set(r.k, []); m.get(r.k).push(r); } for (const l of m.values()) l.sort((a, b) => (a.site < b.site ? -1 : a.site > b.site ? 1 : 0)); return m; }, [data.subRows]);
  const rows = useMemo(() => {
    const c = st.c;
    return [...data.rows].sort((a, b) => (c === '_k' ? (a.k < b.k ? -1 : a.k > b.k ? 1 : 0) : (typeof a.m[c] === 'string' || typeof b.m[c] === 'string' ? String(a.m[c] ?? '').localeCompare(String(b.m[c] ?? '')) : (a.m[c] ?? -Infinity) - (b.m[c] ?? -Infinity))) * st.d);
  }, [data.rows, st]);
  // the All row: sums of the measures, and each ratio worked out again from those sums (not summed)
  const tot = useMemo(() => {
    const t = sumOf(data.rows, [...meta.measures, 'Lines']);
    for (const r of meta.ratios || []) if (r.sql) { try { t[r.name] = ratioFn(r.sql)(t); } catch { /* ratio the app cannot read: left blank */ } }
    return t;
  }, [data.rows, meta]);
  const sortBy = (c) => setSt((p) => ({ c, d: p.c === c ? -p.d : -1 }));
  const aria = (c) => (st.c === c ? (st.d < 0 ? 'descending' : 'ascending') : undefined);
  const cells = (m) => cols.map(([k, isPct]) => <td key={k}>{show(meta, sec, k, m[k], isPct)}</td>);
  return (
    <>{picker}<div className="scroll">
      <table>
        <thead><tr><th aria-sort={aria('_k')} onClick={() => sortBy('_k')} style={{ textAlign: 'left', minWidth: disp(meta, sec, field).width }}>{lbl(meta, sec, field)}</th>{cols.map(([k, , l, w]) => <th key={k} aria-sort={aria(k)} onClick={() => sortBy(k)} style={w ? { minWidth: w } : undefined}>{l}</th>)}</tr></thead>
        <tbody>
          <tr className="all"><td style={{ textAlign: 'left' }}>{tr('all', 'All')} ({int(rows.length)})</td>{cols.map(([k, isPct]) => <td key={k}>{k in tot && tot[k] != null ? show(meta, sec, k, tot[k], isPct) : ''}</td>)}</tr>
          {rows.map((r) => {
            const isOpen = open.has(r.k);
            return (
              <React.Fragment key={r.k}>
                <tr className={drill ? 'g' + (isOpen ? ' open' : '') : ''}>
                  <td style={{ textAlign: 'left' }}>{drill ? <button type="button" aria-expanded={isOpen} onClick={() => setOpen((p) => { const n = new Set(p); n.has(r.k) ? n.delete(r.k) : n.add(r.k); return n; })}>{r.k}</button> : r.k}</td>
                  {cells(r.m)}
                </tr>
                {drill && isOpen && (subs.get(r.k) || []).map((s) => <tr className="s" key={r.k + '\u0001' + s.site}><td style={{ textAlign: 'left' }}>{s.site || '—'}</td>{cells(s.m)}</tr>)}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div></>
  );
}


function Reconcile({ id, params }) {
  const [st, setSt] = useState(null);
  const run = () => { setSt({ busy: true }); api.reconcile(id, params).then((r) => setSt({ r }), (e) => setSt({ err: e.message })); };
  return (
    <>
      <p className="note">Re-runs every section for the current filters and checks that each one adds up to the headline totals.</p>
      <button type="button" onClick={run} disabled={st?.busy || !params}>{st?.busy ? 'Checking…' : tr('check_tally', 'Check tally')}</button>
      {st?.err && <p className="note sec-err">{st.err}</p>}
      {st?.r && (
        <>
          <p className={st.r.ok ? 'ok' : 'note sec-err'}>{st.r.ok ? `All ${st.r.checks.length} checks pass.` : `${st.r.failed} of ${st.r.checks.length} checks fail.`}</p>
          <div className="scroll"><table><thead><tr><th style={{ textAlign: 'left' }}>Check</th><th>Measure</th><th>Headline</th><th>Sum</th><th>Diff</th><th>Result</th></tr></thead>
            <tbody>{st.r.checks.filter((c) => !st.r.ok ? c.status !== 'pass' : true).slice(0, 200).map((c, i) => <tr key={i}><td style={{ textAlign: 'left' }}>{c.check}</td><td>{lbl({}, '*', c.measure)}</td><td>{nf.format(c.expected)}</td><td>{nf.format(c.actual)}</td><td>{nf.format(c.diff)}</td><td>{c.status}</td></tr>)}</tbody></table></div>
        </>
      )}
    </>
  );
}

function Sections({ meta, head, isOpen, toggle, template }) {
  const keys = [...meta.measures, 'Lines'];
  return meta.dims.filter((d) => shows(template, 'd-' + d) && !(meta.hideSections || []).includes('d-' + d)).map((field) => (
    <LazySection key={field} id={'d-' + field} title={lbl(meta, 'd-' + field, field)} open={isOpen('d-' + field)} onToggle={toggle}>
      {(d) => <>
        {meta.sub && meta.sub !== field && d.subRows.length > 0 && <p className="note">Press a row to show its {lbl(meta, 'd-' + field, meta.sub)} split.</p>}
        <Tally rows={d.rows} head={head} keys={keys} meta={meta} />
        <DimTable data={d} field={field} meta={meta} />
      </>}
    </LazySection>
  ));
}

export default function GenericReport({ id, template }) {
  const view = template?.kind === 'VIEW' ? template : null;
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [lookups, setLookups] = useState(null);
  const [lookErr, setLookErr] = useState('');
  const [f, setF] = useState({});
  const [applied, setApplied] = useState(null);
  const [shut, setShut] = useState(() => new Set(['files', 'reconcile', ...(view ? [] : ['pivot'])]));
  const [dev] = useDevMode(); // report mode hides Build your own view, Designer, templates, columns
  const [srcOpen, setSrcOpen] = useState(false);
  const [head, setHead] = useState(null);

  useEffect(() => {
    setInfo(null); setErr(''); setLookups(null); setApplied(null); setHead(null); setCasc({});
    const ac = new AbortController();
    api.report(id, ac.signal).then(setInfo, (e) => { if (e.name !== 'AbortError') setErr(e.message); });
    return () => ac.abort();
  }, [id]);
  const meta = info?.meta;

  const loadLookups = useCallback(() => {
    setLookErr('');
    api.section(id, 'lookups', {}).then((r) => { setLookups(r.data); setF((p) => ({ ...r.data.defaults, ...p, ...(template?.def.filters || {}) })); }, (e) => setLookErr(e.message));
  }, [id, template?.id, template?.rowVer]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (meta) { setF({}); loadLookups(); } }, [meta, loadLookups]);

  // cascading lists (SSRS dependent parameters): e.g. Select Bills lists the bills of the ticked suppliers.
  // When a parent changes the child list is fetched again; values no longer listed fall back to the RDL default.
  const [casc, setCasc] = useState({});
  const cascParams = useMemo(() => (meta ? meta.params.filter((p) => p.cascade?.length) : []), [meta]);
  const depKey = JSON.stringify(cascParams.map((p) => p.cascade.map((d) => f[d] ?? null)));
  useEffect(() => {
    if (!lookups || !cascParams.length) return undefined;
    const ac = new AbortController();
    for (const p of cascParams) {
      if (p.cascade.some((d) => f[d] == null)) continue; // parents not filled in yet
      if (p.cascade.some((d) => f[d] === '')) { setCasc((c) => ({ ...c, [p.name]: { list: [], loading: false } })); continue; }
      const q = Object.fromEntries(p.cascade.map((d) => [d, f[d]]));
      setCasc((c) => ({ ...c, [p.name]: { ...(c[p.name] || {}), loading: true } }));
      api.section(id, 'lookup-' + p.name, q, ac.signal).then((r) => {
        const { list, default: dflt } = r.data;
        setCasc((c) => ({ ...c, [p.name]: { list, loading: false } }));
        setF((x) => {
          const cur = x[p.name];
          if (cur == null || cur === 'All' || cur === '') return { ...x, [p.name]: dflt };
          const keep = String(cur).split(',').filter((v) => list.some((o) => o.value === v));
          return { ...x, [p.name]: keep.length ? (keep.length === list.length ? 'All' : keep.join(',')) : dflt };
        });
      }, (e) => { if (e.name !== 'AbortError') setCasc((c) => ({ ...c, [p.name]: { list: [], loading: false, error: e.message } })); });
    }
    return () => ac.abort();
  }, [id, lookups, depKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const lists = useMemo(() => ({ ...(lookups?.lists || {}), ...Object.fromEntries(Object.entries(casc).map(([k, v]) => [k, v.list || []])) }), [lookups, casc]);
  const cascLoading = useMemo(() => Object.fromEntries(Object.entries(casc).map(([k, v]) => [k, !!v.loading])), [casc]);
  const cascErr = Object.entries(casc).filter(([, v]) => v.error);

  const ready = meta && !missingParams(meta.params, f).length && !Object.values(cascLoading).some(Boolean);
  // queries run only when "View report" is pressed (never on each filter change)

  const isOpen = (s) => !shut.has(s);
  const toggle = useCallback((s) => setShut((p) => { const n = new Set(p); n.has(s) ? n.delete(s) : n.add(s); return n; }), []);
  const openOnly = (s) => setShut((p) => { if (!p.has(s)) return p; const n = new Set(p); n.delete(s); return n; });

  const params = useMemo(() => (applied ? Object.fromEntries(Object.entries(applied).filter(([, v]) => v != null && v !== '')) : null), [applied]);
  const badRange = meta && params && meta.fromP && meta.toP && params[meta.fromP] > params[meta.toP];
  const ctx = useMemo(() => ({ report: id, params: params || {}, key: params && !badRange ? JSON.stringify(params) : '', local: null, localSection: null }), [id, params, badRange]);
  const onHead = useCallback((m) => setHead(m), []);
  usePivotOpen(view, !!meta);
  const dateKeys = useMemo(() => (meta ? meta.params.filter((p) => p.type === 'date').map((p) => p.name) : []), [meta]);
  const colCtx = usePageColumns(id, template);
  const tctx = usePageTemplates(id, params, dateKeys, colCtx.cols);
  const saveReport = () => tctx.openSave?.({ kind: 'REPORT', def: { sections: [...(meta.layout ? ['layout'] : []), ...meta.dims.map((d) => 'd-' + d)].filter((s) => isOpen(s) && shows(template, s)) } });
  useSummaryOnChange(ctx.key);

  if (err) return <div className="band top"><p className="note sec-err">{err}</p></div>;
  if (!meta) return <div className="band top"><p className="note">{tr('loading_report', 'Loading report…')}</p></div>;

  return (
    <TemplatesContext.Provider value={tctx}>
    <ColumnsContext.Provider value={colCtx}>
    <ReportContext.Provider value={ctx}>
      <div className="band top">
        <h1>{info.title}</h1>
        <p className="note">Converted from {info.source} on {formatDateTime(meta.savedAt)}{meta.designer ? ` · changed in Report Designer${meta.designer.by ? ' by ' + meta.designer.by : ''}` : ''}. <b>{tr('live_data', 'Live data, read-only.')}</b>{api.canSeeSql && <> <a href={'#/studio/designer/' + id}>✎ Open in Report Designer</a></>}</p>
        {dev && meta.findings?.some((x) => x.sev === 'high') && <p className="note">RDL Studio found {meta.findings.filter((x) => x.sev === 'high').length} high security findings in the RDL (see RDL Studio → Security).</p>}
        {lookErr && <p className="note sec-err" role="alert"><b>Could not load the filter lists:</b> {lookErr} <button type="button" onClick={loadLookups}>{tr('try_again', 'Try again')}</button></p>}
        {cascErr.map(([k, v]) => <p key={k} className="note sec-err" role="alert"><b>Could not load the list {trLabel(k, meta.params.find((p) => p.name === k)?.prompt || k)}:</b> {v.error}</p>)}
        <ParamFilters params={meta.params} f={f} set={setF} lists={lists} loading={cascLoading} onSubmit={() => ready && setApplied({ ...f })} />
        <PendingFilters f={f} applied={applied} />
        {badRange && <p className="note sec-err">{meta.fromP} must not be after {meta.toP}.</p>}
        {ctx.key ? <Headline meta={meta} onHead={onHead} /> : null}

        <TemplateBar template={template} reportId={id} onSaveReport={meta.dims.length || meta.layout ? saveReport : null} />
        {ctx.key && meta.layout && !view && shows(template, 'layout') && <div className="rep-tools"><ExportMenu label={tr('export_design', 'Export as designed (SSRS layout)')} fileName={info.title} getDoc={() => {
          const el = document.getElementById('layout'), design = designNow(info.title);
          if (!el || el.classList.contains('shut') || !design) throw new Error('Open "Report (as designed)" and wait until it is drawn, then export.');
          return { ...sectionDoc(el, info.title), design };
        }} /><span className="note">Excel comes out like the SSRS file: same columns, folded rows and totals</span></div>}
        {ctx.key && <div className="rep-tools"><ExportMenu label={tr('export_report', 'Export report')} getDoc={() => reportDoc(document.querySelector('.band.top'), template?.name || info.title)} /><span className="note">every open section, as on screen</span></div>}
        {!template && <nav className="nav">
          {meta.layout && <a href="#layout" onClick={(e) => { e.preventDefault(); openOnly('layout'); document.getElementById('layout')?.scrollIntoView(); }}>{tr('report_as_designed', 'Report (as designed)')}</a>}
          {dev && <a href="#pivot" onClick={(e) => { e.preventDefault(); openOnly('pivot'); document.getElementById('pivot')?.scrollIntoView(); }}>{tr('build_view', 'Build your own view')}</a>}
          <a href="#sql-source" aria-haspopup="dialog" onClick={(e) => { e.preventDefault(); setSrcOpen(true); }}>{tr('sql_files', 'SQL files')}</a>
          {meta.dims.filter((d) => !(meta.hideSections || []).includes('d-' + d)).map((d) => <a key={d} href={'#d-' + d} onClick={(e) => { e.preventDefault(); openOnly('d-' + d); document.getElementById('d-' + d)?.scrollIntoView(); }}>{lbl(meta, 'd-' + d, d)}</a>)}
          <a href="#reconcile" onClick={(e) => { e.preventDefault(); openOnly('reconcile'); document.getElementById('reconcile')?.scrollIntoView(); }}>{tr('check_tally', 'Check tally')}</a>
        </nav>}

        {ctx.key && meta.layout && !view && shows(template, 'layout') && (
          <LazySection id="layout" title={tr('report_as_designed', 'Report (as designed in the RDL)')} open={isOpen('layout')} onToggle={toggle} skeletonRows={8}>
            {(d) => <RdlLayout data={d} />}
          </LazySection>
        )}
        {((!template && dev) || view) && <Collapsible id="pivot" title={view ? view.name : tr('build_view', 'Build your own view (rows × columns)')} open={isOpen('pivot')} onToggle={toggle}>{isOpen('pivot') && <Pivot key={view?.id || 'new'} template={view} />}</Collapsible>}
        {ctx.key && !view && <Sections meta={meta} head={head} isOpen={isOpen} toggle={toggle} template={template} />}
        {!template && <>
        {!meta.dims.length && <p className="note">This report has no dimensions chosen. Open it in RDL Studio → Model, tick the dimensions and save again.</p>}

        <Collapsible id="reconcile" title={tr('check_tally', 'Check tally')} open={isOpen('reconcile')} onToggle={toggle}><Reconcile id={id} params={ctx.key ? params : null} /></Collapsible>
        </>}
      </div>
      {srcOpen && <SqlSource id={id} title={info.title} onClose={() => setSrcOpen(false)} />}
    </ReportContext.Provider>
    </ColumnsContext.Provider>
    </TemplatesContext.Provider>
  );
}

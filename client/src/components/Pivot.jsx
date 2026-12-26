// "Build your own view": any field of the report's query on Rows and Columns, its measures and ratios as Values.
// Row layout "flat" (v2.7.1): every row field is its own column, one line per combination (like SELECT … GROUP BY),
// as the RDL reports show them (Party, Entry date, Refno side by side). "Nested": row fields as a tree with subtotals.
// No columns: a flat table; column fields: a matrix / cube matrix (header levels, totals) in either row layout.
// The server groups the live query by the chosen fields (fields checked against the report's own columns);
// subtotals, totals and ratios are added up here from those groups. Save a view to find it in the sidebar.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ExportMenu from './ExportMenu.jsx';
import { blocksOf, filtersLine } from '../lib/exportDoc.js';
import { api } from '../lib/api.js';
import { useReport } from '../lib/report.jsx';
import { ratioFn } from '../../../shared/ratio.js';
import { int, nf } from '../lib/format.jsx';
import { useTemplates } from '../lib/templates.jsx';
import { tr, trLabel } from '../lib/i18n.js';
import { useI18n } from '../lib/i18n.react.jsx';
import { useDevMode } from '../lib/mode.js';

const SEP = '\u0001';
const MAXCOLS = 60;
const PAGE = 500; // flat lines drawn at once ("Show more" adds the next)
const cmpText = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });
const human = (s) => String(s).replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

function FieldList({ title, list, setList, options, labelOf, hint }) {
  const free = options.filter((o) => !list.includes(o));
  const move = (i, d) => { const n = [...list]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setList(n); };
  return (
    <div className="pv-box">
      <h3>{title}</h3>
      {list.length === 0 && <p className="note">{hint}</p>}
      <ol className="pv-chips">
        {list.map((f, i) => (
          <li key={f}><span>{labelOf(f)}</span>
            <button type="button" aria-label={`Move ${labelOf(f)} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" aria-label={`Move ${labelOf(f)} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" aria-label={`Remove ${labelOf(f)}`} onClick={() => setList(list.filter((x) => x !== f))}>✕</button>
          </li>
        ))}
      </ol>
      {free.length > 0 && (
        <select aria-label={`Add to ${title}`} value="" onChange={(e) => e.target.value && setList([...list, e.target.value])}>
          <option value="">+ add a field</option>
          {free.map((o) => <option key={o} value={o}>{labelOf(o)}</option>)}
        </select>
      )}
    </div>
  );
}

export default function Pivot({ template }) {
  const view = template?.kind === 'VIEW' ? template.def : null;
  const { openSave } = useTemplates();
  const { report, params, key: k0, local } = useReport();
  const key = local ? '' : k0; // your own CSV data: views run on the database only
  const [fields, setFields] = useState(null);
  const [ferr, setFerr] = useState('');
  const [rows, setRows] = useState(view?.rows || []);
  const [cols, setCols] = useState(view?.cols || []);
  const [vals, setVals] = useState(view?.vals || []);
  const [subtotals, setSubtotals] = useState(view?.subtotals ?? true);
  const [layout, setLayout] = useState(view?.layout || 'flat'); // 'flat' | 'nested'
  const [dev] = useDevMode(); // report mode: a saved view is shown, not changed
  const [run, setRun] = useState(view ? 1 : 0); // bumps on "Run"
  const [st, setSt] = useState({ status: 'idle' });
  const [shut, setShut] = useState(() => new Set());
  const [head, setHead] = useState(null);
  const [edit, setEdit] = useState(!view); // a saved view opens with its table first; fields behind “Change fields”
  const ranFor = useRef(null);

  useEffect(() => {
    api.exploreFields(report).then((f) => {
      setFields(f);
      if (!view) { setRows((r) => (r.length ? r : [f.dims[0]?.name].filter(Boolean))); setVals((v) => (v.length ? v : f.measures.slice(0, 2).map((m) => m.name))); }
    }, (e) => setFerr(e.message));
  }, [report, view]);

  const { version } = useI18n(); // labels follow the picked language
  const meta = useMemo(() => {
    if (!fields) return null;
    const lab = {}, kind = {};
    for (const d of fields.dims) lab[d.name] = trLabel(d.name, d.label || human(d.name));
    for (const m of fields.measures) { lab[m.name] = trLabel(m.name, m.label || human(m.name)); kind[m.name] = m.count ? 'count' : 'sum'; }
    const ratios = {};
    for (const r of fields.ratios) { lab[r.name] = trLabel(r.name, r.label || human(r.name)); kind[r.name] = r.pct ? 'pct' : 'ratio'; ratios[r.name] = ratioFn(r.sql); }
    return { lab, kind, ratios, measures: fields.measures.map((m) => m.name) };
  }, [fields, version]);

  // run: on "Run", and again when the report filters change after a first run
  useEffect(() => {
    if (!run || !key || !fields) return undefined;
    const ac = new AbortController();
    const spec = JSON.stringify([rows, cols]);
    ranFor.current = { rows, cols, vals, subtotals, layout };
    setSt({ status: 'loading', spec });
    api.explore(report, params, rows, cols, ac.signal, (s) => setSt({ status: 'loading', waited: s }))
      .then((r) => { setSt({ status: 'done', data: r.data, ms: r.ms }); setShut(new Set()); })
      .catch((e) => { if (e.name !== 'AbortError') setSt({ status: 'error', error: e.message }); });
    api.section(report, 'kpis', params, ac.signal).then((r) => setHead(r.data.m || null), () => setHead(null));
    return () => ac.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, key, report]);

  const cfg = ranFor.current || { rows, cols, vals, subtotals, layout };
  const shownLayout = cfg.rows.length > 1 ? layout : 'flat'; // one row field looks the same either way; switches at once
  const model = useMemo(() => (st.status === 'done' && meta ? build(st.data.rows, cfg, meta) : null), [st, meta, cfg]);

  if (local) return <p className="note">Views run on the live database. Press “Back to live data” below to use them.</p>;
  if (ferr) return <p className="note sec-err">{ferr}</p>;
  if (!fields || !meta) return <p className="note">Loading the field list…</p>;
  const valueOptions = [...meta.measures, ...Object.keys(meta.ratios)];
  const dirty = JSON.stringify([rows, cols, vals, subtotals]) !== JSON.stringify([cfg.rows, cfg.cols, cfg.vals, cfg.subtotals]) || !run;

  const save = () => openSave?.({ kind: 'VIEW', def: { rows, cols, vals, subtotals, layout } });

  return (
    <div className="pivot">
      {!edit && <p className="pv-sum"><span><b>Rows:</b> {rows.map((f) => meta.lab[f]).join(' › ') || 'none'}</span> <span><b>Columns:</b> {cols.map((f) => meta.lab[f]).join(' › ') || 'none'}</span> <span><b>Values:</b> {vals.map((f) => meta.lab[f]).join(', ')}</span> {dev && <button type="button" onClick={() => setEdit(true)}>Change fields</button>}</p>}
      {edit && dev && <div className="pv-pick">
        <FieldList title="Rows" list={rows} setList={setRows} options={fields.dims.map((d) => d.name)} labelOf={(f) => meta.lab[f]} hint="No rows: one line of totals." />
        <FieldList title="Columns" list={cols} setList={setCols} options={fields.dims.map((d) => d.name).filter((d) => !rows.includes(d))} labelOf={(f) => meta.lab[f]} hint="No columns: a flat table. Add one for a matrix." />
        <FieldList title="Values" list={vals} setList={setVals} options={valueOptions} labelOf={(f) => meta.lab[f]} hint="Pick at least one value." />
      </div>}
      <div className="pv-actions">
        {rows.length > 1 && <span className="pv-layout" role="radiogroup" aria-label="Row layout">
          <label title="Every row field in its own column, one line per combination (like the RDL report)"><input type="radio" name="pv-layout" checked={layout === 'flat'} onChange={() => setLayout('flat')} /> Flat (fields side by side)</label>
          <label title="Row fields as a tree with subtotals"><input type="radio" name="pv-layout" checked={layout === 'nested'} onChange={() => setLayout('nested')} /> Nested (groups)</label>
        </span>}
        {(layout === 'nested' && rows.length > 1) && <label><input type="checkbox" checked={subtotals} onChange={(e) => setSubtotals(e.target.checked)} /> Subtotals</label>}
        <button type="button" className="pri" disabled={!vals.length || !key || rows.some((r) => cols.includes(r))} onClick={() => setRun((n) => n + 1)}>{run ? 'Run again' : 'Run view'}</button>
        {dirty && run > 0 && <span className="note">Changed: press “Run again”.</span>}
        {openSave && <button type="button" disabled={!vals.length || rows.some((r) => cols.includes(r))} onClick={save}>{tr('save_template', 'Save as template')}</button>}
        {model && <ExportMenu getDoc={() => { const el = document.querySelector('.pivot'); return { title: `${document.querySelector('.band.top h1')?.innerText || report}: ${template?.name || 'view'}`, subtitle: filtersLine(), blocks: blocksOf(el) }; }} />}
      </div>
      {st.status === 'loading' && <p className="note" role="status">Running the view{st.waited ? `… ${st.waited} s` : '…'}</p>}
      {st.status === 'error' && <p className="note sec-err" role="alert">{st.error} <button type="button" onClick={() => setRun((n) => n + 1)}>Try again</button></p>}
      {model && <>
        <PivotTally model={model} head={head} meta={meta} />
        {model.colsCut && <p className="note">Showing the first {MAXCOLS} of {model.colsAll} column groups. Use a broader column field for the rest.</p>}
        {shownLayout === 'flat'
          ? <FlatTable key={JSON.stringify([cfg.rows, cfg.cols, cfg.vals])} model={model} cfg={cfg} meta={meta} />
          : <PivotTable model={model} cfg={cfg} meta={meta} shut={shut} setShut={setShut} />}
        <p className="note">{int(model.leaves)} groups · {st.ms != null ? `${(st.ms / 1000).toFixed(1)} s` : ''} · live data for the filters above.</p>
      </>}
    </div>
  );
}

/** rows: [{ k: [row values..., col values...], m: {measure: sum} }] -> row tree with per-column sums */
function build(data, cfg, meta) {
  const R = cfg.rows.length;
  const add = (to, m) => { for (const k of meta.measures) to[k] = (to[k] || 0) + (Number(m[k]) || 0); };
  const colSet = new Map();
  const mk = (path, level) => ({ path, level, sums: {}, total: {}, children: null, kids: [] });
  const root = mk([], 0);
  for (const r of data) {
    const ck = r.k.slice(R).join(SEP);
    colSet.set(ck, true);
    let n = root;
    const touch = (node) => { add(node.total, r.m); add((node.sums[ck] ||= {}), r.m); };
    touch(root);
    for (let i = 0; i < R; i++) {
      n.children ||= new Map();
      const key = r.k[i];
      if (!n.children.has(key)) n.children.set(key, mk([...n.path, key], i + 1));
      n = n.children.get(key);
      touch(n);
    }
  }
  const firstVal = cfg.vals[0];
  const value = (sums, v) => (sums ? (meta.ratios[v] ? meta.ratios[v](sums) : sums[v] ?? 0) : null);
  const finish = (n) => {
    n.cell = (ck, v) => value(ck == null ? n.total : n.sums[ck], v);
    if (n.children) { n.kids = [...n.children.values()]; n.kids.forEach(finish); n.kids.sort((a, b) => (Number(b.cell(null, firstVal)) || 0) - (Number(a.cell(null, firstVal)) || 0)); }
  };
  finish(root);
  const leaves = [];
  const leafWalk = (n) => { if (n.level === R) leaves.push(n); else n.kids.forEach(leafWalk); };
  leafWalk(root);
  let colKeys = [...colSet.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const colsAll = colKeys.length, colsCut = colKeys.length > MAXCOLS;
  if (colsCut) colKeys = colKeys.slice(0, MAXCOLS);
  return { root, flat: leaves, colKeys: cfg.cols.length ? colKeys : [''], colsAll, colsCut, leaves: data.length };
}

function fmt(v, kind) {
  if (v == null || (typeof v === 'number' && !isFinite(v))) return '—';
  if (kind === 'pct') return v < 0 ? <span className="neg">{nf.format(v * 100)}%</span> : nf.format(v * 100) + '%';
  if (kind === 'count') return int(v);
  return v < 0 ? <span className="neg">({nf.format(-v)})</span> : nf.format(v);
}

function PivotTable({ model, cfg, meta, shut, setShut }) {
  const hasCols = cfg.cols.length > 0, V = cfg.vals;
  const levels = cfg.cols.length;
  // header rows: one per column field (cells grouped by equal prefix), then the value names
  const headRows = [];
  for (let l = 0; l < levels; l++) {
    const cells = [];
    for (const ck of model.colKeys) {
      const parts = ck.split(SEP), pre = parts.slice(0, l + 1).join(SEP), last = cells[cells.length - 1];
      if (last && last.pre === pre) last.span += V.length; else cells.push({ pre, label: parts[l], span: V.length });
    }
    headRows.push(cells);
  }
  const toggle = (id) => setShut((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const body = [];
  const cells = (n, strong) => [
    ...model.colKeys.flatMap((ck) => V.map((v) => <td key={ck + v} className={strong ? 'b' : ''}>{fmt(n.cell(hasCols ? ck : null, v), meta.kind[v])}</td>)),
    ...(hasCols ? V.map((v) => <td key={'t' + v} className="b tot">{fmt(n.cell(null, v), meta.kind[v])}</td>) : []),
  ];
  const walk = (n) => {
    for (const c of n.kids) {
      const id = c.path.join(SEP), group = !!c.children, closed = shut.has(id);
      if (group) {
        body.push(<tr key={'g' + id} className={'pv-g pv-l' + c.level}>
          <th scope="row" style={{ paddingLeft: 6 + (c.level - 1) * 14 }}><button type="button" aria-expanded={!closed} onClick={() => toggle(id)}>{closed ? '▸' : '▾'} {c.path[c.level - 1]}</button></th>
          {cfg.subtotals || closed ? cells(c, true) : model.colKeys.flatMap((ck) => V.map((v) => <td key={ck + v} />)).concat(hasCols ? V.map((v) => <td key={'t' + v} />) : [])}
        </tr>);
        if (!closed) walk(c);
      } else {
        body.push(<tr key={'l' + id}><th scope="row" style={{ paddingLeft: 6 + (c.level - 1) * 14 }}>{c.path[c.level - 1]}</th>{cells(c, false)}</tr>);
      }
    }
  };
  walk(model.root);
  return (
    <div className="scroll">
      <table className="pv-table">
        <thead>
          {headRows.map((cs, l) => (
            <tr key={l}>
              {l === 0 && <th rowSpan={levels + (V.length > 1 || hasCols ? 1 : 0)} className="pv-corner">{cfg.rows.map((f) => meta.lab[f]).join(' › ') || 'All'}<br /><span className="note">{cfg.cols.map((f) => meta.lab[f]).join(' › ')} →</span></th>}
              {cs.map((c) => <th key={c.pre} colSpan={c.span} className="pv-ch">{c.label}</th>)}
              {l === 0 && <th rowSpan={levels} colSpan={V.length} className="pv-ch tot">Total</th>}
            </tr>
          ))}
          <tr>
            {!hasCols && <th className="pv-corner">{cfg.rows.map((f) => meta.lab[f]).join(' › ') || 'All'}</th>}
            {model.colKeys.flatMap((ck) => V.map((v) => <th key={ck + v}>{meta.lab[v]}</th>))}
            {hasCols && V.map((v) => <th key={'t' + v} className="tot">{meta.lab[v]}</th>)}
          </tr>
        </thead>
        <tbody>{body}</tbody>
        <tfoot><tr className="pv-grand"><th scope="row">Grand total</th>{cells(model.root, true)}</tr></tfoot>
      </table>
    </div>
  );
}

/** Flat layout: one column per row field (side by side), one line per combination, values (per column group) after. */
function FlatTable({ model, cfg, meta }) {
  const hasCols = cfg.cols.length > 0, V = cfg.vals, R = cfg.rows.length, levels = cfg.cols.length;
  const [sort, setSort] = useState(null); // null = row fields in order, A→Z; { c: field index | 'v:<ck>:<val>', desc }
  const [limit, setLimit] = useState(PAGE);
  const lines = useMemo(() => {
    const a = [...model.flat];
    if (!sort) a.sort((x, y) => { for (let i = 0; i < R; i++) { const c = cmpText(x.path[i], y.path[i]); if (c) return c; } return 0; });
    else if (typeof sort.c === 'number') a.sort((x, y) => cmpText(x.path[sort.c], y.path[sort.c]) * (sort.desc ? -1 : 1));
    else { const [, ck, v] = sort.c.split('|'); const val = (n) => Number(n.cell(ck === '*' ? null : ck, v)) || 0; a.sort((x, y) => (val(x) - val(y)) * (sort.desc ? -1 : 1)); }
    return a;
  }, [model, sort, R]);
  const by = (c) => setSort((p) => (p && p.c === c ? (p.desc ? null : { c, desc: true }) : { c, desc: typeof c !== 'number' }));
  const arrow = (c) => (sort && sort.c === c ? (sort.desc ? ' ▼' : ' ▲') : '');
  const aria = (c) => (sort && sort.c === c ? (sort.desc ? 'descending' : 'ascending') : 'none');
  // column-field header rows (same grouping as the matrix), then field names + value names
  const headRows = [];
  for (let l = 0; l < levels; l++) {
    const cells = [];
    for (const ck of model.colKeys) {
      const parts = ck.split(SEP), pre = parts.slice(0, l + 1).join(SEP), last = cells[cells.length - 1];
      if (last && last.pre === pre) last.span += V.length; else cells.push({ pre, label: parts[l], span: V.length });
    }
    headRows.push(cells);
  }
  const rowHeads = R ? cfg.rows : ['__all'];
  const cells = (n, strong) => [
    ...model.colKeys.flatMap((ck) => V.map((v) => <td key={ck + v} className={strong ? 'b' : ''}>{fmt(n.cell(hasCols ? ck : null, v), meta.kind[v])}</td>)),
    ...(hasCols ? V.map((v) => <td key={'t' + v} className="b tot">{fmt(n.cell(null, v), meta.kind[v])}</td>) : []),
  ];
  const shown = R ? lines.slice(0, limit) : [model.root];
  return (
    <>
      <div className="scroll">
        <table className="pv-table pv-flat">
          <thead>
            {headRows.map((cs, l) => (
              <tr key={l}>
                {l === 0 && <th colSpan={rowHeads.length} rowSpan={levels} className="pv-corner"><span className="note">{cfg.cols.map((f) => meta.lab[f]).join(' › ')} →</span></th>}
                {cs.map((c) => <th key={c.pre} colSpan={c.span} className="pv-ch">{c.label}</th>)}
                {l === 0 && <th rowSpan={levels} colSpan={V.length} className="pv-ch tot">Total</th>}
              </tr>
            ))}
            <tr>
              {rowHeads.map((f, i) => <th key={f} scope="col" className="pv-rf" aria-sort={R ? aria(i) : undefined}>{R ? <button type="button" className="linkish" onClick={() => by(i)}>{meta.lab[f]}{arrow(i)}</button> : 'All'}</th>)}
              {model.colKeys.flatMap((ck) => V.map((v) => { const c = `v|${hasCols ? ck : '*'}|${v}`; return <th key={ck + v} scope="col" aria-sort={aria(c)}><button type="button" className="linkish" onClick={() => by(c)}>{meta.lab[v]}{arrow(c)}</button></th>; }))}
              {hasCols && V.map((v) => { const c = `v|*|${v}`; return <th key={'t' + v} scope="col" className="tot" aria-sort={aria(c)}><button type="button" className="linkish" onClick={() => by(c)}>{meta.lab[v]}{arrow(c)}</button></th>; })}
            </tr>
          </thead>
          <tbody>
            {shown.map((n) => (
              <tr key={n.path.join(SEP) || 'all'}>
                {R ? n.path.map((x, i) => <td key={i} className="pv-rv">{x}</td>) : <td className="pv-rv">All</td>}
                {cells(n, false)}
              </tr>
            ))}
          </tbody>
          {R > 0 && <tfoot><tr className="pv-grand"><th scope="row" colSpan={R}>Grand total</th>{cells(model.root, true)}</tr></tfoot>}
        </table>
      </div>
      {R > 0 && lines.length > limit && <p className="note">Showing {int(limit)} of {int(lines.length)} lines. <button type="button" onClick={() => setLimit((n) => n + PAGE * 4)}>Show more</button> <button type="button" onClick={() => setLimit(lines.length)}>Show all</button> Export takes the lines on screen.</p>}
    </>
  );
}

/** the view's grand totals must equal the report's headline figures for the same filters */
function PivotTally({ model, head, meta }) {
  if (!head) return null;
  const keys = meta.measures.filter((k) => head[k] != null);
  const bad = keys.filter((k) => Math.abs((model.root.total[k] || 0) - (Number(head[k]) || 0)) > 0.01);
  return bad.length
    ? <p className="note sec-err" role="alert"><b>Does not tally with the headline figures:</b> {bad.map((k) => `${meta.lab[k]} ${nf.format(model.root.total[k] || 0)} vs ${nf.format(head[k])}`).join(' · ')}</p>
    : <p className="note pv-ok">✓ Totals tally with the headline figures ({keys.length} measures).</p>;
}

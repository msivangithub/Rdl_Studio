// Report Designer: change a converted report without touching code, like MS Report Builder in the browser.
//   Parameters   SSRS "Report Parameter Properties": name, prompt, data type, blank / null / multiple, visibility,
//                available values (none / specify / from a dataset), default values, order
//   Datasets     the SQL of every dataset (main + filter lists), line numbers, SQL Server 2008 check, Test SQL
//   Columns      what the headline tiles and section tables show: measure / section / info, label, format, width, order
//   Filters      extra conditions filled in at run time ("AND SiteCode IN (@Site)")
// Save writes report.json on the server and RC26masterDB (webapp.ReportDefinition); the report changes at once.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { check2008 } from '../../../shared/sql2008.js';
import { formatDateTime } from '../lib/i18n.js';

const j = async (r) => { const x = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(x.error || r.statusText), x); return x; };
const dapi = {
  get: (id) => fetch(`/api/designer/${id}`, { credentials: 'same-origin' }).then(j),
  save: (id, m) => fetch(`/api/designer/${id}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m) }).then(j),
  test: (id, b) => fetch(`/api/designer/${id}/test`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(j),
  history: (id) => fetch(`/api/designer/${id}/history`, { credentials: 'same-origin' }).then(j),
  restore: (id, h) => fetch(`/api/designer/${id}/restore/${encodeURIComponent(h)}`, { method: 'POST', credentials: 'same-origin' }).then(j),
};

const TYPES = [['String', 'Text'], ['Integer', 'Integer'], ['Float', 'Float'], ['DateTime', 'Date/Time'], ['Boolean', 'Boolean']];
const KINDS = [['measure', 'Measure (summed: tiles + every table)'], ['dim', 'Section (one table per value)'], ['info', 'Info (latest value, shown)'], ['field', 'Not shown']];
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const clone = (x) => JSON.parse(JSON.stringify(x));
const move = (arr, i, j2) => { const a = [...arr]; if (j2 < 0 || j2 >= a.length) return a; const [x] = a.splice(i, 1); a.splice(j2, 0, x); return a; };
const newParam = (name) => ({ name, sqlName: name, prompt: name, dataType: 'String', multi: false, allowBlank: false, nullable: false, visibility: 'visible', listSource: 'none', staticValues: [], dataset: '', valueField: '', labelField: '', defaultsKind: 'none', defaults: [], defaultDataset: '', defaultField: '' });
const sqlParamsOf = (text) => {
  const s = String(text || '').replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').replace(/N?'(?:[^']|'')*'/g, "''");
  const declared = new Set();
  for (const m of s.matchAll(/\bDECLARE\s+([^;]*?)(?=;|\bSELECT\b|\bSET\b|\bINSERT\b|\bIF\b|\bWITH\b|$)/gis)) for (const v of m[1].matchAll(/@(\w+)\s+(?:AS\s+)?(?:TABLE|\w)/gi)) declared.add(v[1].toLowerCase());
  const out = new Map();
  for (const m of s.matchAll(/(?<![@\w])@(\w+)/g)) { const k = m[1].toLowerCase(); if (!declared.has(k) && !out.has(k)) out.set(k, m[1]); }
  return [...out.values()];
};

/** drag rows to reorder (plus ↑ ↓ buttons for keyboards) */
function useDrag(list, setList) {
  const from = useRef(-1);
  return (i) => ({
    draggable: true,
    onDragStart: (e) => { from.current = i; e.dataTransfer.effectAllowed = 'move'; },
    onDragOver: (e) => { e.preventDefault(); },
    onDrop: (e) => { e.preventDefault(); if (from.current >= 0 && from.current !== i) setList(move(list, from.current, i)); from.current = -1; },
  });
}

export default function DesignerPage({ id, onSaved }) {
  const [m, setM] = useState(null);
  const [orig, setOrig] = useState('');
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('params');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [blocked, setBlocked] = useState(null); // SQL 2012+ hits that stopped a save
  const [hist, setHist] = useState(null);

  const load = useCallback(() => { setErr(''); dapi.get(id).then((x) => { setM(x); setOrig(JSON.stringify(x)); }, (e) => setErr(e.message)); }, [id]);
  useEffect(load, [load]);
  const dirty = m && JSON.stringify(m) !== orig;
  useEffect(() => {
    const on = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', on);
    return () => removeEventListener('beforeunload', on);
  }, [dirty]);
  const up = (f) => setM((p) => { const n = clone(p); f(n); return n; });

  const hits = useMemo(() => (m ? [...m.datasets.map((d) => ({ where: 'Dataset ' + d.name, list: check2008(d.command || '') })), ...m.extraFilters.map((f) => ({ where: 'Filter ' + (f.label || f.param), list: check2008(f.sql || '') }))].filter((x) => x.list.length) : []), [m]);

  const save = async (allowNewerSql = false) => {
    setBusy(true); setMsg(null); setBlocked(null);
    try {
      const r = await dapi.save(id, { ...m, allowNewerSql });
      const next = { ...r.model, storage: m.storage };
      setM(next); setOrig(JSON.stringify(next)); onSaved?.();
      setMsg({ ok: true, text: `Saved. The report uses it now.${r.db?.db ? ` Kept in the database (version ${r.db.version}).` : ` On disk only: ${r.db?.message || 'no master database'}.`}` });
    } catch (e) {
      if (e.code === 'SQL2008') setBlocked(e.hits || []);
      setMsg({ ok: false, text: e.message });
    } finally { setBusy(false); }
  };
  const openHistory = () => { setHist({ loading: true }); dapi.history(id).then((list) => setHist({ list }), (e) => setHist({ error: e.message })); };
  const restore = async (h) => {
    if (!window.confirm('Put this earlier version back? The current one is kept in the history too.')) return;
    try { const r = await dapi.restore(id, h); const next = { ...r.model, storage: m.storage }; setM(next); setOrig(JSON.stringify(next)); setHist(null); onSaved?.(); setMsg({ ok: true, text: 'Earlier version restored.' }); } catch (e) { setMsg({ ok: false, text: e.message }); }
  };

  if (err) return <div className="band top"><h1>Report Designer</h1><p className="note sec-err">{err} <button type="button" onClick={load}>Try again</button></p></div>;
  if (!m) return <div className="band top"><p className="note">Loading the report definition…</p></div>;
  return (
    <div className="band top designer">
      <div className="dz-head">
        <div>
          <h1>Report Designer</h1>
          <p className="note">{m.title} · from {m.source}{m.designer ? ` · last changed here ${formatDateTime(m.designer.savedAt)}${m.designer.by ? ' by ' + m.designer.by : ''}` : ''} · <a href={'#/' + id}>Open the report</a></p>
          <p className={'note' + (m.storage?.ready ? '' : ' dz-warn')}>{m.storage?.ready ? 'Saved to disk and to the master database (webapp.ReportDefinition), with every earlier version.' : m.storage?.message}</p>
        </div>
        <div className="dz-actions">
          <button type="button" onClick={openHistory}>History</button>
          <button type="button" onClick={() => { if (!dirty || window.confirm('Throw away your changes?')) load(); }} disabled={!dirty || busy}>Undo changes</button>
          <button type="button" className="pri" onClick={() => save(false)} disabled={!dirty || busy}>{busy ? 'Saving…' : dirty ? 'Save' : 'Saved'}</button>
        </div>
      </div>
      {msg && <p className={'note ' + (msg.ok ? 'ok' : 'sec-err')} role="status" style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</p>}
      {blocked && <p className="note"><button type="button" onClick={() => save(true)}>Save anyway</button> only if every database this app reads runs SQL Server 2012 or newer.</p>}
      {hits.length > 0 && <div className="dz-sql2008" role="alert"><b>SQL Server 2008 R2 would reject:</b><ul>{hits.flatMap((h) => h.list.map((x, i) => <li key={h.where + i}>{h.where}, line {x.line}: {x.rule}</li>))}</ul></div>}
      {hist && <History hist={hist} onClose={() => setHist(null)} onRestore={restore} />}
      <div className="field-row">
        <label>Report title <input value={m.title} onChange={(e) => up((n) => { n.title = e.target.value; })} style={{ minWidth: 320 }} /></label>
      </div>
      <div className="dz-tabs" role="tablist">
        {[['params', `Parameters (${m.params.length})`], ['datasets', `Datasets / SQL (${m.datasets.length})`], ['columns', `Columns / Layout (${m.columns.filter((c) => c.kind !== 'field').length})`], ['filters', `Filters (${m.extraFilters.length})`]].map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{t}</button>
        ))}
      </div>
      {tab === 'params' && <ParamsTab m={m} up={up} />}
      {tab === 'datasets' && <DatasetsTab id={id} m={m} up={up} />}
      {tab === 'columns' && <ColumnsTab m={m} up={up} />}
      {tab === 'filters' && <FiltersTab m={m} up={up} />}
    </div>
  );
}

function History({ hist, onClose, onRestore }) {
  return (
    <div className="dz-panel">
      <p><b>Earlier versions</b> <button type="button" className="linkish" onClick={onClose}>Close</button></p>
      {hist.loading && <p className="note">Loading…</p>}
      {hist.error && <p className="note sec-err">{hist.error}</p>}
      {hist.list && !hist.list.length && <p className="note">No earlier versions yet.</p>}
      {hist.list?.length > 0 && <table><thead><tr><th style={{ textAlign: 'left' }}>Saved</th><th style={{ textAlign: 'left' }}>By</th><th style={{ textAlign: 'left' }}>Note</th><th /></tr></thead>
        <tbody>{hist.list.map((h) => <tr key={h.id}><td style={{ textAlign: 'left' }}>{h.version ? `v${h.version} · ` : ''}{h.savedAt ? formatDateTime(h.savedAt) : h.id}</td><td style={{ textAlign: 'left' }}>{h.savedBy || ''}</td><td style={{ textAlign: 'left' }}>{h.note || ''}</td><td><button type="button" onClick={() => onRestore(h.id)}>Restore</button></td></tr>)}</tbody></table>}
    </div>
  );
}

/* ================= Parameters ================= */
function ParamsTab({ m, up }) {
  const [sel, setSel] = useState(0);
  const p = m.params[sel];
  const drag = useDrag(m.params, (list) => up((n) => { n.params = list; }));
  const add = () => {
    let k = 1; while (m.params.some((x) => x.name === 'Parameter' + k)) k++;
    up((n) => { n.params.push(newParam('Parameter' + k)); });
    setSel(m.params.length);
  };
  const del = () => {
    if (!p) return;
    const used = [m.datasets.find((d) => d.role === 'main' && sqlParamsOf(d.command).some((x) => x.toLowerCase() === (p.sqlName || p.name).toLowerCase())) ? 'the main dataset SQL' : '', ...m.extraFilters.filter((f) => f.param === p.name).map((f) => `filter “${f.label || f.param}”`)].filter(Boolean);
    if (!window.confirm(`Delete parameter “${p.name}”?${used.length ? `\nIt is used by ${used.join(', ')}: change that too, or saving will stop.` : ''}`)) return;
    up((n) => { n.params.splice(sel, 1); if (n.fromP === p.name) n.fromP = ''; if (n.toP === p.name) n.toP = ''; });
    setSel(Math.max(0, sel - 1));
  };
  const set = (f) => up((n) => f(n.params[sel], n));
  const dates = m.params.filter((x) => x.dataType === 'DateTime' && !x.multi);
  return (
    <div className="dz-split">
      <div className="dz-list">
        <p className="note">Order on the filter bar (drag, or ↑ ↓).</p>
        <ul>
          {m.params.map((x, i) => (
            <li key={x.name + i} {...drag(i)} className={i === sel ? 'on' : ''}>
              <button type="button" className="dz-item" onClick={() => setSel(i)}>
                <b>{x.name}</b> <small>{x.prompt !== x.name ? x.prompt + ' · ' : ''}{TYPES.find((t) => t[0] === x.dataType)?.[1]}{x.multi ? ' · multi' : ''}{x.visibility !== 'visible' ? ' · ' + x.visibility : ''}{x.firm ? ' · company' : ''}</small>
              </button>
              <span className="dz-mv"><button type="button" aria-label="Move up" disabled={!i} onClick={() => { up((n) => { n.params = move(n.params, i, i - 1); }); setSel(i - 1); }}>↑</button><button type="button" aria-label="Move down" disabled={i === m.params.length - 1} onClick={() => { up((n) => { n.params = move(n.params, i, i + 1); }); setSel(i + 1); }}>↓</button></span>
            </li>
          ))}
        </ul>
        <p><button type="button" onClick={add}>+ Add parameter</button> <button type="button" onClick={del} disabled={!p}>Delete</button></p>
        <div className="dz-box">
          <b>Report date range</b>
          <p className="note">The two dates the app's default range and the speed-up tables use.</p>
          <label>From <select value={m.fromP} onChange={(e) => up((n) => { n.fromP = e.target.value; })}><option value="">(none)</option>{dates.map((x) => <option key={x.name}>{x.name}</option>)}</select></label>{' '}
          <label>To <select value={m.toP} onChange={(e) => up((n) => { n.toP = e.target.value; })}><option value="">(none)</option>{dates.map((x) => <option key={x.name}>{x.name}</option>)}</select></label>
        </div>
      </div>
      {p ? <ParamForm p={p} m={m} set={set} /> : <p className="note">No parameters. Press “Add parameter”.</p>}
    </div>
  );
}

function ParamForm({ p, m, set }) {
  const [part, setPart] = useState('general');
  const ds = m.datasets.find((d) => d.name === p.dataset);
  const dds = m.datasets.find((d) => d.name === p.defaultDataset);
  const badName = !IDENT.test(p.name);
  if (p.firm) return (
    <div className="dz-form"><h3>{p.name}</h3>
      <p className="note">This is the FIRM / company box: the app fills it with the company (or database) the user is signed in to, as the RDL's host dataset did. Only its prompt and place can change.</p>
      <label>Prompt <input value={p.prompt} onChange={(e) => set((x) => { x.prompt = e.target.value; })} /></label>
    </div>
  );
  return (
    <div className="dz-form">
      <div className="dz-subtabs">{[['general', 'General'], ['avail', 'Available values'], ['default', 'Default values']].map(([k, t]) => <button key={k} type="button" className={part === k ? 'on' : ''} onClick={() => setPart(k)}>{t}</button>)}</div>
      {part === 'general' && <>
        <label>Name <input value={p.name} aria-invalid={badName} onChange={(e) => set((x) => { const old = x.name; x.name = e.target.value.replace(/\s/g, ''); if (!x.sqlName || x.sqlName === old) x.sqlName = x.name; })} /></label>
        {badName && <p className="note sec-err">Letters, digits and _ only, starting with a letter.</p>}
        <label>SQL name <input value={p.sqlName || ''} placeholder={p.name} onChange={(e) => set((x) => { x.sqlName = e.target.value.replace(/[^\w]/g, ''); })} /> <span className="note">the @name in the dataset SQL</span></label>
        <label>Prompt <input value={p.prompt} onChange={(e) => set((x) => { x.prompt = e.target.value; })} /></label>
        <label>Data type <select value={p.dataType} onChange={(e) => set((x) => { x.dataType = e.target.value; if (x.dataType === 'DateTime') x.multi = false; })}>{TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label className="chk"><input type="checkbox" checked={p.allowBlank} onChange={(e) => set((x) => { x.allowBlank = e.target.checked; })} /> Allow blank value ("")</label>
        <label className="chk"><input type="checkbox" checked={p.nullable} onChange={(e) => set((x) => { x.nullable = e.target.checked; })} /> Allow null value</label>
        <label className="chk"><input type="checkbox" checked={p.multi} disabled={p.dataType === 'DateTime'} onChange={(e) => set((x) => { x.multi = e.target.checked; })} /> Allow multiple values <span className="note">(sent to SQL as one comma list: use <code>col IN (@{p.sqlName || p.name})</code>)</span></label>
        <fieldset><legend>Parameter visibility</legend>
          {[['visible', 'Visible'], ['hidden', 'Hidden'], ['internal', 'Internal']].map(([v, t]) => <label key={v} className="chk"><input type="radio" name={'vis-' + p.name} checked={p.visibility === v} onChange={() => set((x) => { x.visibility = v; })} /> {t}</label>)}
        </fieldset>
      </>}
      {part === 'avail' && <>
        <fieldset><legend>Select from one of the following options</legend>
          {[['none', 'None (the user types a value)'], ['static', 'Specify values'], ['dataset', 'Get values from a query']].map(([v, t]) => <label key={v} className="chk"><input type="radio" name={'av-' + p.name} checked={p.listSource === v} onChange={() => set((x) => { x.listSource = v; })} /> {t}</label>)}
        </fieldset>
        {p.listSource === 'static' && <PairTable rows={p.staticValues} set={(rows) => set((x) => { x.staticValues = rows; })} />}
        {p.listSource === 'dataset' && <>
          <label>Dataset <select value={p.dataset} onChange={(e) => set((x) => { x.dataset = e.target.value; const d = m.datasets.find((y) => y.name === e.target.value); x.valueField = d?.fields?.[0] || ''; x.labelField = d?.fields?.[1] || x.valueField; })}><option value="">(pick)</option>{m.datasets.filter((d) => d.role !== 'main').map((d) => <option key={d.name}>{d.name}</option>)}</select></label>
          <FieldPick label="Value field" value={p.valueField} fields={ds?.fields} set={(v) => set((x) => { x.valueField = v; })} />
          <FieldPick label="Label field" value={p.labelField} fields={ds?.fields} set={(v) => set((x) => { x.labelField = v; })} />
          <p className="note">Add or change list queries in the Datasets tab. A list query that reads another parameter (e.g. <code>WHERE Supplier IN (@Supplier)</code>) is refreshed when that parameter changes.</p>
        </>}
      </>}
      {part === 'default' && <>
        <fieldset><legend>Default values</legend>
          {[['none', 'No default value (the user must pick)'], ['static', 'Specify values'], ['today', '=Today()'], ['all', 'All values'], ['dataset', 'Get values from a query']].map(([v, t]) => <label key={v} className="chk"><input type="radio" name={'df-' + p.name} checked={p.defaultsKind === v} onChange={() => set((x) => { x.defaultsKind = v; })} /> {t}</label>)}
        </fieldset>
        {p.defaultsKind === 'static' && <ValueList rows={p.defaults} set={(rows) => set((x) => { x.defaults = rows; })} />}
        {p.defaultsKind === 'dataset' && <>
          <label>Dataset <select value={p.defaultDataset} onChange={(e) => set((x) => { x.defaultDataset = e.target.value; x.defaultField = m.datasets.find((y) => y.name === e.target.value)?.fields?.[0] || ''; })}><option value="">(pick)</option>{m.datasets.filter((d) => d.role !== 'main').map((d) => <option key={d.name}>{d.name}</option>)}</select></label>
          <FieldPick label="Value field" value={p.defaultField} fields={dds?.fields} set={(v) => set((x) => { x.defaultField = v; })} />
          <p className="note">The list's own dataset = every value ticked (as SSRS does).</p>
        </>}
      </>}
    </div>
  );
}

function FieldPick({ label, value, fields, set }) {
  const list = fields || [];
  return <label>{label} {list.length ? <select value={value} onChange={(e) => set(e.target.value)}>{!list.includes(value) && <option value={value}>{value || '(pick)'}</option>}{list.map((f) => <option key={f}>{f}</option>)}</select> : <input value={value} onChange={(e) => set(e.target.value)} placeholder="field name" />}</label>;
}

function PairTable({ rows, set }) {
  const drag = useDrag(rows, set);
  return (
    <div>
      <table className="dz-grid"><thead><tr><th /><th>Label</th><th>Value</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i} {...drag(i)}>
            <td className="dz-handle" title="Drag to reorder">⋮⋮</td>
            <td><input value={r.label} onChange={(e) => set(rows.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} /></td>
            <td><input value={r.value} onChange={(e) => set(rows.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} /></td>
            <td><button type="button" aria-label="Remove" onClick={() => set(rows.filter((_, k) => k !== i))}>✕</button></td>
          </tr>))}</tbody></table>
      <button type="button" onClick={() => set([...rows, { label: '', value: '' }])}>+ Add value</button>
    </div>
  );
}

function ValueList({ rows, set }) {
  return (
    <div>
      {rows.map((v, i) => <div key={i} className="field-row"><input value={v} onChange={(e) => set(rows.map((x, k) => (k === i ? e.target.value : x)))} /><button type="button" aria-label="Remove" onClick={() => set(rows.filter((_, k) => k !== i))}>✕</button></div>)}
      <button type="button" onClick={() => set([...rows, ''])}>+ Add value</button>
    </div>
  );
}

/* ================= Datasets ================= */
function SqlEditor({ value, onChange }) {
  const gut = useRef(null);
  const lines = Math.max(1, String(value).split('\n').length);
  const issues = useMemo(() => new Map(check2008(value).map((h) => [h.line, h.rule])), [value]);
  return (
    <div className="dz-sql">
      <pre ref={gut} className="dz-gutter" aria-hidden="true">{Array.from({ length: lines }, (_, i) => (issues.has(i + 1) ? `⚠${i + 1}` : String(i + 1))).join('\n')}</pre>
      <textarea value={value} spellCheck={false} wrap="off" aria-label="SQL" onChange={(e) => onChange(e.target.value)} onScroll={(e) => { if (gut.current) gut.current.scrollTop = e.target.scrollTop; }}
        onKeyDown={(e) => { if (e.key === 'Tab') { e.preventDefault(); const t = e.target, a = t.selectionStart; onChange(t.value.slice(0, a) + '    ' + t.value.slice(t.selectionEnd)); requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 4; }); } }} />
    </div>
  );
}

function DatasetsTab({ id, m, up }) {
  const [sel, setSel] = useState(0);
  const [vals, setVals] = useState({});
  const [res, setRes] = useState(null);
  const d = m.datasets[sel];
  const used = d ? sqlParamsOf(d.command) : [];
  const usedP = used.map((n) => m.params.find((p) => (p.sqlName || p.name).toLowerCase() === n.toLowerCase()) || { name: n, sqlName: n, dataType: 'String', missing: true });
  const set = (f) => up((n) => f(n.datasets[sel], n));
  const add = () => {
    let k = 1; while (m.datasets.some((x) => x.name === 'DataSet' + k)) k++;
    up((n) => { n.datasets.push({ name: 'DataSet' + k, role: 'list', command: 'SELECT Id AS Value, Name AS Label FROM dbo.SomeTable', fields: ['Value', 'Label'] }); });
    setSel(m.datasets.length); setRes(null);
  };
  const del = () => {
    if (!d || d.role === 'main') return;
    const users = m.params.filter((p) => p.dataset === d.name || p.defaultDataset === d.name).map((p) => p.name);
    if (!window.confirm(`Delete dataset “${d.name}”?${users.length ? `\nParameters ${users.join(', ')} take their list from it: they will have no list.` : ''}`)) return;
    up((n) => { n.datasets.splice(sel, 1); for (const p of n.params) { if (p.dataset === d.name) { p.dataset = ''; p.listSource = 'none'; } if (p.defaultDataset === d.name) { p.defaultDataset = ''; p.defaultsKind = 'none'; } } });
    setSel(0); setRes(null);
  };
  const rename = (v) => {
    const old = d.name, nv = v.replace(/[^\w]/g, '');
    up((n) => { n.datasets[sel].name = nv; for (const p of n.params) { if (p.dataset === old) p.dataset = nv; if (p.defaultDataset === old) p.defaultDataset = nv; } });
  };
  const test = async () => {
    setRes({ busy: true });
    try {
      const r = await dapi.test(id, { command: d.command, role: d.role, params: m.params.map(({ name, sqlName, dataType, multi }) => ({ name, sqlName, dataType, multi })), values: vals });
      setRes(r);
      if (r.ok && r.columns?.length) {
        // field list from the real result; the main dataset's new numeric columns become measures (Columns tab)
        up((n) => {
          const ds = n.datasets[sel];
          ds.fields = r.columns.map((c) => c.name);
          if (ds.role === 'main') {
            const have = new Set(n.columns.map((c) => c.name.toLowerCase()));
            for (const c of r.columns) if (!have.has(c.name.toLowerCase())) n.columns.push({ name: c.name, kind: c.numeric ? 'measure' : 'field' });
            n.columns = n.columns.filter((c) => r.columns.some((x) => x.name.toLowerCase() === c.name.toLowerCase()));
          }
        });
      }
    } catch (e) { setRes({ ok: false, error: e.message }); }
  };
  return (
    <div className="dz-split">
      <div className="dz-list">
        <ul>{m.datasets.map((x, i) => <li key={x.name + i} className={i === sel ? 'on' : ''}><button type="button" className="dz-item" onClick={() => { setSel(i); setRes(null); }}><b>{x.name}</b> <small>{x.role === 'main' ? 'main dataset (the report rows)' : x.role === 'layout' ? 'used by the RDL design' : 'filter list'} · {x.fields?.length || 0} fields</small></button></li>)}</ul>
        <p><button type="button" onClick={add}>+ Add dataset</button> <button type="button" onClick={del} disabled={!d || d.role === 'main'}>Delete</button></p>
        {d && <div className="dz-box"><b>Fields</b>{d.fields?.length ? <ul className="dz-fields">{d.fields.map((f) => <li key={f}><code>{f}</code></li>)}</ul> : <p className="note">Press Test SQL to read them.</p>}
          <label>Add field by hand <input placeholder="name, Enter" onKeyDown={(e) => { if (e.key === 'Enter' && e.target.value.trim()) { const v = e.target.value.trim(); set((x) => { x.fields = [...new Set([...(x.fields || []), v])]; }); e.target.value = ''; } }} /></label>
        </div>}
      </div>
      {d && <div className="dz-form wide">
        <div className="field-row">
          <label>Name <input value={d.name} disabled={d.role === 'main'} onChange={(e) => rename(e.target.value)} /></label>
          {d.role !== 'main' && <label>Used for <select value={d.role} onChange={(e) => set((x) => { x.role = e.target.value; })}><option value="list">Filter list / default values</option><option value="layout">RDL design</option></select></label>}
        </div>
        <SqlEditor value={d.command} onChange={(v) => set((x) => { x.command = v; })} />
        <p className="note">SQL Server 2008 R2 and newer: no TRY_CONVERT, IIF, CONCAT, FORMAT, STRING_SPLIT, TRIM, OFFSET/FETCH, LAG/LEAD, DROP … IF EXISTS, CREATE OR ALTER (lines marked ⚠). Multi-value parameters arrive as one comma list: write <code>col IN (@Param)</code> and the app splits it. {d.role === 'main' && <>Put <code>/*@FILTERS*/</code> after a WHERE to paste the Filters tab's “inside the SQL” conditions there.</>}</p>
        <div className="dz-box">
          <b>Test SQL</b> <span className="note">runs on the live database with these values, shows the first 10 rows</span>
          <div className="field-row wrap">
            {usedP.map((p) => (
              <label key={p.name}>{p.prompt || p.name}{p.missing && <span className="sec-err"> (no such parameter)</span>} <input type={p.dataType === 'DateTime' ? 'date' : 'text'} placeholder={p.multi ? 'a,b,c or All' : p.dataType === 'DateTime' ? '' : 'value'} value={vals[p.name] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [p.name]: e.target.value }))} /></label>
            ))}
            <button type="button" className="pri" onClick={test} disabled={res?.busy || !d.command.trim()}>{res?.busy ? 'Running…' : 'Test SQL'}</button>
          </div>
          {res && !res.busy && (res.ok ? <TestResult r={res} /> : <p className="note sec-err" style={{ whiteSpace: 'pre-wrap' }}>SQL Server: {res.error}{res.lineNumber ? ` (line ${res.lineNumber})` : ''}</p>)}
        </div>
      </div>}
    </div>
  );
}

function TestResult({ r }) {
  return (
    <>
      <p className="note ok">OK in {r.ms} ms · {r.columns.length} columns · {r.more ? 'more than 10 rows' : `${r.rowCount} rows`}{r.resultSets > 1 ? ` · ${r.resultSets} result sets (the last one is used)` : ''}.</p>
      <div className="scroll"><table><thead><tr>{r.columns.map((c) => <th key={c.name} title={c.type}>{c.name}<br /><small>{c.type}</small></th>)}</tr></thead>
        <tbody>{r.rows.map((row, i) => <tr key={i}>{r.columns.map((c) => <td key={c.name}>{row[c.name] == null ? '' : String(row[c.name])}</td>)}</tr>)}</tbody></table></div>
    </>
  );
}

/* ================= Columns / Layout ================= */
function ColumnsTab({ m, up }) {
  const [sec, setSec] = useState('*');
  const main = m.datasets.find((d) => d.role === 'main');
  const fields = main?.fields || [];
  const listed = new Set(m.columns.map((c) => c.name.toLowerCase()));
  const spare = fields.filter((f) => !listed.has(f.toLowerCase()));
  const sections = [['*', 'All sections'], ['kpis', 'Headline tiles'], ...m.columns.filter((c) => c.kind === 'dim').map((c) => ['d-' + c.name, 'Section ' + c.name])];
  const dsp = (k) => m.display?.[sec]?.[k] || {};
  const setD = (k, key, v) => up((n) => { n.display ||= {}; n.display[sec] ||= {}; const o = { ...(n.display[sec][k] || {}) }; if (v === '' || v == null || (key === 'visible' && v === true)) delete o[key]; else o[key] = v; if (Object.keys(o).length) n.display[sec][k] = o; else delete n.display[sec][k]; });
  const drag = useDrag(m.columns, (list) => up((n) => { n.columns = list; }));
  const [newName, setNewName] = useState('');
  const addCol = (name) => { if (!name || listed.has(name.toLowerCase())) return; up((n) => { n.columns.push({ name, kind: 'measure' }); }); setNewName(''); };
  const hidden = new Set(m.hideSections || []);
  return (
    <div>
      <div className="field-row wrap">
        <label>Apply to <select value={sec} onChange={(e) => setSec(e.target.value)}>{sections.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
        <label>Drill field (rows open to) <select value={m.sub} onChange={(e) => up((n) => { n.sub = e.target.value; })}><option value="">(none)</option>{m.columns.filter((c) => c.kind !== 'measure').map((c) => <option key={c.name}>{c.name}</option>)}</select></label>
        {sec.startsWith('d-') && <label className="chk"><input type="checkbox" checked={!hidden.has(sec)} onChange={(e) => up((n) => { n.hideSections = e.target.checked ? (n.hideSections || []).filter((x) => x !== sec) : [...(n.hideSections || []), sec]; })} /> Show this section</label>}
      </div>
      <p className="note">Kind and order are for the whole report; display name, format, width and visible are for “{sections.find((s) => s[0] === sec)?.[1]}”{sec !== '*' ? ' (blank = as in All sections)' : ''}. Formats: <code>#,##0.00</code> <code>#,##0</code> <code>0.0%</code> <code>N2</code> <code>P1</code> <code>C2</code>. Every column must be returned by the main dataset's SQL: add new ones there first, then Test SQL lists them here.</p>
      <div className="scroll"><table className="dz-grid">
        <thead><tr><th /><th>Field (dataset)</th><th>Kind</th><th>Display name</th><th>Format</th><th>Width px</th><th>Visible</th><th>Order</th><th /></tr></thead>
        <tbody>{m.columns.map((c, i) => {
          const d = dsp(c.name), inSql = !fields.length || fields.some((f) => f.toLowerCase() === c.name.toLowerCase());
          return (
            <tr key={c.name} {...drag(i)} className={c.kind === 'field' ? 'off' : ''}>
              <td className="dz-handle" title="Drag to reorder">⋮⋮</td>
              <td style={{ textAlign: 'left' }}><code>{c.name}</code>{!inSql && <div className="note sec-err">not in the SQL</div>}</td>
              <td><select value={c.kind} onChange={(e) => up((n) => { n.columns[i].kind = e.target.value; })}>{KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
              <td><input value={d.label || ''} placeholder={c.name} onChange={(e) => setD(c.name, 'label', e.target.value)} /></td>
              <td><input value={d.format || ''} placeholder={c.kind === 'measure' ? '#,##0.00' : ''} size={9} onChange={(e) => setD(c.name, 'format', e.target.value)} disabled={c.kind !== 'measure'} /></td>
              <td><input type="number" min="0" max="800" value={d.width || ''} style={{ width: 70 }} onChange={(e) => setD(c.name, 'width', e.target.value ? Number(e.target.value) : '')} /></td>
              <td><input type="checkbox" checked={d.visible !== false} onChange={(e) => setD(c.name, 'visible', e.target.checked)} aria-label={`Show ${c.name}`} /></td>
              <td className="dz-mv"><button type="button" aria-label="Up" disabled={!i} onClick={() => up((n) => { n.columns = move(n.columns, i, i - 1); })}>↑</button><button type="button" aria-label="Down" disabled={i === m.columns.length - 1} onClick={() => up((n) => { n.columns = move(n.columns, i, i + 1); })}>↓</button></td>
              <td><button type="button" aria-label={`Remove ${c.name}`} title="Remove from the report (stays in the SQL)" onClick={() => up((n) => { n.columns[i].kind = 'field'; })} disabled={c.kind === 'field'}>✕</button></td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <div className="field-row wrap">
        {spare.length > 0 && <label>Add a column from the SQL <select value="" onChange={(e) => addCol(e.target.value)}><option value="">(pick a field)</option>{spare.map((f) => <option key={f}>{f}</option>)}</select></label>}
        <label>Add a column by name <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="column the SQL returns" /></label>
        <button type="button" onClick={() => addCol(newName.trim())} disabled={!newName.trim()}>+ Add column</button>
      </div>
      {m.layout && <p className="note">The “Report (as designed in the RDL)” section keeps the RDL's own layout; change that layout in Report Builder and save the RDL in RDL Studio again (your changes here are kept).</p>}
    </div>
  );
}

/* ================= Filters ================= */
function FiltersTab({ m, up }) {
  const set = (i, f) => up((n) => f(n.extraFilters[i], n));
  const add = () => up((n) => {
    let k = 1; while (n.params.some((p) => p.name === 'Filter' + k)) k++;
    const p = { ...newParam('Filter' + k), prompt: 'New filter', nullable: true };
    n.params.push(p);
    n.extraFilters.push({ id: 'f' + Date.now(), label: 'New filter', param: p.name, sql: `AND SomeColumn = @${p.name}`, target: 'result', position: 0 });
  });
  const main = m.datasets.find((d) => d.role === 'main');
  return (
    <div>
      <p className="note">Extra conditions the user fills in on the filter bar. Each one reads a parameter (set its list and defaults in the Parameters tab) and adds a SQL condition on the report's rows, e.g. <code>AND SiteCode IN (@Site)</code> or <code>AND Age &gt;= @MinAge</code>. An empty value, or All, skips the condition.</p>
      {!m.extraFilters.length && <p className="note">No extra filters yet.</p>}
      {m.extraFilters.map((f, i) => (
        <div key={f.id || i} className="dz-box">
          <div className="field-row wrap">
            <label>Label <input value={f.label} onChange={(e) => set(i, (x) => { x.label = e.target.value; })} /></label>
            <label>Parameter <select value={f.param} onChange={(e) => set(i, (x) => { x.param = e.target.value; })}>{m.params.filter((p) => !p.firm).map((p) => <option key={p.name}>{p.name}</option>)}</select></label>
            <label>Position on the filter bar <input type="number" min="0" max={m.params.length} value={f.position} style={{ width: 70 }} onChange={(e) => set(i, (x) => { x.position = Number(e.target.value) || 0; })} /> <span className="note">0 = where the parameter is</span></label>
            <label>Applies to <select value={f.target} onChange={(e) => set(i, (x) => { x.target = e.target.value; })}><option value="result">the rows the dataset returns (any column it returns)</option><option value="query">inside the SQL at /*@FILTERS*/</option></select></label>
            <button type="button" onClick={() => { if (window.confirm('Remove this filter? Its parameter stays (delete it in the Parameters tab).')) up((n) => { n.extraFilters.splice(i, 1); }); }}>Remove</button>
          </div>
          <SqlEditor value={f.sql} onChange={(v) => set(i, (x) => { x.sql = v; })} />
          {f.target === 'query' && main && !/\/\*\s*@FILTERS\s*\*\//i.test(main.command) && <p className="note sec-err">The main dataset's SQL has no /*@FILTERS*/ marker: this condition would not be used. Add the marker after its WHERE, or pick “the rows the dataset returns”.</p>}
          {f.target === 'result' && <p className="note">Columns you can use: {(main?.fields || []).join(', ') || 'press Test SQL on the main dataset to list them'}.</p>}
        </div>
      ))}
      <button type="button" onClick={add}>+ Add filter</button>
    </div>
  );
}

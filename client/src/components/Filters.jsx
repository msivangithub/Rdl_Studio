import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import ManchalaI18n, { tr, trLabel } from '../lib/i18n.js';
const isActive = () => ManchalaI18n.isActive();

// Filter bar. Converted reports draw one input per RDL report parameter, the way SSRS's parameter
// pane does: multi-value -> tick list with (Select All), Available Values -> drop-down, DateTime -> date,
// Integer / Float -> number, Boolean -> True / False, Text -> text box; Hidden and Internal are not shown.
// A multi-value filter's value is one comma list ("a,b,c"), "All" = every value, "" = none ticked yet.

/** values of a multi-value filter: null = all */
export const multiValues = (v) => (v == null || v === 'All' ? null : String(v).split(',').filter(Boolean));
/** does a multi-value filter keep this value? */
export const keeps = (v, x) => { const s = multiValues(v); return !s || s.includes(String(x)); };

/** A drop-down of check boxes (no library): (Select All), a search box for long lists, one box per value. */
export function MultiSelect({ value, options, onChange, allLabel, id }) {
  allLabel = allLabel === undefined || allLabel === 'All' ? tr('all', 'All') : allLabel;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const chosen = multiValues(value);
  const isAll = !chosen;
  const set = new Set(chosen || options.map((o) => o.value));
  const shown = useMemo(() => (q ? options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase())) : options), [q, options]);
  const emit = (s) => onChange(options.length && s.size === options.length ? 'All' : options.filter((o) => s.has(o.value)).map((o) => o.value).join(','));
  const flip = (v) => { const s = new Set(set); s.has(v) ? s.delete(v) : s.add(v); emit(s); };
  const allOn = isAll || (options.length > 0 && set.size === options.length);

  const summary = allOn ? allLabel
    : !set.size ? tr('none_selected', 'None selected')
      : set.size === 1 ? (options.find((o) => set.has(o.value))?.label ?? [...set][0])
        : tr('n_of_m_selected', '{n} of {m} selected', { n: set.size, m: options.length });

  return (
    <div className={'ms' + (open ? ' open' : '') + (!allOn && !set.size ? ' empty' : '')} ref={box}>
      <button type="button" id={id} className="ms-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{summary}</span><span className="ms-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="ms-pop" role="listbox" aria-multiselectable="true">
          {options.length > 8 && <input className="ms-q" type="search" placeholder={tr('search', 'Search…')} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />}
          <label className="ms-opt ms-all"><input type="checkbox" checked={allOn} ref={(el) => { if (el) el.indeterminate = !allOn && set.size > 0; }}
            onChange={() => onChange(allOn ? '' : 'All')} />{tr('select_all', '(Select All)')}</label>
          <div className="ms-list">
            {shown.map((o) => (
              <label key={o.value} className="ms-opt"><input type="checkbox" checked={set.has(o.value)} onChange={() => flip(o.value)} />{o.label}</label>
            ))}
            {!shown.length && <p className="note ms-none">{options.length ? tr('no_match', 'No match') : 'No values'}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/** the RDL parameter visible on the filter bar? (Hidden / Internal are not, like SSRS) */
export const shownParam = (p) => !p.hidden && !p.internal;

/** What stops "View report": a required value not filled in, or a multi-value filter with nothing ticked. */
export function missingParams(params, f) {
  return params.filter(shownParam).filter((p) => {
    const v = f[p.name];
    if (p.multi ?? p.type === 'list') return v === '';
    return p.required && (v == null || v === '');
  });
}

/**
 * FIRM (TradeName) and the like: in SSRS these pick the company database from the login's host list. Here the
 * login decides the database, so this lists the companies of the signed-in login and switches company.
 */
function FirmSelect({ p, value, list, id }) {
  const [me, setMe] = useState(null);
  useEffect(() => { if (p.firm === 'company') api.me().then(setMe, () => setMe(null)); }, [p.firm]);
  const many = p.firm === 'company' && me?.auth && me.tenants?.length > 1;
  const opts = many ? me.tenants.map((t) => ({ value: t, label: t })) : (list || []);
  const cur = many ? me.tenant : value ?? opts[0]?.value ?? '';
  const change = async (t) => { if (!many || t === me.tenant) return; await api.switchTenant(t); window.location.reload(); };
  return (
    <select id={id} value={cur} onChange={(e) => change(e.target.value)} disabled={!many} title={many ? 'Switch company' : 'The company you signed in to'}>
      {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

/** One input for one RDL report parameter, chosen from its properties. */
export function ParamInput({ p, value, list, onChange }) {
  const multi = p.multi ?? p.type === 'list';
  const id = 'prm-' + p.name;
  if (p.firm) return <FirmSelect p={p} value={value} list={list} id={id} />;
  if (multi) return <MultiSelect id={id} value={value ?? 'All'} options={list || []} onChange={onChange} />;
  if (list && list.length) {
    return (
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} required={p.required}>
        {(value == null || value === '' || p.nullable || p.allowBlank) && <option value="">{p.nullable ? '(Null)' : 'Choose…'}</option>}
        {list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  if (p.type === 'date') return <input id={id} type="date" value={value || ''} required={p.required} onChange={(e) => onChange(e.target.value)} />;
  if (p.type === 'bool') {
    return (
      <span className="bool-param" role="radiogroup">
        <label><input type="radio" name={id} checked={value === 'true'} onChange={() => onChange('true')} />True</label>
        <label><input type="radio" name={id} checked={value === 'false'} onChange={() => onChange('false')} />False</label>
      </span>
    );
  }
  if (p.type === 'int' || p.type === 'float') {
    return <input id={id} type="number" inputMode={p.type === 'int' ? 'numeric' : 'decimal'} step={p.type === 'int' ? 1 : 'any'} value={value ?? ''} required={p.required} onChange={(e) => onChange(e.target.value)} />;
  }
  return <input id={id} type="text" value={value ?? ''} required={p.required} onChange={(e) => onChange(e.target.value)} />;
}

/** The filter bar of a converted report: one input per visible RDL parameter. */
export function ParamFilters({ params, f, set, lists, onSubmit, loading = {} }) {
  const up = (k) => (v) => set({ ...f, [k]: v });
  const missing = missingParams(params, f);
  const busy = params.filter(shownParam).filter((p) => loading[p.name]);
  return (
    <form className="filters" onSubmit={(e) => { e.preventDefault(); if (!missing.length) onSubmit(); }}>
      {params.filter(shownParam).map((p) => {
        const list = lists[p.name] || (p.staticValues?.length ? p.staticValues.map((o) => ({ value: String(o.value), label: String(o.label ?? o.value) })) : null);
        return (
          <div className="fld" key={p.name}>
            <label htmlFor={'prm-' + p.name}>{trLabel(p.name, p.prompt)}{loading[p.name] && <span className="note"> ({tr('loading', 'loading…')})</span>}</label>
            <ParamInput p={p} value={f[p.name]} list={list} onChange={up(p.name)} />
          </div>
        );
      })}
      <button className="pri" type="submit" disabled={missing.length > 0 || busy.length > 0} title={missing.length ? tr('choose_value_for', 'Choose a value for') + ' ' + missing.map((p) => trLabel(p.name, p.prompt)).join(', ') : undefined}>{tr('view_report', 'View report')}</button>
      {missing.length > 0 && <p className="note fld-miss" role="status">{tr('choose_value_for', 'Choose a value for')} {missing.map((p) => trLabel(p.name, p.prompt)).join(', ')}.</p>}
    </form>
  );
}

// ---- the hand-built Sales dashboard (SDashBoard): same inputs, its own fixed parameters
const Multi = ({ label, all, value, options, onChange, id }) => (
  <div className="fld"><label htmlFor={id}>{label}</label><MultiSelect id={id} allLabel={all} value={value} options={options} onChange={onChange} /></div>
);

export default function Filters({ f, set, lookups, onSubmit }) {
  const up = (k) => (v) => set({ ...f, [k]: v });
  const empty = ['branch', 'div', 'dep', 'sup'].filter((k) => f[k] === '');
  return (
    <form className="filters" onSubmit={(e) => { e.preventDefault(); if (!empty.length) onSubmit(); }}>
      <label>{trLabel('FromDate', 'From date')}<input type="date" value={f.from} onChange={(e) => up('from')(e.target.value)} /></label>
      <label>{trLabel('ToDate', 'To date')}<input type="date" value={f.to} onChange={(e) => up('to')(e.target.value)} /></label>
      <Multi id="f-branch" label={trLabel('SiteName', 'Site name')} all={tr('all', 'All sites')} value={f.branch} options={lookups.sites} onChange={up('branch')} />
      <Multi id="f-div" label={trLabel('Division', 'Division')} all="All" value={f.div} options={lookups.divisions} onChange={up('div')} />
      <Multi id="f-dep" label={trLabel('Department', 'Department')} all="All" value={f.dep} options={lookups.departments} onChange={up('dep')} />
      <Multi id="f-sup" label={trLabel('Supplier', 'Supplier')} all="All" value={f.sup} options={lookups.suppliers} onChange={up('sup')} />
      <button className="pri" type="submit" disabled={empty.length > 0}>{tr('view_report', 'View report')}</button>
      {empty.length > 0 && <p className="note fld-miss" role="status">{tr('tick_every_list', 'Tick at least one value in every list.')}</p>}
    </form>
  );
}

/** says when nothing has run yet, or when the filters on screen differ from the ones the report shows */
export function PendingFilters({ f, applied }) {
  const clean = (o) => JSON.stringify(Object.entries(o || {}).filter(([, v]) => v != null && v !== '').sort());
  const own = !isActive(); // the app's own wording (with the button name in bold) until a language is picked
  if (!applied) return <p className="note pending" role="status">{own ? <>Choose the filters and press <b>View report</b>. Nothing runs until then.</> : tr('pending_first')}</p>;
  if (clean(f) !== clean(applied)) return <p className="note pending" role="status">{own ? <>Filters changed. Press <b>View report</b> to run the report again; the figures below are still for the earlier filters.</> : tr('pending_changed')}</p>;
  return null;
}

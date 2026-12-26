// "Save as template" dialog: a name is required and must be free (checked while typing, and again by the
// database when saving), a scope (only me / my company / the whole application) and the dates rule.
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { KIND_LABEL } from '../lib/templates.jsx';
import { dmy } from '../lib/format.jsx';

export default function SaveTemplate({ req, existing, info, company, onClose, onSaved }) {
  const canUpdate = !!existing?.canEdit && existing.kind === req.kind && existing.reportId === req.reportId && (req.kind !== 'SECTION' || existing.sectionId === req.sectionId);
  const [mode, setMode] = useState(canUpdate ? 'update' : 'new');
  const [name, setName] = useState(canUpdate ? existing.name : '');
  const [scope, setScope] = useState(canUpdate ? existing.scope : 'USER');
  const [dates, setDates] = useState(canUpdate ? existing.def.dates || 'today' : 'today');
  const [chk, setChk] = useState({ state: 'empty' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const box = useRef(null), input = useRef(null);
  const id = mode === 'update' ? existing.id : null;

  useEffect(() => { input.current?.focus(); const k = (e) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { if (mode === 'new' && canUpdate && name === existing.name) setName(''); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // live check: the name is free for this scope (same rule as the database)
  useEffect(() => {
    if (!info.ready) { setChk({ state: 'bad', reason: info.message || 'Templates are not installed.' }); return undefined; }
    const n = name.trim().replace(/\s+/g, ' ');
    if (!n) { setChk({ state: 'empty' }); return undefined; }
    if (n.length < 3) { setChk({ state: 'bad', reason: 'At least 3 characters.' }); return undefined; }
    setChk({ state: 'checking' });
    const ac = new AbortController();
    const t = setTimeout(() => api.checkTemplateName(n, scope, id, ac.signal).then((r) => setChk(r.ok ? { state: 'ok' } : { state: 'bad', reason: r.reason }), (e) => { if (e.name !== 'AbortError') setChk({ state: 'bad', reason: e.message }); }), 300);
    return () => { clearTimeout(t); ac.abort(); };
  }, [name, scope, id, info.ready, info.message]);

  const hasDates = Object.keys(req.dateValues || {}).length > 0;
  const save = async (e) => {
    e.preventDefault();
    if (chk.state !== 'ok') { input.current?.focus(); return; }
    setBusy(true); setErr('');
    try {
      const filters = { ...req.def.filters, ...(dates === 'fixed' ? req.dateValues : {}) };
      const t = await api.saveTemplate({ id, rowVer: id ? existing.rowVer : undefined, name, scope, kind: req.kind, reportId: req.reportId, sectionId: req.sectionId, def: { ...req.def, filters, dates } });
      onSaved(t);
    } catch (x) {
      setErr(x.message);
      if (x.code === 'NAME_TAKEN') setChk({ state: 'bad', reason: x.message });
      setBusy(false);
    }
  };

  const what = req.kind === 'SECTION' ? `the section “${req.def.title}”` : req.kind === 'VIEW' ? 'this view' : 'this report with the sections that are open';
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" role="dialog" aria-modal="true" aria-labelledby="st-h" ref={box} onSubmit={save}>
        <h2 id="st-h">Save {KIND_LABEL[req.kind]} as template</h2>
        {!info.ready && <p className="note sec-err" role="alert"><b>Templates cannot be saved yet.</b> {info.message}</p>}
        <p className="note">Saves {what}: fields, layout and filters, never the figures. Opening it later runs live data.</p>
        {canUpdate && (
          <fieldset className="st-mode"><legend>Save</legend>
            <label><input type="radio" name="mode" checked={mode === 'update'} onChange={() => setMode('update')} /> Update “{existing.name}”</label>
            <label><input type="radio" name="mode" checked={mode === 'new'} onChange={() => setMode('new')} /> Save as a new template</label>
          </fieldset>
        )}
        <label className="st-name">Template name <span className="note">(required, unique)</span>
          <input ref={input} type="text" value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} aria-invalid={chk.state === 'bad' || undefined} aria-describedby="st-chk" autoComplete="off" />
        </label>
        <p id="st-chk" className={'st-chk ' + chk.state} role="status">
          {chk.state === 'ok' ? '✓ This name is free.' : chk.state === 'checking' ? 'Checking the name…' : chk.state === 'bad' ? '✗ ' + chk.reason : '3 to 80 characters. No two templates you can see may share a name.'}
        </p>
        <fieldset><legend>Who can open it</legend>
          <label><input type="radio" name="scope" checked={scope === 'USER'} onChange={() => setScope('USER')} /> Only me</label>
          <label className={info.canCompany ? '' : 'off'}><input type="radio" name="scope" disabled={!info.canCompany} checked={scope === 'COMPANY'} onChange={() => setScope('COMPANY')} /> <span>Everyone in {company || 'this company'}{!info.canCompany && <span className="note"> (company admins only)</span>}</span></label>
          <label className={info.canApp ? '' : 'off'}><input type="radio" name="scope" disabled={!info.canApp} checked={scope === 'APP'} onChange={() => setScope('APP')} /> <span>Every company (whole application){!info.canApp && <span className="note"> (application admins only)</span>}</span></label>
        </fieldset>
        {hasDates && (
          <fieldset><legend>Dates when opened</legend>
            <label><input type="radio" name="dates" checked={dates === 'today'} onChange={() => setDates('today')} /> The usual default (today)</label>
            <label><input type="radio" name="dates" checked={dates === 'fixed'} onChange={() => setDates('fixed')} /> <span>Keep these dates: {Object.values(req.dateValues).map(dmy).join(' to ')}</span></label>
          </fieldset>
        )}
        {err && <p className="note sec-err" role="alert">{err}</p>}
        <div className="st-btns">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="pri" disabled={busy || chk.state !== 'ok'}>{busy ? 'Saving…' : mode === 'update' ? 'Update template' : 'Save template'}</button>
        </div>
      </form>
    </div>
  );
}

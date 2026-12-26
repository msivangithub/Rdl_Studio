// "Columns" chooser for every section table: show / hide and reorder the columns of one section.
// The page keeps the choice per section ({ sectionId: [column keys in order] }), remembers it in this browser,
// and section / report templates save it (def.columns), so a template opens with the same columns.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { tr } from './i18n.js';
import { useDevMode } from './mode.js';

export const ColumnsContext = createContext(null);      // { cols, setCols(sectionId, keys|null) }
export const SectionIdContext = createContext('');      // set by LazySection

/** page level: the column choice of every section, from the template, else this browser, else all */
export function usePageColumns(reportId, template) {
  const LS = 'rdl.cols.' + reportId;
  const [cols, setAll] = useState(() => {
    if (template?.def?.columns) return template.def.columns;
    if (template) return {};
    try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; }
  });
  const setCols = useCallback((id, keys) => setAll((p) => {
    const n = { ...p };
    if (keys) n[id] = keys; else delete n[id];
    if (!template) localStorage.setItem(LS, JSON.stringify(n));
    return n;
  }), [LS, template]);
  return useMemo(() => ({ cols, setCols }), [cols, setCols]);
}

/**
 * table level: all = [{ key, label }] in the table's own order.
 * Returns the columns to draw (in the chosen order) and the "Columns" button.
 */
export function useColumns(all) {
  const ctx = useContext(ColumnsContext), id = useContext(SectionIdContext);
  const saved = ctx && id ? ctx.cols[id] : null;
  const byKey = useMemo(() => new Map(all.map((c) => [c.key, c])), [all]);
  const shown = useMemo(() => {
    if (!saved) return all;
    const s = saved.map((k) => byKey.get(k)).filter(Boolean);
    return s.length ? s : all;
  }, [saved, all, byKey]);
  const [dev] = useDevMode(); // report mode: no Columns chooser (the saved choice still applies)
  const picker = dev && ctx && id ? <ColumnPicker all={all} shown={shown} set={(keys) => ctx.setCols(id, keys)} /> : null;
  return { shown, picker };
}

function ColumnPicker({ all, shown, set }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('mousedown', off); addEventListener('keydown', esc);
    return () => { removeEventListener('mousedown', off); removeEventListener('keydown', esc); };
  }, [open]);
  // list = the shown columns in their order, then the hidden ones
  const on = new Set(shown.map((c) => c.key));
  const list = [...shown, ...all.filter((c) => !on.has(c.key))];
  const keys = shown.map((c) => c.key);
  const save = (k) => set(k.length === all.length && k.every((x, i) => x === all[i].key) ? null : k);
  const flip = (k) => { if (on.has(k)) { if (keys.length > 1) save(keys.filter((x) => x !== k)); } else save([...keys, k]); };
  const move = (k, d) => { const i = keys.indexOf(k), j = i + d; if (i < 0 || j < 0 || j >= keys.length) return; const n = [...keys]; [n[i], n[j]] = [n[j], n[i]]; save(n); };
  return (
    <div className="colpick" ref={box}>
      <button type="button" className="linkish" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{tr('columns', 'Columns')} ({shown.length}/{all.length})</button>
      {open && (
        <div className="colpick-pop" role="dialog" aria-label="Choose columns">
          <p className="note">Tick the columns to show; ↑ ↓ change the order.</p>
          <ul>
            {list.map((c) => {
              const i = keys.indexOf(c.key);
              return (
                <li key={c.key} className={i < 0 ? 'off' : ''}>
                  <label><input type="checkbox" checked={i >= 0} disabled={i >= 0 && keys.length === 1} onChange={() => flip(c.key)} /> {c.label}</label>
                  {i >= 0 && <>
                    <button type="button" aria-label={`Move ${c.label} left`} disabled={i === 0} onClick={() => move(c.key, -1)}>↑</button>
                    <button type="button" aria-label={`Move ${c.label} right`} disabled={i === keys.length - 1} onClick={() => move(c.key, 1)}>↓</button>
                  </>}
                </li>
              );
            })}
          </ul>
          <p className="colpick-btns"><button type="button" onClick={() => set(null)}>Show all</button><button type="button" className="pri" onClick={() => setOpen(false)}>Done</button></p>
        </div>
      )}
    </div>
  );
}

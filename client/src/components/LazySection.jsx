// A collapsible section that runs its own query only when it scrolls into view (and is open).
// While it loads it shows grey placeholder rows; if the query fails it says so with "Try again".
import React, { useEffect, useRef, useState } from 'react';
import Collapsible from './Collapsible.jsx';
import { useSection } from '../lib/useSection.js';
import { api } from '../lib/api.js';
import { useProgress } from '../lib/progress.js';
import { useTemplates } from '../lib/templates.jsx';
import { SectionIdContext } from '../lib/columns.jsx';
import ExportMenu from './ExportMenu.jsx';
import { sectionDoc } from '../lib/exportDoc.js';
import { designNow } from './RdlLayout.jsx';
import { tr } from '../lib/i18n.js';

export function Skeleton({ rows = 5, waited, phase }) {
  return (
    <div className="skel" role="status">
      <span className="note">{waited ? `Running now: loading the report data… ${waited} s (runs once, then every section is instant)` : phase === 'running' ? 'Running now…' : 'Waiting: runs after the sections above'}</span>
      {Array.from({ length: rows }, (_, i) => <i key={i} style={{ width: 100 - (i % 3) * 12 + '%' }} />)}
    </div>
  );
}

export function SectionError({ error, retry }) {
  return <p className="note sec-err" role="alert"><b>Could not load this section:</b> {error} <button type="button" onClick={retry}>Try again</button></p>;
}

/** Becomes true once the element is near the viewport, and stays true. */
export function useNearView(ref) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen, ref]);
  return seen;
}

export default function LazySection({ id, section = id, title, open, onToggle, as, skeletonRows, children }) {
  const ref = useRef(null);
  const near = useNearView(ref);
  const { prefs } = useProgress(); // "load all": every open section runs top-down without waiting for the scroll
  const s = useSection(section, (near || prefs.loadAll) && open, { title: typeof title === 'string' ? title : section, el: ref });
  const { openSave, template } = useTemplates();
  return (
    <Collapsible id={id} title={title} open={open} onToggle={onToggle} as={as} innerRef={ref} busy={s.status === 'loading'}>
      {s.status === 'done' ? <SectionIdContext.Provider value={id}>{Array.isArray(s.data?.rows) && !s.data.rows.length && <p className="note">No rows for these filters (see the note under the headline figures).</p>}{children(s.data)}</SectionIdContext.Provider> : s.status === 'error' ? <SectionError error={s.error} retry={s.retry} /> : <Skeleton rows={skeletonRows} waited={s.waited} phase={s.phase} />}
      {s.status !== 'idle' && (api.canSeeSql || s.status === 'done') && (
        <div className="sec-foot">
          {api.canSeeSql && <ShowSql sqlOf={s.sqlOf} />}
          {s.status === 'done' && <ExportMenu getDoc={() => { const name = document.querySelector('.band.top h1')?.innerText || ''; return { ...sectionDoc(ref.current, name), ...(id === 'layout' ? { design: designNow(name) } : {}) }; }} />}
          {openSave && s.status === 'done' && !(template?.kind === 'SECTION') && <button type="button" className="linkish" onClick={() => openSave({ kind: 'SECTION', sectionId: id, def: { title: typeof title === 'string' ? title : id } })}>{tr('save_template', 'Save section as template')}</button>}
        </div>
      )}
    </Collapsible>
  );
}

/** "SQL" link under a section: the exact query (and parameter values) this section runs for the current filters. */
export function ShowSql({ sqlOf }) {
  const [q, setQ] = useState(null);
  if (!sqlOf) return null;
  const load = () => (q ? setQ(null) : sqlOf().then(setQ, (e) => setQ({ error: e.message })));
  const copy = () => navigator.clipboard?.writeText(q.command ? `-- @__cmd (the RDL dataset query)\n${q.command}\n\n-- section\n${q.sql}` : q.sql);
  return (
    <div className="showsql">
      <button type="button" className="linkish" onClick={load}>{q ? 'Hide SQL' : 'SQL'}</button>
      {q && (q.error ? <p className="note">{q.error}</p> : (
        <div className="sqlbox">
          {q.shared && <p className="note">{q.shared}</p>}
          <p className="note">Mode: {q.mode}{q.erpDate ? ` · ERP dates: ${q.erpDate.mode}${q.erpDate.how ? ` (${q.erpDate.how})` : ''}` : ''} · Parameters: {Object.entries(q.params).map(([k, v]) => `@${k} = ${v}`).join(', ') || 'none'} <button type="button" className="linkish" onClick={copy}>Copy</button></p>
          <pre>{q.sql}</pre>
          {q.command && <details><summary className="note">@__cmd: the report's own dataset query ({q.command.split('\n').length} lines)</summary><pre>{q.command}</pre></details>}
        </div>
      ))}
    </div>
  );
}

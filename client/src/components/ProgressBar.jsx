// Sticky bar while a report runs: "Section 5 of 25: Brand sales performance", a fill bar, what is shown,
// what waits, and Follow (keeps the running section on screen). Disappears a few seconds after all are shown.
import React, { useEffect, useState } from 'react';
import { useProgress, setFollow, setLoadAll } from '../lib/progress.js';

const ICON = { done: '✓', running: '●', queued: '○', idle: '○', error: '✕' };

export default function ProgressBar() {
  const { items, prefs } = useProgress();
  const [open, setOpen] = useState(false);
  const [hideAt, setHideAt] = useState(0);
  const [, tick] = useState(0);
  const active = items.filter((x) => x.status !== 'idle' || prefs.loadAll);
  const total = active.length;
  const done = active.filter((x) => x.status === 'done').length;
  const failed = active.filter((x) => x.status === 'error').length;
  const running = active.filter((x) => x.status === 'running');
  const busy = active.some((x) => x.status !== 'done' && x.status !== 'error');
  useEffect(() => { if (!busy && total) { const t = setTimeout(() => setHideAt(Date.now()), 4000); return () => clearTimeout(t); } setHideAt(0); return undefined; }, [busy, total]);
  useEffect(() => { if (!busy) return undefined; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [busy]);
  if (!total || (hideAt && !busy && !open)) return null;

  const cur = running.reduce((a, x) => (!a || (x.startedAt || 0) > (a.startedAt || 0) ? x : a), null); // the one the page follows
  const pos = cur ? active.indexOf(cur) + 1 : done;
  const secs = cur ? Math.round((Date.now() - (cur.startedAt || Date.now())) / 1000) : 0;
  const goto = (it) => { setFollow(false); it.el ? it.el.scrollIntoView({ behavior: 'smooth', block: 'start' }) : scrollTo({ top: 0, behavior: 'smooth' }); };
  return (
    <div className={'progress' + (busy ? ' busy' : ' fin')} role="status" aria-live="polite">
      <div className="progress-fill" style={{ width: `${Math.round(((done + failed) / total) * 100)}%` }} />
      <div className="progress-row">
        <button type="button" className="progress-text" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {busy
            ? <>Section <b>{cur ? pos : Math.min(done + 1, total)} of {total}</b>: {cur ? <b>{cur.title}</b> : 'waiting for the filters'}{cur ? ` · running ${secs} s` : ''}{cur?.waited ? ' (report data loading)' : ''} · {done} shown</>
            : <>{failed ? `${done} of ${total} sections shown, ${failed} failed` : `All ${total} sections shown`}</>}
        </button>
        {busy && (prefs.follow
          ? <button type="button" className="progress-btn" onClick={() => setFollow(false)} title="Stop moving the page to the running section">Following</button>
          : <button type="button" className="progress-btn on" onClick={() => setFollow(true)} title="Move the page to the running section">Follow</button>)}
        <button type="button" className="progress-btn" onClick={() => setOpen((o) => !o)}>{open ? 'Hide' : 'Details'}</button>
      </div>
      {open && (
        <div className="progress-list">
          <label className="note"><input type="checkbox" checked={prefs.loadAll} onChange={(e) => setLoadAll(e.target.checked)} /> Run every section at once, top to bottom (off: each runs when you scroll to it)</label>
          <ol>
            {active.map((it) => (
              <li key={it.id} className={'st-' + it.status}>
                <button type="button" onClick={() => goto(it)}>
                  <span aria-hidden="true">{ICON[it.status]}</span> {it.title}
                  <span className="note"> {it.status === 'done' ? `shown${it.ms != null ? ` · ${(it.ms / 1000).toFixed(1)} s` : ''}` : it.status === 'running' ? 'running now' : it.status === 'error' ? 'failed' : it.status === 'queued' ? 'next' : 'when scrolled to'}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

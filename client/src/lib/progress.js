// Page-wide progress of a report: which section is running now, which are shown, which wait.
// Every useSection() reports here; <ProgressBar> shows it and keeps the running section on screen.
import { useSyncExternalStore } from 'react';

const items = new Map(); // section id -> { id, title, status, waited, el, refs, seq }
const subs = new Set();
let seq = 0, version = 0;
const LS = 'rdl.loadAll';
export const prefs = { follow: true, loadAll: localStorage.getItem(LS) !== '0' };

const emit = () => { version++; for (const f of subs) f(); };
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

export function attach(id, title) {
  let it = items.get(id);
  if (!it) items.set(id, (it = { id, title: title || id, status: 'idle', refs: 0, seq: seq++ }));
  if (title) it.title = title;
  it.refs++;
  emit();
  return () => { if (--it.refs <= 0) { items.delete(id); emit(); } };
}
export function setEl(id, el) { const it = items.get(id); if (it && el) it.el = el; }
export function update(id, patch) {
  const it = items.get(id);
  if (!it) return;
  const was = it.status;
  Object.assign(it, patch);
  if (patch.status === 'running' && was !== 'running') { it.startedAt = Date.now(); followTo(it); }
  if (patch.status === 'error' && was !== 'error') stopFollowing();
  emit();
}
export function setFollow(on) { prefs.follow = on; if (on) { const r = list().find((x) => x.status === 'running'); if (r) followTo(r, true); } emit(); }
export function setLoadAll(on) { prefs.loadAll = on; localStorage.setItem(LS, on ? '1' : '0'); emit(); }

/** sections in page order (the ones without an element, the headline, first) */
export function list() {
  return [...items.values()].sort((a, b) => {
    if (a.el && b.el && a.el !== b.el) return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    if (!a.el !== !b.el) return a.el ? 1 : -1;
    return a.seq - b.seq;
  });
}

let auto = false; // our own scrolling, so it is not mistaken for the user's
let lastMove = 0;
// Follow calmly: only a section still running after 600 ms is worth moving to (fast or empty sections are
// skipped), and the page moves at most once every 1.5 s.
function followTo(it, now) {
  if (!prefs.follow || !it.el) return;
  const run = () => {
    if (!prefs.follow || it.status !== 'running' || !document.contains(it.el)) return;
    if (!now && Date.now() - lastMove < 1500) return;
    const r = it.el.getBoundingClientRect();
    if (r.top >= 60 && r.top < innerHeight * 0.6) return; // already in view
    auto = true; lastMove = Date.now();
    it.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => { auto = false; }, 900);
  };
  now ? run() : setTimeout(run, 600);
}

/** a section failed, or the report has no data for the filters: following would only jump around */
export function stopFollowing() { if (prefs.follow) { prefs.follow = false; emit(); } }

// the user scrolling by hand stops following (the bar offers "Follow" again)
for (const ev of ['wheel', 'touchmove', 'keydown']) {
  addEventListener(ev, (e) => {
    if (auto || !prefs.follow) return;
    if (ev === 'keydown' && !['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) return;
    if (list().some((x) => x.status === 'running' || x.status === 'queued')) { prefs.follow = false; emit(); }
  }, { passive: true });
}

export function useProgress() {
  useSyncExternalStore(subscribe, () => version);
  return { items: list(), prefs };
}

/** after the user changes the filters: stay on the headline summary (sections still load; "Follow" brings the bar back) */
export function showSummary() {
  const el = document.getElementById('summary');
  prefs.follow = false; emit();
  if (!el) return;
  // jump (not smooth: sections below re-render while it moves and can cut a smooth scroll short), then check again
  const go = () => { auto = true; el.scrollIntoView({ block: 'start' }); setTimeout(() => { auto = false; }, 200); };
  go();
  for (const ms of [300, 900]) setTimeout(() => { if (!prefs.follow && Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop || 0)) > 40 && scrollY > 0 && document.contains(el)) go(); }, ms);
}

// Loads one section once it is wanted (scrolled near and open). New filters -> fresh load (the old request
// is cancelled, and the server cancels its SQL query). Collapsing a section does not cancel its load.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { enqueue } from './queue.js';
import { useReport } from './report.jsx';
import * as progress from './progress.js';

/** meta: { title, el } for the progress bar (title of the section, its element to scroll to) */
export function useSection(id, wanted, meta = {}) {
  const { report, params, key, local, localSection } = useReport();
  const [armed, setArmed] = useState(null); // the filter key this section has been asked to load for
  const [st, setSt] = useState({ status: 'idle', key: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => progress.attach(id, meta.title), [id, meta.title]);
  useEffect(() => { progress.setEl(id, meta.el?.current); });
  useEffect(() => { if (wanted && key) setArmed(key); }, [wanted, key]);

  const localData = useMemo(() => (local ? localSection(id, local) : null), [local, localSection, id]);

  useEffect(() => {
    if (local || !key || armed !== key) return;
    const ac = new AbortController();
    setSt({ status: 'loading', key });
    progress.update(id, { status: 'queued', waited: 0 });
    enqueue(() => {
      progress.update(id, { status: 'running' });
      setSt((x) => (x.key === key && x.status === 'loading' ? { ...x, phase: 'running' } : x));
      return api.section(report, id, params, ac.signal, (sec) => { setSt({ status: 'loading', key, waited: sec, phase: 'running' }); progress.update(id, { waited: sec }); });
    }, ac.signal)
      .then((r) => { setSt({ status: 'done', key, data: r.data, ms: r.ms, cached: r.cached, datasetMs: r.datasetMs }); progress.update(id, { status: 'done', ms: r.ms }); })
      .catch((e) => { if (e.name !== 'AbortError') { setSt({ status: 'error', key, error: e.message }); progress.update(id, { status: 'error' }); } });
    return () => { ac.abort(); progress.update(id, { status: 'idle' }); };
  // params is described by key
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, id, key, armed, attempt, local]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (local) return { status: 'done', data: localData, retry };
  const sqlOf = () => api.sectionSql(report, id, params);
  if (st.key !== key) return { status: wanted || armed === key ? 'loading' : 'idle', retry, sqlOf };
  return { ...st, retry, sqlOf };
}

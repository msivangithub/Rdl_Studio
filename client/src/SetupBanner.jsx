// Shows the tenant's pre-run while it runs ("Preparing fast reports 1 of 5"). Reports work meanwhile (live).
import React, { useEffect, useState } from 'react';
import { api } from './lib/api.js';

export default function SetupBanner({ tenant }) {
  const [st, setSt] = useState(null);
  useEffect(() => {
    let stop = false, t;
    const poll = () => api.setup().then((s) => { if (stop) return; setSt(s); if (s.state === 'running') t = setTimeout(poll, 3000); }).catch(() => {});
    poll();
    return () => { stop = true; clearTimeout(t); };
  }, [tenant]);
  if (!st || st.state === 'idle' || (st.state === 'done' && !st.items?.some((i) => i.status === 'ready'))) return null;
  if (st.state === 'running') return <div className="setup run" role="status">Preparing fast reports for {tenant}: {st.done} of {st.total || '…'}. Reports already work meanwhile.</div>;
  if (st.state === 'failed') return <div className="setup bad" role="status">Fast reports could not be prepared: {st.error} Reports still work, live.</div>;
  const bad = st.items.filter((i) => i.status === 'failed');
  if (bad.length) return <div className="setup bad" role="status">{bad.length} report{bad.length > 1 ? 's' : ''} could not be prepared ({bad.map((b) => b.title).join(', ')}). They still work, live.</div>;
  return null;
}

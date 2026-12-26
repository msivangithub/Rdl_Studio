// Developer index: every converted RDL with the SQL files generated for it and what each one does.
import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

export default function SqlIndex() {
  const [list, setList] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { api.index().then(setList, (e) => setErr(e.message)); }, []);
  const ql = q.trim().toLowerCase();
  const shown = (list || []).filter((r) => !ql || r.title.toLowerCase().includes(ql) || r.source.toLowerCase().includes(ql) || r.files.some((f) => f.name.toLowerCase().includes(ql)));
  return (
    <div className="band top">
      <h1>SQL files index</h1>
      <p className="note">Every converted RDL and the files generated for it. Order of work: <b>Check (SSMS)</b> first (00_tally_check.sql), then the <b>DBA install</b> pack if the report needs to be instant. Each report folder on the server also has the same list as FILES.md, and <a href="/api/studio/INDEX.md">INDEX.md</a> covers all of them.</p>
      <div className="filters"><label>Search report, RDL or file<input type="search" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
      {err && <p className="note sec-err">{err}</p>}
      {!list && !err && <p className="note">Loading…</p>}
      {list && !list.length && <p className="note">No converted reports yet. Open RDL Studio and press “Save as report”.</p>}
      {shown.map((r) => (
        <section key={r.id} className="idx">
          <h2><a href={'#/' + r.id}>{r.title}</a> <span className="note">{r.source} · saved {r.savedAt.slice(0, 10)} · {r.dims.length} dimensions · {r.measures.length} measures</span></h2>
          <p><a href={api.zipUrl(r.id)}>Download all {r.files.length} files (zip)</a> · <a href={api.fileUrl(r.id, 'FILES.md')} target="_blank" rel="noreferrer">FILES.md</a></p>
          <div className="scroll">
            <table className="left">
              <thead><tr><th>File</th><th>Use</th><th>Run on</th><th>What it does</th><th>Size</th></tr></thead>
              <tbody>{r.files.map((f) => (
                <tr key={f.name}><td><a href={api.fileUrl(r.id, f.name)} target="_blank" rel="noreferrer">{f.name}</a></td><td>{f.kind}</td><td>{f.where}</td><td className="wrap">{f.what}</td><td>{(f.size / 1024).toFixed(1)} KB</td></tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

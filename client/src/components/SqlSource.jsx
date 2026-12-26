// "SQL files" panel (v2.7.1): every piece of SQL behind a report, read-only, in report and developer mode.
// Left: a tree (RDL datasets, section SQL, SQL pack, source RDL, procedures / functions the SQL calls).
// Right: the text with light highlighting, Copy and Download.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { tr } from '../lib/i18n.js';

const KB = (n) => `${(n / 1024).toFixed(1)} KB`;
const HL_MAX = 250 * 1024; // bigger texts are shown plain (highlighting a 900 KB RDL would freeze the page)

const SQL_KW = new Set(('select from where and or not in is null as on join inner left right full outer cross apply group by order having union all distinct top ' +
  'insert into values update set delete create alter drop table view procedure proc function returns return begin end if else while declare exec execute ' +
  'case when then cast convert with nolock exists between like isnull coalesce sum count min max avg over partition row_number go use grant to ' +
  'primary key index clustered nonclustered default identity int bigint nvarchar varchar char nchar date datetime decimal numeric bit float money ' +
  'tinyint smallint print raiserror try catch transaction commit rollback truncate merge output asc desc schema temp').split(' '));

function hlSql(text) {
  const out = [];
  const re = /(--[^\n]*|\/\*[\s\S]*?\*\/)|(N?'(?:[^']|'')*')|(@@?\w+)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const [t] = m;
    if (m[1]) out.push(<span key={i++} className="hl-c">{t}</span>);
    else if (m[2]) out.push(<span key={i++} className="hl-s">{t}</span>);
    else if (m[3]) out.push(<span key={i++} className="hl-v">{t}</span>);
    else if (m[4]) out.push(<span key={i++} className="hl-n">{t}</span>);
    else if (SQL_KW.has(t.toLowerCase())) out.push(<span key={i++} className="hl-k">{t}</span>);
    else out.push(t);
    last = re.lastIndex;
  }
  out.push(text.slice(last));
  return out;
}

function hlXml(text) {
  const out = [];
  const re = /(<!--[\s\S]*?-->)|(<\/?[\w:.-]+)|("[^"]*")|(\/?>)/g;
  let last = 0, m, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<span key={i++} className={m[1] ? 'hl-c' : m[3] ? 'hl-s' : 'hl-k'}>{m[0]}</span>);
    last = re.lastIndex;
  }
  out.push(text.slice(last));
  return out;
}

const langOf = (name) => (/\.(rdl|xml)$/i.test(name) ? 'xml' : /\.sql$|^ds:|^obj:/i.test(name) ? 'sql' : 'text');

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* old browser */ }
    ta.remove(); return ok;
  }
}

export default function SqlSource({ id, title, onClose }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState(null); // item key
  const [body, setBody] = useState({ status: 'idle' });
  const [copied, setCopied] = useState('');
  const closeRef = useRef(null);

  useEffect(() => { api.source(id).then(setSrc, (e) => setErr(e.message)); }, [id]);
  useEffect(() => { closeRef.current?.focus(); const k = (e) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);

  // the tree: [{ group, hint, items: [{ key, label, sub, get() }] }]
  const tree = useMemo(() => {
    if (!src) return [];
    const files = src.files || [];
    const file = (f) => ({ key: 'f:' + f.name, label: f.name.split('/').pop(), sub: `${KB(f.size)}${f.what ? ' · ' + f.what : ''}`, name: f.name, download: api.fileUrl(src.id, f.name, true), get: () => api.fileText(src.id, f.name) });
    const g = [];
    g.push({ group: 'Datasets (from the RDL)', hint: 'The SQL of every RDL dataset, exactly as written in the RDL.',
      items: [
        ...src.datasets.map((d) => ({ key: 'ds:' + d.name, label: d.name, sub: `${d.commandType !== 'Text' ? d.commandType + ' · ' : ''}${d.use}${d.params?.length ? ' · ' + d.params.join(', ') : ''}`, name: d.name + '.sql', get: async () => (d.commandType === 'StoredProcedure' ? `-- Stored procedure dataset: the RDL calls\nEXEC ${d.sql}` : d.sql) })),
        ...(src.runs ? [{ key: 'ds:runs', label: src.runs.name + ' (as the app runs it)', sub: 'Changed in Report Designer: this is the query the app runs now', name: src.runs.name + '.app.sql', get: async () => src.runs.sql }] : []),
      ] });
    const sec = files.filter((f) => f.name.startsWith('sections/'));
    if (sec.length) g.push({ group: 'Sections (SSMS)', hint: 'The exact SQL each section of this page runs. Open in SSMS on the ERP database; 00_tally_check.sql shows PASS / CHECK.', items: sec.map(file) });
    const pack = files.filter((f) => f.name.startsWith('sql/') && /\.sql$/i.test(f.name));
    if (pack.length) g.push({ group: 'SQL pack (DBA)', hint: 'Grants, micro tables and procedures, SQL Agent job, validation.', items: pack.map(file) });
    if (src.objects?.length) g.push({ group: 'Procedures and functions', hint: 'Database objects the SQL above calls. Read live from this company\'s database.',
      items: src.objects.map((o) => ({ key: 'obj:' + o.name, label: o.name, sub: o.how, name: o.name.replace(/\W+/g, '_') + '.sql', get: async () => { const r = await api.sourceObject(src.id, o.name); return r.sql ? r.sql : `-- ${o.name}${r.kind ? ' (' + r.kind + ')' : ''}\n-- ${r.note}`; } })) });
    if (src.rdl) g.push({ group: 'Source RDL', hint: src.rdl.from === 'db' ? 'From the report definitions table (RC26masterDB).' : 'The RDL file as it was converted.',
      items: [{ key: 'rdl', label: src.rdl.name, sub: KB(src.rdl.size), name: src.rdl.name, download: api.sourceRdlUrl(src.id, true), get: () => api.sourceRdl(src.id) }] });
    const other = files.filter((f) => !f.name.startsWith('sections/') && !(f.name.startsWith('sql/') && /\.sql$/i.test(f.name)) && !/^source\.(rdl|sql)$/.test(f.name));
    if (other.length) g.push({ group: 'Definition and docs', hint: 'What the app reads, the Studio model, notes.', items: other.map(file) });
    return g;
  }, [src]);

  const items = useMemo(() => tree.flatMap((g) => g.items), [tree]);
  const item = items.find((x) => x.key === sel) || null;
  useEffect(() => { if (!sel && items.length) setSel(items[0].key); }, [items, sel]);
  useEffect(() => {
    if (!item) return undefined;
    let live = true;
    setBody({ status: 'loading' }); setCopied('');
    item.get().then((t) => live && setBody({ status: 'done', text: String(t ?? '') }), (e) => live && setBody({ status: 'error', error: e.message }));
    return () => { live = false; };
  }, [item]);

  const blobUrl = useMemo(() => (body.status === 'done' && item && !item.download ? URL.createObjectURL(new Blob([body.text], { type: 'text/plain' })) : null), [body, item]);
  useEffect(() => () => { if (blobUrl) URL.revokeObjectURL(blobUrl); }, [blobUrl]);
  const lang = item ? langOf(item.key.startsWith('f:') || item.key === 'rdl' ? item.name : item.key) : 'text';
  const code = body.status === 'done' ? (body.text.length > HL_MAX || lang === 'text' ? body.text : lang === 'xml' ? hlXml(body.text) : hlSql(body.text)) : null;

  return (
    <div className="src-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="src-panel" role="dialog" aria-modal="true" aria-label={`SQL files of ${title}`}>
        <header className="src-head">
          <h2>{tr('sql_files', 'SQL files')} · {title}</h2>
          <span className="note">Read-only. {src?.source ? `Converted from ${src.source}.` : ''}</span>
          {src && <a className="btnlink" href={api.zipUrl(src.id)}>Download all (zip)</a>}
          <button ref={closeRef} type="button" className="src-x" aria-label="Close" onClick={onClose}>✕</button>
        </header>
        {err && <p className="note sec-err" role="alert">{err}</p>}
        {!src && !err && <p className="note">{tr('loading', 'Loading…')}</p>}
        {src && (
          <div className="src-body">
            <nav className="src-tree" aria-label="Files">
              {tree.map((g) => (
                <div key={g.group} className="src-group">
                  <h3 title={g.hint}>{g.group} <span className="note">{g.items.length}</span></h3>
                  <ul>{g.items.map((x) => (
                    <li key={x.key}><button type="button" aria-current={x.key === sel ? 'true' : undefined} className={x.key === sel ? 'on' : ''} onClick={() => setSel(x.key)} title={x.sub}>
                      <span className="src-name">{x.label}</span><small>{x.sub}</small></button></li>))}</ul>
                </div>
              ))}
            </nav>
            <div className="src-view">
              {item && <div className="src-bar">
                <b>{item.label}</b>
                {body.status === 'done' && <span className="note">{body.text.split('\n').length.toLocaleString('en-IN')} lines</span>}
                <span className="src-sp" />
                <button type="button" disabled={body.status !== 'done'} onClick={async () => setCopied((await copyText(body.text)) ? 'Copied' : 'Copy failed: select the text and press Ctrl+C')}>{copied || 'Copy'}</button>
                {item.download
                  ? <a className="btnlink" href={item.download}>Download</a>
                  : blobUrl && <a className="btnlink" download={item.name} href={blobUrl}>Download</a>}
              </div>}
              {item && <p className="note src-sub">{tree.find((g) => g.items.includes(item))?.hint} {item.sub}</p>}
              {body.status === 'loading' && <p className="note">{tr('loading', 'Loading…')}</p>}
              {body.status === 'error' && <p className="note sec-err" role="alert">{body.error}</p>}
              {body.status === 'done' && <pre className={'src-code lang-' + lang} tabIndex={0}><code>{code || '(empty)'}</code></pre>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

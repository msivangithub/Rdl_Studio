// "Export" on every report, section and view: CSV, Excel, PDF, HTML, or send it as an email attachment.
// getDoc() reads what is on screen at the moment of the click (see lib/exportDoc.js).
import React, { useEffect, useRef, useState } from 'react';
import { tr } from '../lib/i18n.js';

const FMT = [['xlsx', 'Excel'], ['pdf', 'PDF'], ['csv', 'CSV'], ['html', 'HTML']];
let cfg = null;
const config = () => (cfg ||= fetch('/api/export/config', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { email: false })).catch(() => ({ email: false })));

async function call(url, body) {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) { let m = `Export failed (${r.status})`; try { m = (await r.json()).error || m; } catch { /* not json */ } throw new Error(m); }
  return r;
}
const safe = (s) => String(s || 'report').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'report';

export default function ExportMenu({ getDoc, label, fileName }) {
  label = label || tr('export', 'Export');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [mail, setMail] = useState(null);
  const [canMail, setCanMail] = useState(false);
  const det = useRef(null);
  useEffect(() => { config().then((c) => setCanMail(!!c.email)); }, []);

  const docNow = () => {
    const doc = getDoc();
    if (!doc || !doc.blocks?.length) throw new Error('Nothing on screen to export yet: run the report first.');
    return doc;
  };
  const save = async (format) => {
    setErr(''); setBusy(format); det.current?.removeAttribute('open');
    try {
      const doc = docNow();
      const r = await call('/api/export', { format, fileName: safe(fileName || doc.title), doc });
      const url = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement('a'), { href: url, download: `${safe(fileName || doc.title)}.${format}` });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  const openMail = () => {
    det.current?.removeAttribute('open'); setErr('');
    try { const doc = docNow(); setMail({ doc, to: '', cc: '', subject: doc.title, message: '', format: 'pdf', state: '' }); } catch (e) { setErr(e.message); }
  };
  const send = async (e) => {
    e.preventDefault();
    setMail((m) => ({ ...m, state: 'sending', error: '' }));
    try {
      const r = await (await call('/api/export/email', { format: mail.format, fileName: safe(fileName || mail.doc.title), doc: mail.doc, to: mail.to, cc: mail.cc, subject: mail.subject, message: mail.message })).json();
      setMail((m) => ({ ...m, state: 'sent', sentTo: [...r.to, ...(r.cc || [])].join(', ') }));
    } catch (x) { setMail((m) => ({ ...m, state: '', error: x.message })); }
  };

  return (
    <span className="exp">
      <details ref={det}>
        <summary className="linkish">{busy ? `Exporting ${busy.toUpperCase()}…` : label}</summary>
        <div className="exp-menu" role="menu">
          {FMT.map(([f, l]) => <button key={f} type="button" role="menuitem" disabled={!!busy} onClick={() => save(f)}>{l}</button>)}
          <button type="button" role="menuitem" onClick={openMail} disabled={!canMail} title={canMail ? '' : 'Email is not set up: SMTP settings in server/.env'}>Email…</button>
          {!canMail && <span className="note">Email needs SMTP settings in server/.env</span>}
        </div>
      </details>
      {err && <span className="note sec-err" role="alert">{err}</span>}
      {mail && (
        <div className="modal-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setMail(null); }}>
          <form className="modal exp-mail" role="dialog" aria-modal="true" aria-label="Email this" onSubmit={send}>
            <h3>Email “{mail.doc.title}”</h3>
            {mail.state === 'sent' ? <>
              <p className="ok">Sent to {mail.sentTo}.</p>
              <div className="row"><button type="button" className="pri" onClick={() => setMail(null)}>Close</button></div>
            </> : <>
              <label>To <input type="text" inputMode="email" autoComplete="email" required placeholder="name@company.com, another@company.com" value={mail.to} onChange={(e) => setMail({ ...mail, to: e.target.value })} /></label>
              <label>Cc <input type="text" inputMode="email" value={mail.cc} onChange={(e) => setMail({ ...mail, cc: e.target.value })} /></label>
              <label>Subject <input type="text" required maxLength={200} value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} /></label>
              <label>Message <textarea rows={3} maxLength={5000} value={mail.message} onChange={(e) => setMail({ ...mail, message: e.target.value })} /></label>
              <fieldset className="exp-fmt"><legend>Attach as</legend>{FMT.map(([f, l]) => <label key={f}><input type="radio" name="fmt" checked={mail.format === f} onChange={() => setMail({ ...mail, format: f })} /> {l}</label>)}</fieldset>
              {mail.error && <p className="note sec-err" role="alert">{mail.error}</p>}
              <div className="row"><button type="submit" className="pri" disabled={mail.state === 'sending'}>{mail.state === 'sending' ? 'Sending…' : 'Send'}</button> <button type="button" onClick={() => setMail(null)}>Cancel</button></div>
            </>}
          </form>
        </div>
      )}
    </span>
  );
}

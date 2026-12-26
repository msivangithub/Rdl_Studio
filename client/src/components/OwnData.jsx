import React, { useState } from 'react';
import { rowsFromCSV } from '../lib/csv.js';

export default function OwnData({ onLoad, onReset }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => {
    const r = rowsFromCSV(text);
    if (r.error) { setMsg(r.error); return; }
    setMsg('Loaded.'); onLoad(r.rows);
  };
  return (
    <details>
      <summary>Use your own data</summary>
      <p className="note">Paste or open a CSV export of the report's main dataset (DataSet1). The header row needs these column names: <code>Date, SiteName, Division, Department, CategoryName, BrandName, Design, Supplier, SmName, SchemeName, SalesTime, LDiscAmt, LDiscType, SalesQty, InvTotal, PurRate, GrossProfit, GstAmt</code>. Dates as yyyy-mm-dd or dd-mm-yyyy.</p>
      <p><input type="file" accept=".csv,text/csv" onChange={(e) => { const f = e.target.files[0]; if (f) f.text().then(setText); }} /></p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Date,SiteName,Division,..." />
      <p>
        <button className="pri" type="button" onClick={load}>Load data</button>{' '}
        <button type="button" onClick={() => { setMsg(''); onReset(); }}>Back to live data</button>{' '}
        <span className="note">{msg}</span>
      </p>
    </details>
  );
}

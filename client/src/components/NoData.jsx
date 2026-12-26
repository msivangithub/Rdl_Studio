// Shown under the headline when the filters return no rows: which dates were asked for (and how they were
// turned into ERP numbers), against the dates the invoice table really holds. Makes a date problem obvious.
import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { dmy, int } from '../lib/format.jsx';
import { stopFollowing } from '../lib/progress.js';
import { tr } from '../lib/i18n.js';

export default function NoData({ report, params }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const key = JSON.stringify(params);
  useEffect(() => {
    stopFollowing(); // nothing to follow: every section will be empty
    const ac = new AbortController();
    setD(null); setErr('');
    api.dateCheck(report, params, ac.signal).then(setD, (e) => { if (e.name !== 'AbortError') setErr(e.message); });
    return () => ac.abort();
  }, [report, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const range = d ? `${dmy(d.from)}${d.to !== d.from ? ` to ${dmy(d.to)}` : ''}` : '';
  if (d && d.datesUsed === false) return (
    <div className="nodata" role="status">
      <b>{tr('no_data', 'No data for these filters.')}</b>{' '}
      <span>This report's SQL does not filter by date (the date lines are commented out in the RDL, as in SSRS), so the dates are not the cause.</span>{' '}
      <span>Filters sent: {d.filters.map((f) => `${f.prompt} = ${f.value === '' ? '(none ticked)' : f.value.length > 60 ? f.value.slice(0, 60) + '…' : f.value}`).join(' · ')}.</span>{' '}
      <span className="note">A list with nothing ticked, or values the data does not hold (supplier, bill, site), empties it. Check them, or open the report in Report Designer → Datasets → Test SQL.</span>
    </div>
  );
  return (
    <div className="nodata" role="status">
      <b>No data for {range || 'these filters'}.</b>{' '}
      {err && <span className="note">{err}</span>}
      {d && <>
        <span>The report asked for {d.column} {d.fromInt}{d.toInt !== d.fromInt ? ` to ${d.toInt}` : ''} (ERP date mode <b>{d.mode}</b>{d.how ? `, ${d.how}` : ''}).</span>{' '}
        {d.tableError ? <span className="note">Could not read {d.table}: {d.tableError}</span>
          : <span>{d.table} has {int(d.rows)} rows, {d.column} from {d.firstInt ?? '—'}{d.first ? ` (${dmy(d.first)})` : ''} to {d.lastInt ?? '—'}{d.last ? ` (${dmy(d.last)})` : ''}; {int(d.inRange)} in the range asked for.</span>}{' '}
        <span className="note">{d.inRange > 0 ? 'The invoices exist, so another filter (site, division, status) removes them.' : d.rows > 0 && d.last ? `Pick dates up to ${dmy(d.last)}, or check ERP_DATE_MODE with “npm run check-dates”.` : 'Check the dates and ERP_DATE_MODE with “npm run check-dates”.'}</span>
      </>}
    </div>
  );
}

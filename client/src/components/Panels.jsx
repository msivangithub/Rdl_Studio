// Bodies of the sections after the eleven tables: All formulas, ABC / scorecards, daily trend, exceptions, needs.
import React from 'react';
import { finish } from '../../../shared/sdashboard.js';
import { formulas, pareto, NEEDS } from '../lib/formulas.js';
import { DOW, dmy, fmtF, int, nf, num, pct } from '../lib/format.jsx';
import { useColumns } from '../lib/columns.jsx';
import { trLabel } from '../lib/i18n.js';

/** a table whose columns the user can pick (see lib/columns.jsx): cols = [{ key, label, left?, cell(row, i) }] */
function ColTable({ cols, rows, rowKey }) {
  const { shown, picker } = useColumns(cols);
  return (
    <>{picker}<div className="scroll"><table className="fxt">
      <thead><tr>{shown.map((c) => <th key={c.key} style={c.left ? L : undefined}>{trLabel(c.key, c.label)}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={rowKey(r, i)}>{shown.map((c) => <td key={c.key} style={c.left ? L : undefined}>{c.cell(r, i)}</td>)}</tr>)}</tbody>
    </table></div></>
  );
}

const L = { textAlign: 'left' };

export function FormulasTable({ data }) {
  const body = []; let grp = '';
  formulas(data, dmy).forEach(([g, k, f, t, v, note]) => {
    if (g !== grp) { body.push(<tr className="all" key={'g' + g}><td colSpan={4}>{g}</td></tr>); grp = g; }
    body.push(<tr key={k}><td>{k}</td><td className="fx-f">{f}</td><td><b>{fmtF(t, v)}</b></td><td className="fx-n">{note}</td></tr>);
  });
  return (
    <>
      <p className="note">Every formula computed from the selected rows, with its definition. Report figures (NetSales, Gross Profit, MU, MD) include GST because InvTotal is GST-inclusive; the <b>true</b> figures remove GST first.</p>
      <div className="scroll"><table className="fxt"><thead><tr><th style={L}>Measure</th><th style={L}>Formula</th><th>Value</th><th style={L}>Note</th></tr></thead><tbody>{body}</tbody></table></div>
    </>
  );
}

const SCORE_COLS = (label) => [
  { key: 'rank', label: '#', cell: (g, i) => i + 1 },
  { key: 'name', label, left: true, cell: (g) => g.k },
  { key: 'abc', label: 'ABC', cell: (g) => g.cls },
  { key: 'ex', label: 'Sales ex-GST', cell: (g) => num(g.a.ex) },
  { key: 'share', label: 'Share', cell: (g) => pct(g.sh) },
  { key: 'cum', label: 'Cumulative', cell: (g) => pct(g.cum) },
  { key: 'tg', label: 'True GP', cell: (g) => num(g.a.tg) },
  { key: 'tgm', label: 'True GM(%)', cell: (g) => pct(g.a.tgm) },
  { key: 'dp', label: 'Disc(%)', cell: (g) => pct(g.a.dp) },
  { key: 'q', label: 'Net units', cell: (g) => int(g.a.q) },
  { key: 'asp', label: 'ASP', cell: (g) => (g.a.q ? num(g.a.ex / g.a.q) : '—') },
  { key: 'ret', label: 'Return(%)', cell: (g) => (g.a.oq ? pct(g.a.rq / g.a.oq) : '—') },
  { key: 'neg', label: 'Below-cost lines', cell: (g) => g.a.neg || '' },
];

export function ScoreTable({ rows, label }) {
  const cols = React.useMemo(() => SCORE_COLS(label), [label]);
  return <ColTable cols={cols} rows={pareto(rows)} rowKey={(g) => g.k} />;
}

export function Daily({ rows }) {
  const days = rows.map(({ k, m }) => ({ d: k, a: finish(m) })).sort((x, y) => x.d.localeCompare(y.d));
  const wdx = Array.from({ length: 7 }, (_, i) => {
    const ds = days.filter((x) => new Date(x.d + 'T00:00:00').getDay() === i);
    const s = ds.reduce((t, x) => t + x.a.ex, 0); return { i, n: ds.length, avg: ds.length ? s / ds.length : 0 };
  });
  const avgAll = days.length ? days.reduce((t, x) => t + x.a.ex, 0) / days.length : 1;
  return (
    <>
      <p className="note">Index = day ÷ average day. WoW = same weekday last week.</p>
      <div className="scroll"><table className="fxt"><thead><tr><th style={L}>Weekday</th>{wdx.map((w) => <th key={w.i}>{DOW[w.i]}</th>)}</tr></thead><tbody>
        <tr><td>Days</td>{wdx.map((w) => <td key={w.i}>{w.n}</td>)}</tr>
        <tr><td>Avg sales ex-GST</td>{wdx.map((w) => <td key={w.i}>{num(w.avg)}</td>)}</tr>
        <tr><td>Index</td>{wdx.map((w) => <td key={w.i}>{w.n ? nf.format(w.avg / avgAll) : '—'}</td>)}</tr>
      </tbody></table></div>
      <ColTable rows={days} rowKey={(x) => x.d} cols={[
        { key: 'date', label: 'Date', left: true, cell: (x) => `${dmy(x.d)} ${DOW[new Date(x.d + 'T00:00:00').getDay()]}` },
        { key: 'ex', label: 'Sales ex-GST', cell: (x) => num(x.a.ex) },
        { key: 'tg', label: 'True GP', cell: (x) => num(x.a.tg) },
        { key: 'tgm', label: 'True GM(%)', cell: (x) => pct(x.a.tgm) },
        { key: 'q', label: 'Net units', cell: (x) => Math.round(x.a.q) },
        { key: 'wow', label: 'WoW', cell: (x, i) => (days[i - 7] ? pct(x.a.ex / days[i - 7].a.ex - 1) : '—') },
        { key: 'idx', label: 'Index', cell: (x) => nf.format(x.a.ex / avgAll) },
      ]} />
    </>
  );
}

export function Exceptions({ data }) {
  const why = (r) => [r.TrueGP < 0 ? 'below cost' : '', r.InvTotal <= 5 ? 'price ≤ Rs 5' : '', r.Depth >= 0.5 ? 'discount ≥ 50%' : '', /RETURN/i.test(r.CategoryName || '') ? 'return placeholder' : ''].filter(Boolean).join(', ');
  return (
    <>
      <p className="note">{int(data.count)} lines below cost, priced Rs 5 or less, discounted 50% or more, or return placeholders{data.count > 200 ? ' — worst 200 shown' : ''}.</p>
      <ColTable rows={data.rows} rowKey={(r, i) => i} cols={[
        { key: 'date', label: 'Date', left: true, cell: (r) => dmy(r.Date) },
        { key: 'site', label: 'Site', left: true, cell: (r) => r.SiteName },
        { key: 'cat', label: 'Category', left: true, cell: (r) => r.CategoryName },
        { key: 'sup', label: 'Supplier', left: true, cell: (r) => r.Supplier },
        { key: 'sm', label: 'Salesman', left: true, cell: (r) => r.SmName },
        { key: 'inv', label: 'InvTotal', cell: (r) => num(r.InvTotal) },
        { key: 'cost', label: 'Cost', cell: (r) => num(r.PurRate) },
        { key: 'tg', label: 'True GP', cell: (r) => num(r.TrueGP) },
        { key: 'disc', label: 'Disc', cell: (r) => (r.Depth ? pct(r.Depth) : '') },
        { key: 'why', label: 'Why', left: true, cell: why },
      ]} />
    </>
  );
}

export function Needs() {
  return (
    <>
      <p className="note">Add these fields to DataSet1 (or a second dataset) to unlock them.</p>
      <div className="scroll"><table className="fxt"><thead><tr><th style={L}>Formulas</th><th style={L}>Column needed</th></tr></thead><tbody>
        {NEEDS.map((n) => <tr key={n[0]}><td>{n[0]}</td><td style={L}>{n[1]}</td></tr>)}
      </tbody></table></div>
    </>
  );
}

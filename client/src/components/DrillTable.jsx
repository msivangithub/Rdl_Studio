// One "… sales performance" table from its section rows [{k, site?, m}]: sortable columns,
// each row expands to its sites (except the branch table).
import React, { useMemo, useState } from 'react';
import { ZERO, addSums, finish } from '../../../shared/sdashboard.js';
import { num, pct } from '../lib/format.jsx';
import { useColumns } from '../lib/columns.jsx';
import { trLabel } from '../lib/i18n.js';

export const COLS = ['Sales Qty', 'NetSales', 'CostValue', 'Gross Profit', 'MU(%)', 'MD(%)', 'Gst Amt', 'Sales ex-GST', 'True GP', 'True GM(%)', 'Disc(%)', 'Share(%)'];
const PCT = new Set([4, 5, 9, 10, 11]);
const vals = (a) => [a.q, a.n, a.c, a.g, a.mu, a.md, a.t, a.ex, a.tg, a.tgm, a.dp, a.share];
const ALL = COLS.map((label, i) => ({ key: label, label, i }));
const Cells = ({ a, cols }) => { const v = vals(a); return cols.map(({ i }) => <td key={i}>{PCT.has(i) ? pct(v[i]) : num(v[i])}</td>); };

/** total sums of a section's rows (used for the "All" row and the tally check) */
export const sectionTotal = (rows) => rows.reduce((a, r) => addSums(a, r.m), ZERO());

export default function DrillTable({ rows, field, allLabel }) {
  const [st, setSt] = useState({ c: 1, d: -1 });
  const { shown, picker } = useColumns(ALL);
  const [open, setOpen] = useState(() => new Set());
  const drill = field !== 'SiteName';

  const { tot, gs } = useMemo(() => {
    const t = sectionTotal(rows);
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.k)) m.set(r.k, { k: r.k, m: ZERO(), sites: [] });
      const g = m.get(r.k); addSums(g.m, r.m); if (drill) g.sites.push(r);
    }
    const list = [...m.values()].map((g) => ({
      ...g, a: finish(g.m, t.n),
      sites: g.sites.sort((p, q) => (p.site < q.site ? -1 : p.site > q.site ? 1 : 0)).map((s) => ({ site: s.site, a: finish(s.m, t.n) })),
    }));
    list.sort((x, y) => (st.c < 0 ? x.k.localeCompare(y.k) * -st.d : ((vals(x.a)[st.c] || 0) - (vals(y.a)[st.c] || 0)) * st.d));
    return { tot: finish(t, t.n), gs: list };
  }, [rows, drill, st]);

  const sortBy = (c) => setSt((p) => ({ c, d: p.c === c ? -p.d : -1 }));
  const toggle = (k) => setOpen((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const first = field === 'SiteName' ? 'Site name' : allLabel.replace('All ', '');

  return (
    <>{picker}<div className="scroll">
      <table>
        <thead>
          <tr>
            <th onClick={() => sortBy(-1)} aria-sort={st.c < 0 ? (st.d > 0 ? 'descending' : 'ascending') : undefined}>{first}</th>
            {shown.map(({ label: c, i }) => <th key={c} onClick={() => sortBy(i)} aria-sort={st.c === i ? (st.d < 0 ? 'descending' : 'ascending') : undefined}>{trLabel(c, c)}</th>)}
          </tr>
        </thead>
        <tbody>
          <tr className="all"><td>{allLabel}</td><Cells a={tot} cols={shown} /></tr>
          {gs.map((g) => {
            if (!drill) return <tr key={g.k}><td>{g.k}</td><Cells a={g.a} cols={shown} /></tr>;
            const isOpen = open.has(g.k);
            return (
              <React.Fragment key={g.k}>
                <tr className={'g' + (isOpen ? ' open' : '')}>
                  <td><button type="button" aria-expanded={isOpen} onClick={() => toggle(g.k)}>{g.k}</button></td>
                  <Cells a={g.a} cols={shown} />
                </tr>
                {g.sites.map((s) => <tr key={s.site} className="s" hidden={!isOpen}><td>{s.site}</td><Cells a={s.a} cols={shown} /></tr>)}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div></>
  );
}

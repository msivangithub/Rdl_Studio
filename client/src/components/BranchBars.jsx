import React from 'react';
import { finish } from '../../../shared/sdashboard.js';
import { lakh } from '../lib/format.jsx';

/** rows: [{k: site, m}] from the branches section */
export default function BranchBars({ rows }) {
  const gs = rows.map((r) => [r.k, finish(r.m)]).sort((a, b) => b[1].n - a[1].n);
  const mx = Math.max(1, ...gs.map((g) => Math.max(g[1].n, g[1].g)));
  if (!gs.length) return <div className="bars"><p className="note">No sales in this period.</p></div>;
  return (
    <div className="bars">
      {gs.map(([k, a]) => (
        <div className="r" key={k}>
          <span className="nm" title={k}>{k}</span>
          <span className="t">
            <span className="b" style={{ width: Math.max(0, (a.n / mx) * 78) + '%', background: 'var(--s1)' }}><em>{lakh(a.n)}</em></span>
            <span className="b" style={{ width: Math.max(0, (a.g / mx) * 78) + '%', background: 'var(--s2)' }}><em>{lakh(a.g)}</em></span>
          </span>
        </div>
      ))}
    </div>
  );
}

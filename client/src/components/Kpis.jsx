import React from 'react';
import { num, pct } from '../lib/format.jsx';
import { trLabel } from '../lib/i18n.js';

const LABELS = ['Net sales', 'Cost value', 'Gross profit', 'Markup MU(%)', 'Markdown MD(%)', 'Sales qty', 'GST amount', 'Sales ex-GST', 'True gross profit', 'True GM(%)', 'Item discount(%)'];
const HL = new Set([0, 2, 8]);

/** a = finished measures, or null while loading */
export default function Kpis({ a }) {
  const v = a ? [num(a.n), num(a.c), num(a.g), pct(a.mu), pct(a.md), num(a.q), num(a.t), num(a.ex), num(a.tg), pct(a.tgm), pct(a.dp)] : null;
  return (
    <div className="kpis" aria-busy={!a || undefined}>
      {LABELS.map((label, i) => (
        <div key={label} className={'kpi' + (HL.has(i) ? ' hl' : '')}><span>{trLabel(label, label)}</span><b className={v ? '' : 'wait'}>{v ? v[i] : '…'}</b></div>
      ))}
    </div>
  );
}

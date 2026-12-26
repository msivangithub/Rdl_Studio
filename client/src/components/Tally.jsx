// Shown only when a section's total does not equal the headline figures for the same filters.
import React from 'react';
import { nf } from '../lib/format.jsx';

const LABEL = { n: 'NetSales', q: 'Sales qty', g: 'Gross profit', t: 'GST', c: 'CostValue' };

export function tallyDiffs(m, head) {
  if (!m || !head) return [];
  return Object.keys(LABEL).filter((k) => Math.abs((m[k] || 0) - (head[k] || 0)) > 0.01)
    .map((k) => `${LABEL[k]} ${nf.format(m[k] || 0)} vs ${nf.format(head[k] || 0)}`);
}

export default function Tally({ m, head }) {
  const d = tallyDiffs(m, head);
  if (!d.length) return null;
  return <p className="note sec-err" role="alert"><b>Does not tally with the headline figures:</b> {d.join(' · ')}. Reload the page; if it stays, run the reconciliation check.</p>;
}

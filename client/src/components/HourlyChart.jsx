import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ZERO, addSums } from '../../../shared/sdashboard.js';
import { lakh, nf, pad } from '../lib/format.jsx';

/** rows: [{k: hour, site, m}] from the hourly section */
export default function HourlyChart({ rows }) {
  const svgRef = useRef(null), tipRef = useRef(null);
  const [size, setSize] = useState({ W: 0, H: 0 });
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const el = svgRef.current;
    const ro = new ResizeObserver(() => setSize({ W: el.clientWidth, H: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const HOURS = useMemo(() => {
    const hg = new Map();
    for (const r of rows) { const h = pad(parseInt(r.k, 10) || 0); hg.set(h, addSums(hg.get(h) || ZERO(), r.m)); }
    return Array.from({ length: 24 }, (_, i) => { const s = hg.get(pad(i)) || ZERO(); return { v: s.n / 1e5, n: s.n, q: s.q }; });
  }, [rows]);

  const { W, H } = size;
  const m = { l: 46, r: 12, t: 12, b: 28 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const mx = Math.max(0.01, ...HOURS.map((h) => h.v)), step = mx > 2 ? Math.ceil(mx / 4) : Math.ceil((mx / 4) * 100) / 100;
  const x = (i) => m.l + (i / 23) * iw, y = (v) => m.t + ih - (v / (step * 4)) * ih;
  const pk = HOURS.reduce((a, h, i) => (h.v > HOURS[a].v ? i : a), 0);
  const every = W < 520 ? 6 : 3;

  useEffect(() => {
    const tip = tipRef.current; if (!tip || hover == null) return;
    tip.style.left = Math.min(x(hover) + 10, W - tip.offsetWidth) + 'px';
    tip.style.top = Math.max(0, y(HOURS[hover].v) - 40) + 'px';
  });

  const move = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    setHover(Math.max(0, Math.min(23, Math.round(((e.clientX - r.left - m.l) / iw) * 23))));
  };

  return (
    <div className="fig">
      <svg ref={svgRef} role="img" aria-label="Hourly net sales line chart">
        {W > 0 && (
          <>
            {[0, 1, 2, 3, 4].map((k) => {
              const yy = y(step * k);
              return (
                <g key={k}>
                  <line x1={m.l} x2={W - m.r} y1={yy} y2={yy} stroke={`var(--${k ? 'rule' : 'axis'})`} />
                  <text x={m.l - 6} y={yy + 4} textAnchor="end" fontSize="12" fill="var(--mute)">{(step * k).toFixed(step < 1 ? 2 : 0)}</text>
                </g>
              );
            })}
            {Array.from({ length: Math.ceil(24 / every) }, (_, j) => j * every).map((i) => (
              <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--mute)">{pad(i)}</text>
            ))}
            <polyline points={HOURS.map((h, i) => x(i) + ',' + y(h.v)).join(' ')} fill="none" stroke="var(--s1)" strokeWidth="2" strokeLinejoin="round" />
            {HOURS[pk].v > 0 && (
              <>
                <circle cx={x(pk)} cy={y(HOURS[pk].v)} r="4.5" fill="var(--s1)" stroke="var(--bg)" strokeWidth="2" />
                <text x={Math.min(x(pk), W - 80)} y={y(HOURS[pk].v) - 10} fontSize="12" fill="var(--ink)" textAnchor="middle">Peak {pad(pk)}:00</text>
              </>
            )}
            <line x1={hover == null ? 0 : x(hover)} x2={hover == null ? 0 : x(hover)} y1={m.t} y2={m.t + ih} stroke="var(--axis)" visibility={hover == null ? 'hidden' : 'visible'} />
            <rect x={m.l} y={m.t} width={Math.max(0, iw)} height={Math.max(0, ih)} fill="transparent" onPointerMove={move} onPointerLeave={() => setHover(null)} />
          </>
        )}
      </svg>
      <div className="tip" ref={tipRef} style={{ display: hover == null ? 'none' : 'block' }}>
        {hover != null && `${pad(hover)}:00  Net sales ${lakh(HOURS[hover].n)} lakhs, ${nf.format(HOURS[hover].q)} qty`}
      </div>
    </div>
  );
}

// Draws a converted report the way its RDL designs it: page header / body / footer items, textboxes with
// their paragraphs, runs, formats and colours, tablix (table / matrix / list) with spans and drill-down
// toggles, state indicators and simple charts. The server evaluates the design (shared/rdl/render.js);
// this file only draws the result. Items keep their RDL order and spacing; a growing table pushes the
// items below it down, like SSRS.
import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '../lib/theme.js';
import { useReport } from '../lib/report.jsx';
import { api } from '../lib/api.js';
import { formatValue } from '../../../shared/rdl/expr.js';
import { visibleRows } from '../../../shared/rdl/render.js';
import I18N, { localizeText, trLabel, formatNumber } from '../lib/i18n.js';

// interactive sort (RDL UserSort): the header's arrow asks the server to draw the design again, sorted
const SortContext = createContext(null);

const WEIGHT = { Thin: 100, ExtraLight: 200, Light: 300, Normal: 400, Medium: 500, SemiBold: 600, Bold: 700, ExtraBold: 800, Heavy: 900 };
const BSTYLE = { Solid: 'solid', Dotted: 'dotted', Dashed: 'dashed', Double: 'double', None: 'none', DashDot: 'dashed', DashDotDot: 'dotted', WindowInset: 'inset', Groove: 'groove', Ridge: 'ridge' };
const color = (c) => (!c || c === 'No Color' ? undefined : c);

// ---- Theme colours -------------------------------------------------------------------------------
// By default the design is drawn in the app's theme (light or dark): RDL greys become the theme's
// surfaces and rules, strong header fills become the accent, coloured fills become soft tints of the
// nearest chart-palette hue, red / amber / green text and indicators become the status colours.
// "Keep original RDL colours" (Appearance) draws the exact SSRS colours on white paper instead.
let THEMED = true;
let probe;
const rgbCache = new Map();
/** CSS colour (named, #rgb, #rrggbb, #aarrggbb as SSRS writes it) -> {h,s,l} or null */
function hsl(c) {
  if (rgbCache.has(c)) return rgbCache.get(c);
  let v = String(c).trim();
  if (/^#[0-9a-f]{8}$/i.test(v)) v = '#' + v.slice(3); // SSRS #AARRGGBB
  let out = null;
  try {
    probe = probe || document.createElement('canvas').getContext('2d');
    probe.fillStyle = '#010203'; probe.fillStyle = v;
    const h = probe.fillStyle;
    if (h !== '#010203' || /^#?010203$/i.test(v)) {
      const m = h.match(/^#([0-9a-f]{6})$/i);
      const rgb = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : (h.match(/[\d.]+/g) || []).slice(0, 3).map((x) => x / 255);
      const alpha = m ? 1 : Number((h.match(/[\d.]+/g) || [])[3] ?? 1);
      if (rgb.length === 3 && alpha > 0.1) {
        const [r, g, b] = rgb, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
        const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let hue = 0;
        if (d) hue = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
        out = { h: (hue * 60 + 360) % 360, s: sat, l };
      }
    }
  } catch { /* not in a browser */ }
  rgbCache.set(c, out);
  return out;
}
const neutral = (x) => x.s < 0.18 || x.l > 0.96 || x.l < 0.06;
// hue -> chart palette slot (validated palette, follows light / dark)
function hueVar(h) {
  if (h < 15 || h >= 345) return '--s8';
  if (h < 45) return '--s2';
  if (h < 70) return '--s4';
  if (h < 165) return '--s6';
  if (h < 200) return '--s3';
  if (h < 250) return '--s1';
  if (h < 290) return '--s7';
  return '--s5';
}
function statusVar(h) {
  if (h < 20 || h >= 330) return 'var(--bad)';
  if (h < 70) return 'var(--warn)';
  if (h < 170) return 'var(--good)';
  return null;
}
/** background -> [css background, text colour to use on it] */
function themedBg(c) {
  const x = hsl(c);
  if (!x) return [undefined];
  if (neutral(x)) {
    if (x.l > 0.9) return [undefined];
    if (x.l > 0.62) return ['var(--surface-2)', 'var(--ink)'];
    if (x.l > 0.4) return ['var(--sunken)', 'var(--ink)'];
    return ['var(--accent)', 'var(--accent-ink)'];
  }
  if (x.l < 0.5 && x.s > 0.25 && (x.h >= 190 && x.h < 260)) return ['var(--accent)', 'var(--accent-ink)']; // navy / steel-blue header bands
  const pct = x.l > 0.8 ? 14 : x.l > 0.6 ? 20 : 28;
  return [`color-mix(in oklab, var(${hueVar(x.h)}) ${pct}%, var(--surface))`, 'var(--ink)'];
}
function themedText(c) {
  const x = hsl(c);
  if (!x || neutral(x) || x.l > 0.85) return 'var(--on-cell, var(--ink))';
  return statusVar(x.h) || 'var(--on-cell-accent, var(--accent-text))';
}
function themedBorder(c) {
  const x = hsl(c || 'Black');
  if (!x || neutral(x)) return x && x.l > 0.7 ? 'var(--rule)' : 'var(--axis)';
  return `var(${hueVar(x.h)})`;
}
/** indicator / chart colour */
function themedMark(c, i = 0) {
  const x = c && hsl(c);
  if (!x) return `var(--s${(i % 8) + 1})`;
  return statusVar(x.h) || (neutral(x) ? 'var(--mute)' : `var(${hueVar(x.h)})`);
}
const size = (v) => (v == null || v === '' ? undefined : /^[\d.]+$/.test(String(v)) ? v + 'pt' : v);

/** RDL style -> CSS (text part) */
export function textCss(st = {}) {
  const css = {};
  if (color(st.Color)) css.color = THEMED ? themedText(st.Color) : st.Color;
  if (st.FontFamily && !THEMED) css.fontFamily = `"${st.FontFamily}", Arial, sans-serif`;
  if (st.FontSize) css.fontSize = size(st.FontSize);
  if (st.FontWeight) css.fontWeight = WEIGHT[st.FontWeight] || st.FontWeight;
  if (st.FontStyle === 'Italic') css.fontStyle = 'italic';
  if (st.TextDecoration && st.TextDecoration !== 'None') css.textDecoration = st.TextDecoration.toLowerCase();
  return css;
}
/** RDL style -> CSS (box part: background, borders, padding, alignment) */
export function boxCss(st = {}) {
  const css = textCss(st);
  if (color(st.BackgroundColor) && st.BackgroundColor !== 'Transparent') {
    if (!THEMED) css.background = st.BackgroundColor;
    else {
      const [bg, ink] = themedBg(st.BackgroundColor);
      if (bg) {
        css.background = bg;
        css['--on-cell'] = ink;
        css['--on-cell-accent'] = ink === 'var(--accent-ink)' ? ink : 'var(--accent-text)';
        if (!css.color) css.color = ink;
      }
    }
  }
  // SSRS gradient fills (original colours only; the theme keeps flat fills)
  if (!THEMED && color(st.BackgroundGradientEndColor) && st.BackgroundGradientType && st.BackgroundGradientType !== 'None' && css.background) {
    const dir = { TopBottom: 'to bottom', LeftRight: 'to right', DiagonalLeft: '135deg', DiagonalRight: '45deg', HorizontalCenter: 'to bottom', VerticalCenter: 'to right' }[st.BackgroundGradientType];
    const end = st.BackgroundGradientEndColor;
    css.background = st.BackgroundGradientType === 'Center' ? `radial-gradient(${css.background}, ${end})`
      : /Center$/.test(st.BackgroundGradientType) ? `linear-gradient(${dir}, ${end}, ${css.background}, ${end})` : `linear-gradient(${dir}, ${css.background}, ${end})`;
  }
  const bcol = (c) => (THEMED ? themedBorder(color(c)) : color(c) || 'Black');
  const side = (b) => (b && b.Style && b.Style !== 'None' ? `${size(b.Width) || '1pt'} ${BSTYLE[b.Style] || 'solid'} ${bcol(b.Color)}` : b && b.Style === 'None' ? 'none' : undefined);
  const all = side(st.b);
  for (const [k, css1] of [['bt', 'borderTop'], ['bb', 'borderBottom'], ['bl', 'borderLeft'], ['br', 'borderRight']]) {
    const v = st[k] ? side({ ...st.b, ...Object.fromEntries(Object.entries(st[k]).filter(([, x]) => x)) }) : all;
    if (v) css[css1] = v;
  }
  for (const [k, c] of [['PaddingLeft', 'paddingLeft'], ['PaddingRight', 'paddingRight'], ['PaddingTop', 'paddingTop'], ['PaddingBottom', 'paddingBottom']]) if (st[k]) css[c] = size(st[k]);
  if (st.VerticalAlign) css.verticalAlign = { Top: 'top', Middle: 'middle', Bottom: 'bottom' }[st.VerticalAlign];
  return css;
}
const align = (a, numeric) => ({ Left: 'left', Center: 'center', Right: 'right', Justify: 'justify' }[a] || (numeric ? 'right' : 'left'));

/** paragraphs of a textbox */
/** a run's text in the picked language: numbers and dates in its format, a label from the glossary (nothing changes before a pick) */
function runText(r) {
  if (!I18N.isActive() || !r.t) return r.t;
  if (r.n != null) return localizeText(r.t, true);
  const s = r.t.trim();
  if (!s || s.length > 60 || /^[\d\W]+$/.test(s)) return localizeText(r.t, false);
  const l = trLabel(s, s);
  return l === s ? localizeText(r.t, false) : r.t.replace(s, l);
}

export function Paras({ c }) {
  if (!c || c.hidden) return null;
  const numericBox = c.paras.some((p) => p.runs.some((r) => r.n != null)) && c.paras.every((p) => p.runs.every((r) => r.n != null || !r.t.trim()));
  return c.paras.map((p, i) => {
    const a = p.st.TextAlign || c.st.TextAlign;
    const numeric = p.runs.some((r) => r.n != null) && p.runs.every((r) => r.n != null || !r.t.trim());
    return (
      <div key={i} className="rdl-p" style={{ textAlign: align(a, numeric || numericBox), ...textCss(p.st) }}>
        {p.runs.length && p.runs.some((r) => r.t !== '') ? p.runs.map((r, j) => <span key={j} style={r.d ? { ...textCss(r.st), whiteSpace: 'nowrap' } : textCss(r.st)}>{runText(r)}</span>) : ' '}
      </div>
    );
  });
}

const ICON = {
  TriangleUp: (f) => <path d="M8 2 L15 14 L1 14 Z" fill={f} />,
  TriangleDown: (f) => <path d="M1 2 L15 2 L8 14 Z" fill={f} />,
  TriangleDash: (f) => <rect x="2" y="6" width="12" height="4" fill={f} />,
  ArrowUp: (f) => <path d="M8 1 L15 8 L10 8 L10 15 L6 15 L6 8 L1 8 Z" fill={f} />,
  ArrowDown: (f) => <path d="M8 15 L15 8 L10 8 L10 1 L6 1 L6 8 L1 8 Z" fill={f} />,
  ArrowSide: (f) => <path d="M15 8 L8 1 L8 6 L1 6 L1 10 L8 10 L8 15 Z" fill={f} />,
  Flag: (f) => <path d="M3 1 L3 15 M3 2 L13 5 L3 8" stroke={f} strokeWidth="2" fill={f} />,
  Square: (f) => <rect x="2" y="2" width="12" height="12" fill={f} />,
  Diamond: (f) => <path d="M8 1 L15 8 L8 15 L1 8 Z" fill={f} />,
};
export function Indicator({ c }) {
  if (!c?.state) return null;
  const draw = ICON[c.state.icon] || ((f) => <circle cx="8" cy="8" r="6.5" fill={f} />);
  return <svg className="rdl-ind" viewBox="0 0 16 16" width="16" height="16" role="img" aria-label={c.state.name || c.state.icon}>{draw(THEMED ? themedMark(c.state.color || 'Gray') : c.state.color || '#888')}</svg>;
}

function SortButton({ c }) {
  const sort = useContext(SortContext);
  if (!sort || !c.us) return null;
  const next = c.us === 'asc' ? 'desc' : 'asc';
  const label = c.us === 'asc' ? 'Sorted ascending: sort descending' : c.us === 'desc' ? 'Sorted descending: sort ascending' : 'Sort';
  return (
    <button type="button" className={'rdl-us' + (c.us !== 'none' ? ' on' : '')} title={label} aria-label={label} disabled={sort.busy} onClick={() => sort.set(c.name + ':' + next)}>
      {c.us === 'asc' ? '▲' : c.us === 'desc' ? '▼' : '⇅'}
    </button>
  );
}

/** the design as drawn now, for its Excel export: { data, open: { tablix: [open drill-downs] } } */
let drawn = null;
export function designNow(name) {
  if (!drawn) return null;
  const open = {};
  const walk = (items) => { for (const it of items || []) { if (it.type === 'tablix') open[it.name] = [...(openToggles.get(it) || [])]; else if (it.type === 'rect') walk(it.items); } };
  walk(drawn.header?.items); walk(drawn.body?.items);
  return { data: drawn, open, name };
}
/** tablix of the drawn design -> its open drill-downs (read by the Excel export of the design) */
const openToggles = new WeakMap();

function CellBody({ c, open, toggle }) {
  if (!c) return null;
  if (c.kind === 'ind') return <Indicator c={c} />;
  if (c.kind === 'nested') return <span className="note">{c.note}</span>;
  if (c.kind === 'rect') return c.items.map((x, i) => <CellBody key={i} c={x} open={open} toggle={toggle} />);
  return (
    <>
      {c.tgl && <button type="button" className="rdl-tg" aria-expanded={open.has(c.tgl)} onClick={() => toggle(c.tgl)}>{open.has(c.tgl) ? '−' : '+'}</button>}
      {c.us && <SortButton c={c} />}
      <Paras c={c} />
    </>
  );
}

function Tablix({ t }) {
  const [open, setOpen] = useState(() => new Set());
  const rows = useMemo(() => visibleRows(t.rows || [], (k) => open.has(k)), [t, open]);
  openToggles.set(t, open); // the Excel export folds the same rows
  const toggle = (k) => setOpen((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  if (t.hidden) return null;
  if (t.noRows != null) return <p className="note rdl-norows">{t.noRows || 'No rows'}</p>;
  const width = t.cols.reduce((a, b) => a + b, 0);
  return (
    <table className={'rdl-tbx' + (t.fixed ? ' rdl-fixed' : '')} style={{ width, ...boxCss(t.st) }}>
      <colgroup>{t.cols.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
      <tbody>
        {rows.map(({ row: r, index: i, cells }) => (
          <tr key={i} style={{ height: r.h }}>
            {cells.map((x, j) => {
              const Tag = r.head ? 'th' : 'td';
              return <Tag key={j} colSpan={x.cs > 1 ? x.cs : undefined} rowSpan={x.rs > 1 ? x.rs : undefined} style={boxCss(x.c?.st)} className={x.c?.kind === 'ind' ? 'rdl-indcell' : undefined}><CellBody c={x.c} open={open} toggle={toggle} /></Tag>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const PALETTE = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
function Chart({ ch }) {
  if (ch.hidden) return null;
  const W = Math.max(ch.width || 480, 320), H = Math.max(ch.height || 260, 200);
  const vTitle = ch.valAxis?.title || '', cTitle = ch.catAxis?.title || '';
  const anyLabels = ch.series.some((s) => s.labels);
  const pad = { l: vTitle ? 80 : 64, r: 12, t: (ch.title ? 26 : 10) + (ch.subtitle ? 16 : 0) + (anyLabels ? 14 : 0), b: cTitle ? 62 : 46 };
  if (ch.noRows != null) return <div className="rdl-chart" style={{ width: W }}><b>{ch.title}</b><p className="note">{ch.noRows}</p></div>;
  const vals = ch.series.flatMap((s) => s.values.filter((v) => v != null));
  const max = Math.max(0, ...vals), min = Math.min(0, ...vals);
  const span = max - min || 1;
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const y = (v) => pad.t + ih - ((v - min) / span) * ih;
  const bars = ch.series.filter((s) => !/line|area/i.test(s.type));
  const lines = ch.series.filter((s) => /line|area/i.test(s.type));
  const bw = iw / Math.max(1, ch.cats.length);
  const short = (v) => (Math.abs(v) >= 1e7 ? (v / 1e7).toFixed(1) + ' Cr' : Math.abs(v) >= 1e5 ? (v / 1e5).toFixed(1) + ' L' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + ' K' : String(Math.round(v * 100) / 100));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => min + f * span);
  const tick = (v) => localizeText(ch.valAxis?.format ? formatValue(v, ch.valAxis.format) : short(v), true);
  const lab = (s, v) => localizeText(s.labelFormat ? formatValue(v, s.labelFormat) : String(Math.round(v * 100) / 100), true);
  const showLegend = ch.legend ? ch.legend.visible : ch.series.length > 1;
  const legendTop = /^Top/.test(ch.legend?.position || '');
  // themed: series take the validated palette in fixed order; original: the RDL's own colours
  const colorOf = (s, i) => (!THEMED && s.color && !/^#?[0-9a-f]{0,2}$/i.test(s.color) ? s.color : PALETTE[i % PALETTE.length]);
  return (
    <figure className="rdl-chart" style={{ width: W }}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ch.title || ch.name}>
        {ch.title && <text x={W / 2} y={16} textAnchor="middle" className="rdl-ct">{ch.title}</text>}
        {ch.subtitle && <text x={W / 2} y={32} textAnchor="middle" className="rdl-ax">{ch.subtitle}</text>}
        {ticks.map((v, i) => <g key={i}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="rdl-grid" /><text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="rdl-ax">{tick(v)}</text></g>)}
        {vTitle && <text x={14} y={pad.t + ih / 2} textAnchor="middle" transform={`rotate(-90 14 ${pad.t + ih / 2})`} className="rdl-ax rdl-axt">{vTitle}</text>}
        {cTitle && <text x={pad.l + iw / 2} y={H - 8} textAnchor="middle" className="rdl-ax rdl-axt">{cTitle}</text>}
        {ch.cats.map((c, i) => <text key={i} x={pad.l + bw * i + bw / 2} y={H - pad.b + 14} textAnchor="middle" className="rdl-ax">{String(c).length > 12 ? String(c).slice(0, 11) + '…' : c}</text>)}
        {bars.map((s, si) => s.values.map((v, i) => v == null ? null : (
          <rect key={si + '-' + i} x={pad.l + bw * i + (bw * 0.15) + (bw * 0.7 / bars.length) * si} width={Math.max(1, bw * 0.7 / bars.length - 1)} y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} fill={colorOf(s, si)} rx="2"><title>{`${ch.cats[i]} · ${s.name}: ${formatNumber(v, { decimals: Number.isInteger(v) ? 0 : 2 })}`}</title></rect>
        )))}
        {lines.map((s, si) => <polyline key={si} fill="none" strokeWidth="2" stroke={colorOf(s, bars.length + si)} points={s.values.map((v, i) => (v == null ? null : `${pad.l + bw * i + bw / 2},${y(v)}`)).filter(Boolean).join(' ')} />)}
        {bars.map((s, si) => s.labels && s.values.map((v, i) => v == null ? null : (
          <text key={'l' + si + '-' + i} x={pad.l + bw * i + (bw * 0.15) + (bw * 0.7 / bars.length) * (si + 0.5)} y={Math.min(y(v), y(0)) - 3} textAnchor="middle" className="rdl-dl">{lab(s, v)}</text>
        )))}
        {lines.map((s, si) => s.labels && s.values.map((v, i) => v == null ? null : (
          <text key={'p' + si + '-' + i} x={pad.l + bw * i + bw / 2} y={y(v) - 5} textAnchor="middle" className="rdl-dl">{lab(s, v)}</text>
        )))}
      </svg>
      {showLegend && <figcaption className={'legend' + (legendTop ? ' top' : '')}>{ch.series.map((s, i) => <span key={i}><i style={{ background: colorOf(s, i < bars.length ? i : i) }} />{s.name}</span>)}</figcaption>}
    </figure>
  );
}

function Item({ it }) {
  switch (it.type) {
    case 'textbox': return it.hidden ? null : <div className="rdl-tb" style={{ width: it.width, minHeight: it.height, ...boxCss(it.st) }}><Paras c={it} /></div>;
    case 'tablix': return <Tablix t={it} />;
    case 'chart': return <Chart ch={it} />;
    case 'indicator': return <div style={{ width: it.width, minHeight: it.height }}><Indicator c={it} /></div>;
    case 'rect': return <div className="rdl-rect" style={{ width: it.width, minHeight: it.height, ...boxCss(it.st) }}><Band items={it.items} /></div>;
    case 'line': return <hr className="rdl-line" style={{ width: it.width, ...boxCss(it.st) }} />;
    default: return <div className="note" style={{ width: it.width }}>{it.note}</div>;
  }
}

/** items in rows: items whose design boxes overlap vertically share a row; gaps of the design are kept */
export function bands(items) {
  const list = [...items].sort((a, b) => a.top - b.top || a.left - b.left);
  const out = [];
  for (const it of list) {
    const last = out[out.length - 1];
    if (last && it.top < last.bottom - 2) { last.items.push(it); last.bottom = Math.max(last.bottom, it.top + it.height); }
    else out.push({ top: it.top, bottom: it.top + it.height, items: [it] });
  }
  for (const b of out) b.items.sort((x, y) => x.left - y.left);
  return out;
}

function Band({ items }) {
  const rows = useMemo(() => bands(items || []), [items]);
  let prevBottom = 0;
  return rows.map((b, i) => {
    const gap = Math.max(0, b.top - prevBottom);
    prevBottom = b.bottom;
    let right = 0;
    return (
      <div key={i} className="rdl-band" style={{ marginTop: gap }}>
        {b.items.map((it, j) => {
          const ml = Math.max(0, it.left - right);
          right = it.left + it.width;
          return <div key={j} className="rdl-item" style={{ marginLeft: ml, marginTop: it.top - b.top }}><Item it={it} /></div>;
        })}
      </div>
    );
  });
}

/** fit a wide design to the screen (zoom), or show it at its real size with a scroll bar */
function useFit(outer, inner, deps) {
  const [scale, setScale] = useState(1);
  const natural = useRef(0);
  useLayoutEffect(() => {
    // the design's own width, measured once per result without zoom (zoom changes what the browser reports)
    const i = inner.current;
    if (i) { const z = i.style.zoom; i.style.zoom = ''; natural.current = i.scrollWidth; i.style.zoom = z; }
    const measure = () => { const o = outer.current; if (o && natural.current) setScale(Math.min(1, Math.round((o.clientWidth / natural.current) * 1000) / 1000)); };
    measure();
    const ro = new ResizeObserver(measure);
    if (outer.current) ro.observe(outer.current);
    return () => ro.disconnect();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return scale;
}

export default function RdlLayout({ data: loaded }) {
  const { report, params, key } = useReport();
  const [sorted, setSorted] = useState(null); // { by, data } for the filters it was drawn for
  const [busy, setBusy] = useState(false);
  const [sortErr, setSortErr] = useState('');
  useEffect(() => { setSorted(null); setSortErr(''); }, [loaded, key]);
  const sort = useMemo(() => ({
    busy,
    set: (by) => {
      setBusy(true); setSortErr('');
      api.section(report, 'layout', { ...params, __sort: by })
        .then((r) => setSorted({ by, data: r.data }))
        .catch((e) => setSortErr(e.message))
        .finally(() => setBusy(false));
    },
  }), [busy, report, params]);
  const data = sorted?.data || loaded;
  useEffect(() => { drawn = data; return () => { if (drawn === data) drawn = null; }; }, [data]);
  const [theme, setTheme] = useTheme();
  THEMED = !theme.rdlOriginal;
  const outer = useRef(null), inner = useRef(null);
  const scale = useFit(outer, inner, [data]);
  const [fit, setFit] = useState(null); // null = automatic: fit when it stays readable (60 % or more)
  useEffect(() => setFit(null), [data]);
  if (!data?.body) return <p className="note">This report has no design to draw.</p>;
  const fitting = fit ?? scale >= 0.6;
  const zoom = fitting && scale < 1 ? scale : 1;
  return (
    <>
      <div className="rdl-zoom note">
        {scale < 1 && <span>{fitting ? `Shown at ${Math.round(scale * 100)} % to fit the screen.` : 'Actual size: scroll sideways to see all columns.'} <button type="button" className="linkish" onClick={() => setFit(!fitting)}>{fitting ? 'Actual size' : 'Fit to width'}</button></span>}
        <label className="rdl-orig"><input type="checkbox" checked={!!theme.rdlOriginal} onChange={(e) => setTheme({ rdlOriginal: e.target.checked })} /> Original RDL colours</label>
      </div>
      {sortErr && <p className="note sec-err" role="alert">Could not sort: {sortErr}</p>}
      <SortContext.Provider value={report ? sort : null}>
      <div className="scroll rdl-scroll" ref={outer}>
        <div className={'rdl-page' + (THEMED ? '' : ' orig')} ref={inner} style={{ minWidth: data.width || undefined, zoom: zoom !== 1 ? zoom : undefined }}>
          {data.header && <div className="rdl-header" style={boxCss(data.header.st)}><Band items={data.header.items} /></div>}
          <div className="rdl-body" style={boxCss(data.body.st)}><Band items={data.body.items} /></div>
          {data.footer && <div className="rdl-footer" style={boxCss(data.footer.st)}><Band items={data.footer.items} /></div>}
        </div>
      </div>
      </SortContext.Provider>
      {data.warnings?.length > 0 && <details className="note"><summary>{data.warnings.length} expression note{data.warnings.length > 1 ? 's' : ''}</summary><ul>{data.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details>}
    </>
  );
}

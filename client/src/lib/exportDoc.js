// What is on screen -> the export document the server turns into CSV / Excel / PDF / HTML (or mails).
// Reads the drawn tables themselves, so an export always matches the screen: the user's column choices,
// the open drill-downs, the RDL design's spans and colours, a template's sections.
import I18N from './i18n.js';
const SKIP = '.sec-foot,.skel,.pv-pick,.pv-actions,.exp,.showsql,details.note,button.rdl-tg,button.rdl-us,.rdl-zoom,.legend,nav,.tpl-bar,form';

let px;
const hexCache = new Map();
/** any CSS colour the browser computed (rgb(), oklab(), color(srgb ...)) -> '#rrggbb', '' when transparent */
function rgbHex(c) {
  c = String(c || '');
  if (!/^rgba?\(/.test(c) && c && c !== 'transparent') {
    if (!hexCache.has(c)) {
      px = px || Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      px.clearRect(0, 0, 1, 1); px.fillStyle = '#000'; px.fillStyle = c; px.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = px.getImageData(0, 0, 1, 1).data;
      hexCache.set(c, a < 26 ? '' : '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join(''));
    }
    return hexCache.get(c);
  }
  const m = c.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
  if (!m || (m[4] != null && Number(m[4]) < 0.1)) return '';
  return '#' + [m[1], m[2], m[3]].map((x) => Number(x).toString(16).padStart(2, '0')).join('');
}
const visible = (el) => !!(el.offsetParent || el.getClientRects().length) && !el.closest('[hidden]');

/** a figure shown in the picked locale (6.005.092,50 € · 6 005 092,50 · 1,234.00 د.إ) back in the app's own form, so exports keep numbers */
function toAppDigits(s) {
  const f = I18N.format();
  if (!f) return s;
  let x = f.currency_symbol ? s.split(f.currency_symbol).join('').trim() : s;
  const ts = f.thousands_sep || '', ds = f.decimal_sep || '.';
  if (ds !== '.') { x = (ts ? x.split(ts).join('\u0001') : x).replace(/\u00a0|\u202f/g, '\u0001').split(ds).join('.').split('\u0001').join(','); }
  else if (ts && ts !== ',') x = x.split(ts).join(',');
  return x.replace(/^(\(?-?)\s+/, '$1');
}

/** "12,34,567.00" -> 1234567 with format #,##0.00; "12.5%" -> 0.125 with 0.0%; "(5.00)" -> -5 */
export function parseNumber(t) {
  const s = toAppDigits(String(t).trim());
  const m = s.match(/^(\()?(-)?(₹\s?)?(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d+)?(\))?(%)?$/);
  if (!m || (m[1] && !m[6]) || (!m[1] && m[6])) return null;
  let n = Number((m[4] + (m[5] || '')).replace(/,/g, ''));
  if (m[1] || m[2]) n = -n;
  const dec = m[5] ? m[5].length - 1 : 0;
  const body = (m[4].includes(',') ? '#,##0' : '0') + (dec ? '.' + '0'.repeat(dec) : '');
  if (m[7]) return { n: n / 100, nf: body.replace('#,##', '') + '%' };
  return { n, nf: m[1] ? `${body};(${body})` : body };
}

const IND = { TriangleUp: '▲', TriangleDown: '▼', TriangleDash: '▬', ArrowUp: '▲', ArrowDown: '▼' };
function cellText(td) {
  const svg = td.querySelector('svg.rdl-ind');
  if (svg && !td.innerText.trim()) return IND[svg.getAttribute('aria-label')] || '●';
  const c = td.cloneNode(true);
  c.querySelectorAll('button.rdl-tg, button.rdl-us, .sr-only').forEach((x) => x.remove());
  // innerText of a detached node has no layout: rebuild lines from the paragraphs
  const paras = c.querySelectorAll('.rdl-p');
  if (paras.length) return [...paras].map((p) => p.textContent.replace(/ /g, ' ')).join('\n').replace(/\s+$/, '');
  return td.innerText.replace(/ /g, ' ').trim();
}

function tableBlock(table, title) {
  const rows = [];
  for (const tr of table.rows) {
    if (!visible(tr)) continue;
    const head = tr.parentElement.tagName === 'THEAD' || [...tr.cells].every((c) => c.tagName === 'TH');
    const cells = [...tr.cells].map((td) => {
      const cs = getComputedStyle(td);
      // the design colours its text runs, not the cell: take the first run that has text
      const run = [...td.querySelectorAll('.rdl-p span')].find((x) => x.textContent.trim());
      const rs = run ? getComputedStyle(run) : cs;
      const t = cellText(td);
      const num = td.rowSpan === 1 && !/\n/.test(t) ? parseNumber(t) : null;
      const svg = td.querySelector('svg.rdl-ind path,svg.rdl-ind rect,svg.rdl-ind circle');
      const align = cs.textAlign === 'center' ? 'center' : cs.textAlign === 'right' || cs.textAlign === 'end' ? 'right' : '';
      return {
        t, ...(num ? num : {}), cs: td.colSpan, rs: td.rowSpan,
        bg: rgbHex(cs.backgroundColor), color: svg ? rgbHex(getComputedStyle(svg).fill) : rgbHex(rs.color),
        bold: Number(rs.fontWeight) >= 600, italic: rs.fontStyle === 'italic',
        align: align || (td.querySelector('.rdl-p') ? rgbAlign(td) : ''),
      };
    });
    rows.push({ head, cells });
  }
  const cols = [...table.querySelectorAll(':scope > colgroup > col')].map((c) => c.getBoundingClientRect().width || parseFloat(c.style.width) || 80);
  return { type: 'table', title, cols, rows };
}
const rgbAlign = (td) => { const a = getComputedStyle(td.querySelector('.rdl-p')).textAlign; return a === 'right' || a === 'center' ? a : ''; };

function kpisBlock(el) {
  const items = [...el.querySelectorAll('.kpi')].map((k) => [k.querySelector('span')?.innerText || '', k.querySelector('b')?.innerText || '']);
  return items.length ? { type: 'table', title: '', cols: [220, 160], rows: items.map(([a, b]) => ({ head: false, cells: [{ t: a, bold: true }, { t: b, ...(parseNumber(b) || {}), align: 'right' }] })) } : null;
}

/** blocks of one area of the screen (a section body, the design view, a view) */
export function blocksOf(root) {
  const out = [];
  const found = [...root.querySelectorAll('table, .rdl-tb, .kpis')].filter((el) => visible(el) && !el.closest(SKIP) && !el.parentElement.closest('table, .rdl-tb, .kpis'));
  for (const el of found) {
    if (el.tagName === 'TABLE') out.push(tableBlock(el, ''));
    else if (el.classList.contains('kpis')) { const k = kpisBlock(el); if (k) out.push(k); }
    else {
    // a free textbox of the design
      const t = cellText(el).trim();
      if (t) { const cs = getComputedStyle(el.querySelector('.rdl-p span') || el); out.push({ type: 'text', text: t, bold: Number(cs.fontWeight) >= 600, size: Math.round(parseFloat(cs.fontSize) * 0.75) || 10, color: rgbHex(cs.color) }); }
    }
  }
  return out;
}

/** the filters as one line ("Select Month: November · Select Site: All") */
export function filtersLine() {
  const f = document.querySelector('form.filters');
  if (!f) return '';
  return [...f.querySelectorAll('label')].map((l) => {
    const x = l.querySelector('select, input');
    if (!x) return '';
    const v = x.tagName === 'SELECT' ? x.selectedOptions[0]?.text : x.value;
    return `${l.childNodes[0]?.textContent?.trim() || ''}: ${v || '—'}`;
  }).filter(Boolean).join(' · ');
}

const sectionTitle = (sec) => sec.querySelector(':scope > h2')?.innerText.trim() || '';

/** one section (its body) */
/** Exports are printed on white paper: read the screen in the light theme, whatever the user sees. */
function onPaper(fn) {
  const el = document.documentElement, was = el.dataset.theme;
  if (was === 'light') return fn();
  el.dataset.theme = 'light';
  try { return fn(); } finally { if (was) el.dataset.theme = was; else delete el.dataset.theme; }
}
export function sectionDoc(sec, reportTitle) { return onPaper(() => sectionDoc0(sec, reportTitle)); }
export function reportDoc(page, title) { return onPaper(() => reportDoc0(page, title)); }
function sectionDoc0(sec, reportTitle) {
  const title = sectionTitle(sec);
  return { title: reportTitle ? `${reportTitle}: ${title}` : title, subtitle: filtersLine(), blocks: blocksOf(sec.querySelector(':scope > div') || sec) };
}

/** the whole report page: every open section, in page order */
function reportDoc0(page, title) {
  const blocks = [];
  const k = [...page.querySelectorAll('.kpis')].find((x) => !x.closest('.coll') && visible(x));
  if (k && kpisBlock(k)) blocks.push({ type: 'text', text: 'Headline figures', bold: true, size: 12 }, kpisBlock(k));
  for (const sec of page.querySelectorAll('.coll')) {
    if (sec.classList.contains('shut') || ['files', 'reconcile'].includes(sec.id) || sec.parentElement.closest('.coll')) continue;
    const b = blocksOf(sec.querySelector(':scope > div') || sec);
    if (!b.length) continue;
    blocks.push({ type: 'text', text: sectionTitle(sec), bold: true, size: 12 }, ...b);
  }
  return { title, subtitle: filtersLine(), blocks };
}

// Excel file of a report's design ("Report (as designed in the RDL)"), laid out like the SSRS Excel export:
//   the page grid (margins, title, table) becomes sheet columns and rows, cells keep the RDL's number formats, fonts,
//   fills and borders, numbers and dates stay real values, and closed drill-downs are folded rows (Excel's outline + / -).
//   design = { data: what shared/rdl/render.js drew, open: { <tablix name>: [open drill-down keys] }, name }
import ExcelJS from 'exceljs';

const NAMED = Object.fromEntries(`aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgrey:a9a9a9 darkgreen:006400 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 grey:808080 green:008000 greenyellow:adff2f honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgreen:90ee90 lightgray:d3d3d3 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32`.split(' ').map((x) => x.split(':')));
const argb = (c) => {
  const v = String(c || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return 'FF' + v.slice(1).toUpperCase();
  if (/^#[0-9a-f]{8}$/i.test(v)) return v.slice(1).toUpperCase(); // SSRS #AARRGGBB
  const n = NAMED[v.toLowerCase()];
  return n ? 'FF' + n.toUpperCase() : null;
};
const pt = (v, d) => { const m = String(v ?? '').match(/^([\d.]+)\s*(pt|px|in|cm|mm)?$/i); return m ? +m[1] * ({ px: 0.75, in: 72, cm: 28.35, mm: 2.835 }[(m[2] || 'pt').toLowerCase()] || 1) : d; };
const BORDER = { Solid: 'thin', Dotted: 'dotted', Dashed: 'dashed', Double: 'double', DashDot: 'dashDot', DashDotDot: 'dashDotDot' };

/** RDL Format -> Excel number format, as SSRS writes it. undefined = General */
export function excelFormat(f, isDate) {
  f = String(f || '');
  const L = '[$-010409]';
  if (isDate) {
    const std = { d: 'dd-mm-yyyy', D: 'dddd, dd mmmm yyyy', '': 'dd-mm-yyyy hh:mm:ss', G: 'dd-mm-yyyy hh:mm:ss', g: 'dd-mm-yyyy hh:mm', t: 'hh:mm AM/PM', T: 'hh:mm:ss AM/PM' };
    return L + (std[f] ?? f.replace(/M/g, 'm').replace(/H/g, 'h').replace(/tt?/g, 'AM/PM').replace(/'/g, '"'));
  }
  if (!f) return undefined;
  const m = f.match(/^([CDFGNP])(\d*)$/i);
  if (m) {
    const k = m[1].toUpperCase(), d = m[2] === '' ? 2 : +m[2], dec = d ? '.' + '0'.repeat(d) : '';
    if (k === 'G') return undefined;
    if (k === 'D') return L + '0'.repeat(Math.max(1, m[2] === '' ? 1 : d));
    return L + (k === 'F' ? '0' + dec : k === 'P' ? '0' + dec + '%' : (k === 'C' ? '"₹"' : '') + '#,##0' + dec);
  }
  return /^[#0,.%;()\-+" A-Za-z₹$]+$/.test(f) ? L + f : undefined;
}

const INDICATOR = { TriangleUp: '▲', TriangleDown: '▼', TriangleDash: '▬', ArrowUp: '▲', ArrowDown: '▼' };
/** value, number format and style of a drawn textbox / cell */
function cellOf(c) {
  if (!c || c.hidden) return null;
  if (c.kind === 'ind') return { value: c.state ? INDICATOR[c.state.icon] || '●' : null, st: { ...c.st, Color: c.state?.color }, p: { TextAlign: 'Center' }, run: {} };
  if (c.kind === 'rect') { const list = (c.items || []).map(cellOf).filter(Boolean); return { ...(list[0] || { p: {}, run: {} }), value: list.length > 1 ? list.map((x) => x.value ?? '').join('\n') : list[0]?.value ?? null, st: { ...list[0]?.st, ...c.st } }; }
  if (c.kind === 'nested') return { value: c.note || null, st: {}, p: {}, run: {} };
  const paras = c.paras || [], runs = paras.flatMap((p) => p.runs), p = paras[0]?.st || {}, one = runs.length === 1 ? runs[0] : null;
  const run = (runs.find((r) => r.t !== '') || runs[0])?.st || {}, st = c.st || {};
  const f = one ? one.st?.Format || p.Format || st.Format || '' : '';
  if (one?.err) return { value: { error: '#VALUE!' }, st, p, run };
  if (one?.n != null) return { value: one.n, fmt: excelFormat(f), st, p, run };
  if (one?.d) return { value: new Date(one.d), fmt: excelFormat(f, true), st, p, run };
  const text = paras.map((x) => x.runs.map((r) => r.t).join('')).join('\n');
  return { value: text === '' ? null : text, st, p, run };
}

function styleOf(x) {
  const { st = {}, p = {}, run = {} } = x, pick = (k) => run[k] || p[k] || st[k];
  const out = { font: { name: pick('FontFamily') || 'Arial', size: pt(pick('FontSize'), 10), bold: /^(SemiBold|Bold|ExtraBold|Heavy|[6-9]00)$/.test(pick('FontWeight') || ''), italic: pick('FontStyle') === 'Italic',
    underline: pick('TextDecoration') === 'Underline', color: { argb: argb(pick('Color')) || 'FF000000' } } };
  const bg = st.BackgroundColor && !/^(transparent|no color)$/i.test(st.BackgroundColor) ? argb(st.BackgroundColor) : null;
  if (bg) out.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  const h = { Left: 'left', Center: 'center', Right: 'right', Justify: 'justify' }[p.TextAlign || st.TextAlign];
  out.alignment = { vertical: { Middle: 'middle', Bottom: 'bottom' }[st.VerticalAlign] || 'top', wrapText: true, ...(h ? { horizontal: h } : {}) };
  const border = {};
  for (const [k, side] of [['bt', 'top'], ['bb', 'bottom'], ['bl', 'left'], ['br', 'right']]) {
    const b = { ...st.b, ...Object.fromEntries(Object.entries(st[k] || {}).filter(([, v]) => v)) };
    if (!BORDER[b.Style]) continue;
    const w = pt(b.Width, 1);
    border[side] = { style: b.Style === 'Solid' && w >= 2.25 ? 'thick' : b.Style === 'Solid' && w >= 1.5 ? 'medium' : BORDER[b.Style], color: { argb: argb(b.Color) || 'FF000000' } };
  }
  if (Object.keys(border).length) out.border = border;
  if (x.fmt) out.numFmt = x.fmt;
  return out;
}

/** page items with absolute positions (rectangles opened up), hidden ones left out */
function flat(items, dx = 0, dy = 0, out = []) {
  for (const it of items || []) {
    if (it.hidden) continue;
    if (it.type === 'rect') flat(it.items, dx + it.left, dy + it.top, out);
    else if (it.type !== 'line') out.push({ ...it, left: it.left + dx, top: it.top + dy });
  }
  return out;
}

/** page grid: distinct edges, 1.5 px apart or more */
function edges(list) {
  const out = [];
  for (const e of [0, ...list].sort((a, b) => a - b)) if (!out.length || e - out[out.length - 1] > 1.5) out.push(e);
  return out;
}

export function designCells(data) {
  return flat([...(data?.header?.items || []), ...(data?.body?.items || [])]).reduce((n, it) => n + (it.type === 'tablix' ? (it.rows || []).reduce((t, r) => t + r.cells.length, 0) : 1), 0);
}

export async function designXlsx({ data, open = {}, name }) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet(String(name || 'Report').replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Report', { properties: { outlineProperties: { summaryBelow: false, summaryRight: false } } });
  const head = flat(data.header?.items), hh = head.length ? data.header.height || 0 : 0;
  const items = [...head, ...flat(data.body?.items, 0, hh)];

  // ---- columns: every left / right edge of the design
  const xs = [];
  for (const it of items) {
    xs.push(it.left);
    if (it.type === 'tablix' && it.cols && it.noRows == null) { let x = it.left; for (const w of it.cols) xs.push((x += w)); } else xs.push(it.left + it.width);
  }
  const X = edges(xs);
  const colAt = (x) => { let k = 0; for (let i = 1; i < X.length; i++) if (Math.abs(X[i] - x) < Math.abs(X[k] - x)) k = i; return k + 1; };
  X.slice(1).forEach((x, i) => { ws.getColumn(i + 1).width = Math.max(0.5, Math.round(((x - X[i]) / 7) * 100) / 100); });

  const styles = new Map(); // same look = same style object
  const put = (r, c, r2, c2, x) => {
    if (!x) return;
    const k = JSON.stringify([x.st, x.p, x.run, x.fmt]);
    if (!styles.has(k)) styles.set(k, styleOf(x));
    const s = styles.get(k);
    for (let i = r; i <= r2; i++) for (let j = c; j <= c2; j++) ws.getCell(i, j).style = s;
    if (r2 > r || c2 > c) ws.mergeCellsWithoutStyle(r, c, r2, c2);
    if (x.value != null) ws.getCell(r, c).value = x.value;
  };

  // ---- rows: items whose boxes overlap vertically form a band; a table grows and pushes the next band down
  const bands = [];
  for (const it of [...items].sort((a, b) => a.top - b.top || a.left - b.left)) {
    const b = bands[bands.length - 1];
    if (b && it.top < b.bottom - 2) { b.items.push(it); b.bottom = Math.max(b.bottom, it.top + it.height); } else bands.push({ top: it.top, bottom: it.top + it.height, items: [it] });
  }
  let row = 1, y = 0;
  const heights = new Map(), setH = (r, px) => heights.set(r, Math.max(heights.get(r) || 0, px));
  for (const b of bands) {
    if (b.top - y > 1.5) setH(row++, b.top - y); // the gap above
    let rows = 1;
    for (const it of b.items) {
      const c0 = colAt(it.left);
      if (it.type !== 'tablix') {
        const x = it.type === 'textbox' ? cellOf(it) : it.type === 'indicator' ? cellOf({ ...it, kind: 'ind' }) : { value: it.title || it.note || null, st: {}, p: {}, run: {} };
        put(row, c0, row, Math.max(c0, colAt(it.left + it.width) - 1), x);
        if (b.items.length === 1 || it.type === 'textbox') setH(row, Math.min(it.height, 400));
        continue;
      }
      if (it.noRows != null) { put(row, c0, row, Math.max(c0, colAt(it.left + it.width) - 1), { value: it.noRows || null, st: {}, p: {}, run: {} }); continue; }
      const colX = [it.left]; for (const w of it.cols) colX.push(colX[colX.length - 1] + w);
      const isOpen = new Set(open[it.name] || []), busy = [];
      it.rows.forEach((r, i) => {
        let c = 0;
        for (const cell of r.cells) {
          while (busy[i]?.has(c)) c++;
          const cs = cell.cs || 1, rs = Math.min(cell.rs || 1, it.rows.length - i);
          for (let k = 1; k < rs; k++) { const s = (busy[i + k] ||= new Set()); for (let j = 0; j < cs; j++) s.add(c + j); }
          const from = colAt(colX[c]), to = colAt(colX[Math.min(c + cs, colX.length - 1)]) - 1;
          put(row + i, from, row + i + rs - 1, Math.max(from, to), cellOf(cell.c));
          c += cs;
        }
        setH(row + i, r.h);
        if (r.tg?.length) { const R = ws.getRow(row + i); R.outlineLevel = Math.min(7, r.tg.length); if (!r.tg.every((k) => isOpen.has(k))) R.hidden = true; }
      });
      rows = Math.max(rows, it.rows.length);
    }
    row += rows; y = b.bottom;
  }
  for (const [r, h] of heights) ws.getRow(r).height = Math.round(h * 0.75 * 100) / 100;
  // page footer (print time ...) = the sheet's own footer, as SSRS does
  const foot = flat(data.footer?.items).map((it) => cellOf(it)?.value).filter((v) => v != null).map((v) => (v instanceof Date ? v.toISOString().slice(0, 16).replace('T', ' ') : v.error || String(v)));
  if (foot.length) ws.headerFooter.oddFooter = '&L' + foot.join('   ').replace(/&/g, '&&').slice(0, 200);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

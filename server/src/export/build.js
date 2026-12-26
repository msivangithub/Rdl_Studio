// Export of whatever is on screen (a report, a section, a view): the browser sends the tables as it shows
// them (spans, colours, the user's columns, open drill-downs) and this writes CSV, Excel, PDF or HTML.
//   doc = { title, subtitle, blocks: [ {type:'text', text, bold, size, color} |
//           {type:'table', title, cols:[px], rows:[{head, cells:[{t, n, nf, cs, rs, bg, color, bold, italic, align}]}]} ] }
import ExcelJS from 'exceljs';
import PdfPrinter from 'pdfmake';
import { designXlsx, designCells } from './design.js';

const MAX_CELLS = 400000;
export const FORMATS = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf', html: 'text/html; charset=utf-8' };

/** check and tidy what the browser sent */
export function cleanDoc(doc) {
  if (!doc || !Array.isArray(doc.blocks)) throw Object.assign(new Error('Nothing to export'), { status: 400 });
  let cells = 0;
  const str = (v, n = 32000) => (v == null ? '' : String(v).slice(0, n));
  const col = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v.toLowerCase() : '');
  const blocks = doc.blocks.slice(0, 500).map((b) => {
    if (b?.type === 'text') return { type: 'text', text: str(b.text, 4000), bold: !!b.bold, size: Math.min(28, Math.max(6, Number(b.size) || 10)), color: col(b.color) };
    if (b?.type !== 'table' || !Array.isArray(b.rows)) return null;
    const rows = b.rows.slice(0, 100000).map((r) => ({
      head: !!r.head,
      cells: (Array.isArray(r.cells) ? r.cells : []).slice(0, 500).map((c) => {
        cells++;
        const n = typeof c.n === 'number' && Number.isFinite(c.n) ? c.n : undefined;
        return { t: str(c.t), n, nf: n != null ? str(c.nf, 40) : '', cs: Math.min(200, Math.max(1, c.cs | 0 || 1)), rs: Math.min(5000, Math.max(1, c.rs | 0 || 1)),
          bg: col(c.bg), color: col(c.color), bold: !!c.bold, italic: !!c.italic, align: ['left', 'center', 'right'].includes(c.align) ? c.align : '' };
      }),
    }));
    return { type: 'table', title: str(b.title, 300), cols: (Array.isArray(b.cols) ? b.cols : []).slice(0, 500).map((w) => Math.min(2000, Math.max(8, Number(w) || 80))), rows };
  }).filter(Boolean);
  if (cells > MAX_CELLS) throw Object.assign(new Error(`Too much to export (${cells.toLocaleString('en-IN')} cells, limit ${MAX_CELLS.toLocaleString('en-IN')})`), { status: 413 });
  // the drawn RDL design (section "Report (as designed)"): Excel is then laid out like the SSRS export
  const design = doc.design?.data?.body && typeof doc.design === 'object' ? { data: doc.design.data, open: doc.design.open || {}, name: str(doc.design.name, 200) } : null;
  if (design && designCells(design.data) > MAX_CELLS) throw Object.assign(new Error(`Too much to export (limit ${MAX_CELLS.toLocaleString('en-IN')} cells). Narrow the filters.`), { status: 413 });
  return { ...(design ? { design } : {}), title: str(doc.title, 300) || 'Report', subtitle: str(doc.subtitle, 600), blocks };
}

/** cells placed on a full grid: grid[r][c] = {cell} at its top-left, 'x' where a span covers */
function place(rows) {
  const grid = [];
  rows.forEach((r, ri) => {
    grid[ri] ||= [];
    let c = 0;
    for (const cell of r.cells) {
      while (grid[ri][c]) c++;
      for (let i = 0; i < cell.rs; i++) for (let j = 0; j < cell.cs; j++) { grid[ri + i] ||= []; grid[ri + i][c + j] = i || j ? 'x' : { ...cell, head: r.head }; }
      c += cell.cs;
    }
  });
  const width = Math.max(0, ...grid.map((r) => r.length));
  return { grid: grid.map((r) => Array.from({ length: width }, (_, i) => r[i] || null)), width };
}

export function toCsv(doc) {
  const q = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [[doc.title], ...(doc.subtitle ? [[doc.subtitle]] : []), []];
  for (const b of doc.blocks) {
    if (b.type === 'text') { lines.push([b.text]); continue; }
    if (b.title) lines.push([b.title]);
    for (const r of place(b.rows).grid) lines.push(r.map((c) => (c && c !== 'x' ? (c.n != null ? c.n : c.t) : '')));
    lines.push([]);
  }
  return '﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n');
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function toHtml(doc) {
  const out = [`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(doc.title)}</title>
<style>body{font:13px/1.35 Arial,Helvetica,sans-serif;color:#111;margin:16px}h1{font-size:18px;margin:0 0 4px}.sub{color:#555;margin:0 0 14px}h2{font-size:15px;margin:18px 0 6px}
table{border-collapse:collapse;margin:4px 0 12px}td,th{border:1px solid #c9c9c9;padding:3px 6px;vertical-align:top;white-space:pre-wrap;text-align:left}th{background:#f2f2f2}.wrap{overflow-x:auto}
@media print{.wrap{overflow:visible}}</style></head><body><h1>${esc(doc.title)}</h1>${doc.subtitle ? `<p class="sub">${esc(doc.subtitle)}</p>` : ''}`];
  for (const b of doc.blocks) {
    if (b.type === 'text') { out.push(`<p style="${b.bold ? 'font-weight:700;' : ''}font-size:${b.size}pt${b.color ? ';color:' + b.color : ''}">${esc(b.text)}</p>`); continue; }
    if (b.title) out.push(`<h2>${esc(b.title)}</h2>`);
    out.push('<div class="wrap"><table>');
    if (b.cols.length) out.push('<colgroup>' + b.cols.map((w) => `<col style="width:${w}px">`).join('') + '</colgroup>');
    for (const r of b.rows) {
      out.push('<tr>' + r.cells.map((c) => {
        const tag = r.head ? 'th' : 'td';
        const st = [c.bg && `background:${c.bg}`, c.color && `color:${c.color}`, c.bold && 'font-weight:700', c.italic && 'font-style:italic', c.align && `text-align:${c.align}`].filter(Boolean).join(';');
        return `<${tag}${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${st ? ` style="${st}"` : ''}>${esc(c.t)}</${tag}>`;
      }).join('') + '</tr>');
    }
    out.push('</table></div>');
  }
  out.push(`<p class="sub">Exported ${esc(new Date().toISOString().replace('T', ' ').slice(0, 16))} UTC</p></body></html>`);
  return out.join('\n');
}

const argb = (hex) => 'FF' + hex.slice(1).toUpperCase();
/** Excel number format from the text the screen shows (12,34,567.00 -> #,##0.00; 12.5% -> 0.0%) */
const xlFormat = (nf) => (nf && /^[#0,.%;()\-" A-Za-z₹]+$/.test(nf) ? nf : undefined);

export async function toXlsx(doc) {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  const ws = wb.addWorksheet(doc.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Report', { views: [{ state: 'normal' }] });
  let row = 1;
  ws.getCell(row, 1).value = doc.title; ws.getCell(row, 1).font = { bold: true, size: 14 }; row++;
  if (doc.subtitle) { ws.getCell(row, 1).value = doc.subtitle; ws.getCell(row, 1).font = { color: { argb: 'FF555555' } }; row++; }
  row++;
  const widths = [];
  for (const b of doc.blocks) {
    if (b.type === 'text') { const c = ws.getCell(row, 1); c.value = b.text; c.font = { bold: b.bold, size: b.size, ...(b.color ? { color: { argb: argb(b.color) } } : {}) }; row++; continue; }
    if (b.title) { ws.getCell(row, 1).value = b.title; ws.getCell(row, 1).font = { bold: true, size: 12 }; row++; }
    const { grid } = place(b.rows);
    b.cols.forEach((w, i) => { widths[i] = Math.max(widths[i] || 0, w); });
    grid.forEach((r, ri) => {
      let lines = 1;
      r.forEach((c, ci) => {
        if (!c || c === 'x') return;
        const cell = ws.getCell(row + ri, ci + 1);
        cell.value = c.n != null ? c.n : c.t;
        if (c.n != null && xlFormat(c.nf)) cell.numFmt = xlFormat(c.nf);
        cell.font = { bold: c.bold || c.head, italic: c.italic, ...(c.color ? { color: { argb: argb(c.color) } } : {}) };
        if (c.bg) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(c.bg) } };
        else if (c.head) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
        cell.alignment = { vertical: 'top', wrapText: /\n/.test(c.t), ...(c.align ? { horizontal: c.align } : {}) };
        cell.border = { top: { style: 'thin', color: { argb: 'FFC9C9C9' } }, left: { style: 'thin', color: { argb: 'FFC9C9C9' } }, bottom: { style: 'thin', color: { argb: 'FFC9C9C9' } }, right: { style: 'thin', color: { argb: 'FFC9C9C9' } } };
        if (c.cs > 1 || c.rs > 1) ws.mergeCells(row + ri, ci + 1, row + ri + c.rs - 1, ci + c.cs);
        if (c.rs === 1) lines = Math.max(lines, String(c.t).split('\n').length);
      });
      if (lines > 1) ws.getRow(row + ri).height = 15 * lines;
    });
    row += grid.length + 1;
  }
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = Math.max(4, Math.min(60, Math.round(w / 7))); });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const printer = new PdfPrinter({ Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' } });
const pdfText = (s) => String(s ?? '').replace(/₹/g, 'Rs.').replace(/▲/g, '^').replace(/▼/g, 'v').replace(/▬/g, '-').replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff–—‘’“”•…]/g, '?');

export function toPdf(doc) {
  const blocksPx = doc.blocks.filter((b) => b.type === 'table').map((b) => b.cols.reduce((a, w) => a + w, 0) || 600);
  const widest = Math.max(600, ...blocksPx);
  const landscape = widest > 760;
  const pageW = (landscape ? 842 : 595) - 60; // A4 minus margins, in pt
  const content = [{ text: pdfText(doc.title), bold: true, fontSize: 14, margin: [0, 0, 0, 2] }];
  if (doc.subtitle) content.push({ text: pdfText(doc.subtitle), color: '#555555', fontSize: 9, margin: [0, 0, 0, 8] });
  for (const b of doc.blocks) {
    if (b.type === 'text') { content.push({ text: pdfText(b.text), bold: b.bold, fontSize: Math.min(14, b.size), color: b.color || undefined, margin: [0, 1, 0, 1] }); continue; }
    if (b.title) content.push({ text: pdfText(b.title), bold: true, fontSize: 11, margin: [0, 8, 0, 3] });
    const { grid, width } = place(b.rows);
    if (!width) continue;
    const px = b.cols.length === width ? b.cols : Array.from({ length: width }, () => 80);
    const total = px.reduce((a, w) => a + w, 0);
    const scale = Math.min(0.75, pageW / total); // px -> pt, shrunk to the page
    const fontSize = Math.max(5, Math.min(9, 9 * (scale / 0.75)));
    const body = grid.map((r) => r.map((c) => {
      if (c === 'x' || !c) return c === 'x' ? {} : { text: '' };
      return { text: pdfText(c.t), colSpan: c.cs > 1 ? c.cs : undefined, rowSpan: c.rs > 1 ? c.rs : undefined, bold: c.bold || c.head, italics: c.italic,
        fillColor: c.bg || (c.head ? '#f2f2f2' : undefined), color: c.color || undefined, alignment: c.align || (c.n != null ? 'right' : 'left') };
    }));
    const headerRows = b.rows.findIndex((r) => !r.head);
    content.push({ table: { widths: px.map((w) => Math.max(6, w * scale - 4)), body, headerRows: headerRows > 0 && headerRows < 4 ? headerRows : 0, dontBreakRows: true },
      layout: { hLineColor: () => '#c9c9c9', vLineColor: () => '#c9c9c9', hLineWidth: () => 0.5, vLineWidth: () => 0.5, paddingLeft: () => 2, paddingRight: () => 2, paddingTop: () => 1, paddingBottom: () => 1 },
      fontSize, margin: [0, 0, 0, 8] });
  }
  const pdf = printer.createPdfKitDocument({
    pageSize: 'A4', pageOrientation: landscape ? 'landscape' : 'portrait', pageMargins: [30, 30, 30, 34],
    defaultStyle: { font: 'Helvetica', fontSize: 9 }, content,
    footer: (page, pages) => ({ text: `${pdfText(doc.title)} · page ${page} of ${pages}`, alignment: 'center', fontSize: 7, color: '#777777', margin: [0, 10, 0, 0] }),
    info: { title: pdfText(doc.title) },
  });
  return new Promise((resolve, reject) => {
    const parts = [];
    pdf.on('data', (d) => parts.push(d)); pdf.on('end', () => resolve(Buffer.concat(parts))); pdf.on('error', reject);
    pdf.end();
  });
}

export async function build(format, doc) {
  switch (format) {
    case 'csv': return Buffer.from(toCsv(doc), 'utf8');
    case 'html': return Buffer.from(toHtml(doc), 'utf8');
    case 'xlsx': return doc.design ? designXlsx(doc.design) : toXlsx(doc);
    case 'pdf': return toPdf(doc);
    default: throw Object.assign(new Error('Format must be csv, xlsx, pdf or html'), { status: 400 });
  }
}

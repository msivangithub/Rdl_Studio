// RDL design -> layout definition (layout.json inside report.json). Keeps what SSRS draws:
// page header/body/footer report items with their position, textboxes (paragraphs, text runs, formats,
// styles, expressions), tablix (table / matrix / list: column + row hierarchies, groups, sorting, filters,
// headers, spans, visibility and drill-down toggles), charts, gauges / indicators, rectangles and lines.
// The renderer (render.js) evaluates it against the dataset rows. No database access here.
// Needs a DOMParser: window.DOMParser in the browser, @xmldom/xmldom on the server (ENV in studio.js).
import { ENV } from './studio.js';
import { fieldUse } from './expr.js';

const kids = (el, name) => (el ? [...el.childNodes].filter((c) => c.nodeType === 1 && (!name || c.localName === name)) : []);
const kid = (el, name) => kids(el, name)[0] || null;
const text = (el, name, d = '') => { const c = kid(el, name); return c ? c.textContent : d; };
const path = (el, ...names) => names.reduce((e, n) => kid(e, n), el);

/** RDL size ("1.5in", "2cm", "10pt") -> CSS pixels at 96 dpi */
export function px(v) {
  const m = String(v || '').trim().match(/^(-?[\d.]+)\s*(in|cm|mm|pt|pc|px)?$/i);
  if (!m) return 0;
  const n = parseFloat(m[1]);
  return Math.round(n * ({ in: 96, cm: 37.795, mm: 3.7795, pt: 96 / 72, pc: 16, px: 1 }[(m[2] || 'px').toLowerCase()]) * 100) / 100;
}

const STYLE_KEYS = ['BackgroundColor', 'Color', 'FontFamily', 'FontSize', 'FontWeight', 'FontStyle', 'TextDecoration', 'TextAlign', 'VerticalAlign',
  'Format', 'PaddingLeft', 'PaddingRight', 'PaddingTop', 'PaddingBottom', 'LineHeight', 'WritingMode', 'Direction', 'BackgroundImage',
  'BackgroundGradientType', 'BackgroundGradientEndColor'];
/** <Style> -> {key: value-or-expression}; borders as {b: {Style, Color, Width}, bt, bb, bl, br} */
function style(el) {
  const s = kid(el, 'Style');
  if (!s) return {};
  const out = {};
  for (const k of STYLE_KEYS) { const v = text(s, k, null); if (v != null && v !== '' && k !== 'BackgroundImage') out[k] = v; }
  for (const [tag, key] of [['Border', 'b'], ['TopBorder', 'bt'], ['BottomBorder', 'bb'], ['LeftBorder', 'bl'], ['RightBorder', 'br']]) {
    const b = kid(s, tag);
    if (b) out[key] = { Style: text(b, 'Style', ''), Color: text(b, 'Color', ''), Width: text(b, 'Width', '') };
  }
  return out;
}

const vis = (el) => {
  const v = kid(el, 'Visibility');
  if (!v) return null;
  return { hidden: text(v, 'Hidden', 'false'), toggle: text(v, 'ToggleItem', '') };
};

function textbox(el) {
  const paras = kids(path(el, 'Paragraphs'), 'Paragraph').map((p) => ({
    st: style(p),
    lvl: +text(p, 'ListLevel', '0') || 0,
    list: text(p, 'ListStyle', ''),
    runs: kids(path(p, 'TextRuns'), 'TextRun').map((r) => ({ v: text(r, 'Value', ''), st: style(r) })),
  }));
  const us = kid(el, 'UserSort');
  return { type: 'textbox', name: el.getAttribute('Name'), paras, st: style(el), vis: vis(el), canGrow: text(el, 'CanGrow') === 'true',
    toggleImage: text(path(el, 'ToggleImage'), 'InitialState', ''),
    // interactive sort (the arrows SSRS draws on a header): sort the instances of SortExpressionScope by SortExpression
    ...(us ? { us: { e: text(us, 'SortExpression', ''), scope: text(us, 'SortExpressionScope', '') } } : {}) };
}

function filters(el) {
  return kids(path(el, 'Filters'), 'Filter').map((f) => ({
    e: text(f, 'FilterExpression'), op: text(f, 'Operator', 'Equal'), vals: kids(path(f, 'FilterValues'), 'FilterValue').map((v) => v.textContent),
  }));
}
const sorts = (el) => kids(path(el, 'SortExpressions'), 'SortExpression').map((s) => ({ v: text(s, 'Value'), desc: text(s, 'Direction') === 'Descending' }));

function member(m) {
  const g = kid(m, 'Group');
  const hdr = kid(m, 'TablixHeader');
  return {
    group: g ? { name: g.getAttribute('Name'), exprs: kids(path(g, 'GroupExpressions'), 'GroupExpression').map((x) => x.textContent), filters: filters(g),
      pageBreak: text(path(g, 'PageBreak'), 'BreakLocation', '') } : null,
    sort: sorts(m),
    header: hdr ? { size: px(text(hdr, 'Size')), cell: cellContents(kid(hdr, 'CellContents')) } : null,
    kids: kids(path(m, 'TablixMembers'), 'TablixMember').map(member),
    vis: vis(m),
    hideIfNoRows: text(m, 'HideIfNoRows') === 'true',
  };
}

function cellContents(cc) {
  if (!cc) return null;
  const item = kids(cc).find((c) => c.localName !== 'ColSpan' && c.localName !== 'RowSpan');
  return { cs: +text(cc, 'ColSpan', '1') || 1, rs: +text(cc, 'RowSpan', '1') || 1, item: item ? reportItem(item) : null };
}

function tablix(el) {
  const body = kid(el, 'TablixBody');
  return {
    type: 'tablix', name: el.getAttribute('Name'), dataset: text(el, 'DataSetName'),
    cols: kids(path(body, 'TablixColumns'), 'TablixColumn').map((c) => px(text(c, 'Width'))),
    rows: kids(path(body, 'TablixRows'), 'TablixRow').map((r) => ({ h: px(text(r, 'Height')), cells: kids(path(r, 'TablixCells'), 'TablixCell').map((c) => cellContents(kid(c, 'CellContents'))) })),
    corner: kids(path(el, 'TablixCorner', 'TablixCornerRows'), 'TablixCornerRow').map((r) => kids(r, 'TablixCornerCell').map((c) => cellContents(kid(c, 'CellContents')))),
    colH: kids(path(el, 'TablixColumnHierarchy', 'TablixMembers'), 'TablixMember').map(member),
    rowH: kids(path(el, 'TablixRowHierarchy', 'TablixMembers'), 'TablixMember').map(member),
    filters: filters(el), sort: sorts(el), noRows: text(el, 'NoRowsMessage', ''), vis: vis(el), st: style(el),
    repeatColHeaders: text(el, 'RepeatColumnHeaders') === 'true',
    // header rows that stay on screen while the body scrolls (FixedColumnHeaders, or FixedData on a column member)
    fixedHeaders: text(el, 'FixedColumnHeaders') === 'true' || [...(el.getElementsByTagNameNS ? el.getElementsByTagNameNS('*', 'FixedData') : [])].some((x) => x.textContent === 'true'),
  };
}

function chart(el) {
  const catMembers = [];
  const walkC = (ms) => { for (const m of kids(ms, 'ChartMember')) { const g = kid(m, 'Group'); if (g) catMembers.push({ name: g.getAttribute('Name'), exprs: kids(path(g, 'GroupExpressions'), 'GroupExpression').map((x) => x.textContent), label: text(m, 'Label', '') }); walkC(path(m, 'ChartMembers')); } };
  walkC(path(el, 'ChartCategoryHierarchy', 'ChartMembers'));
  const serMembers = [];
  const walkS = (ms) => { for (const m of kids(ms, 'ChartMember')) { const g = kid(m, 'Group'); serMembers.push({ name: g?.getAttribute('Name') || '', exprs: g ? kids(path(g, 'GroupExpressions'), 'GroupExpression').map((x) => x.textContent) : [], label: text(m, 'Label', '') }); walkS(path(m, 'ChartMembers')); } };
  walkS(path(el, 'ChartSeriesHierarchy', 'ChartMembers'));
  const series = kids(path(el, 'ChartData', 'ChartSeriesCollection'), 'ChartSeries').map((s) => ({
    name: s.getAttribute('Name'), type: text(s, 'Type', 'Column'), subtype: text(s, 'Subtype', ''),
    y: text(path(kid(path(s, 'ChartDataPoints'), 'ChartDataPoint'), 'ChartDataPointValues'), 'Y', ''),
    color: text(path(kid(path(s, 'ChartDataPoints'), 'ChartDataPoint'), 'Style'), 'Color', ''),
    label: text(path(kid(path(s, 'ChartDataPoints'), 'ChartDataPoint'), 'ChartDataLabel'), 'Visible', 'false') === 'true',
    axis: text(s, 'ValueAxisName', ''),
    legend: text(path(s, 'ChartItemInLegend'), 'LegendText', ''),
    labelFormat: text(path(kid(path(s, 'ChartDataPoints'), 'ChartDataPoint'), 'ChartDataLabel', 'Style'), 'Format', ''),
  }));
  const titleEls = kids(path(el, 'ChartTitles'), 'ChartTitle').map((t) => ({ text: text(t, 'Caption', ''), pos: text(t, 'Position', 'TopCenter'), hidden: text(t, 'Hidden', 'false') === 'true' })).filter((t) => t.text && !t.hidden);
  const titles = titleEls.map((t) => t.text);
  const axis = (a) => ({ title: text(path(a, 'ChartAxisTitle'), 'Caption', ''), format: text(path(a, 'Style'), 'Format', ''), visible: text(a, 'Visible', 'True').toLowerCase() !== 'false',
    min: text(a, 'Minimum', ''), max: text(a, 'Maximum', '') });
  const area = kid(path(el, 'ChartAreas'), 'ChartArea');
  const lg = kid(path(el, 'ChartLegends'), 'ChartLegend');
  const nodata = path(el, 'ChartNoDataMessage');
  return { type: 'chart', name: el.getAttribute('Name'), dataset: text(el, 'DataSetName'), cats: catMembers, sers: serMembers, series, title: titles[0] || '', titles: titleEls.slice(1),
    catAxis: axis(kid(path(area, 'ChartCategoryAxes'), 'ChartAxis')), valAxis: axis(kid(path(area, 'ChartValueAxes'), 'ChartAxis')),
    legend: lg ? { visible: text(lg, 'Hidden', 'false') !== 'true', position: text(lg, 'Position', 'TopRight') } : null,
    palette: text(el, 'Palette', ''), filters: filters(el), noRows: text(el, 'NoRowsMessage', '') || (nodata ? text(nodata, 'Caption', '') : ''), vis: vis(el), st: style(el) };
}

function gauge(el) {
  const ind = el.getElementsByTagNameNS ? [...el.getElementsByTagNameNS('*', 'StateIndicator')][0] : null;
  if (ind) {
    return {
      type: 'indicator', name: el.getAttribute('Name'), value: text(path(ind, 'GaugeInputValue'), 'Value', ''), scope: text(ind, 'TransformationScope', ''),
      transform: text(ind, 'TransformationType', 'Percentage'),
      min: text(path(ind, 'MinimumValue'), 'Value', 'NaN'), max: text(path(ind, 'MaximumValue'), 'Value', 'NaN'),
      states: kids(path(ind, 'IndicatorStates'), 'IndicatorState').map((s) => ({ name: s.getAttribute('Name'), from: text(path(s, 'StartValue'), 'Value', ''), to: text(path(s, 'EndValue'), 'Value', ''),
        color: text(s, 'Color', ''), icon: text(s, 'IndicatorStyle', '') })),
      st: style(el), vis: vis(el),
    };
  }
  const p = el.getElementsByTagNameNS ? [...el.getElementsByTagNameNS('*', 'GaugePointer')][0] : null;
  return { type: 'gauge', name: el.getAttribute('Name'), value: p ? text(path(p, 'GaugeInputValue'), 'Value', '') : '', st: style(el), vis: vis(el) };
}

function reportItem(el) {
  const pos = { top: px(text(el, 'Top')), left: px(text(el, 'Left')), width: px(text(el, 'Width')), height: px(text(el, 'Height')), z: +text(el, 'ZIndex', '0') || 0 };
  let it;
  switch (el.localName) {
    case 'Textbox': it = textbox(el); break;
    case 'Tablix': it = tablix(el); break;
    case 'Chart': it = chart(el); break;
    case 'GaugePanel': it = gauge(el); break;
    case 'Rectangle': it = { type: 'rect', name: el.getAttribute('Name'), items: kids(path(el, 'ReportItems')).map(reportItem).filter(Boolean), st: style(el), vis: vis(el) }; break;
    case 'Line': it = { type: 'line', name: el.getAttribute('Name'), st: style(el) }; break;
    case 'Image': it = { type: 'image', name: el.getAttribute('Name'), source: text(el, 'Source'), value: text(el, 'Value'), st: style(el) }; break;
    case 'Subreport': it = { type: 'subreport', name: el.getAttribute('Name'), report: text(el, 'ReportName') }; break;
    case 'Map': it = { type: 'unsupported', name: el.getAttribute('Name'), what: 'map' }; break;
    default: return null;
  }
  return { ...it, ...pos };
}

/** Parse the RDL text into the layout definition. */
export function parseLayout(rdlText) {
  const doc = new ENV.DOMParser().parseFromString(rdlText, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.localName !== 'Report') throw new Error('not an SSRS report');
  const all = (name) => [...root.getElementsByTagNameNS('*', name)];
  const sectionEl = all('ReportSection')[0] || root;
  const body = kid(sectionEl, 'Body') || all('Body')[0];
  const page = kid(sectionEl, 'Page') || kid(root, 'Page') || all('Page')[0];
  const items = (el) => kids(path(el, 'ReportItems')).map(reportItem).filter(Boolean);
  const band = (el) => (el ? { height: px(text(el, 'Height')), items: items(el), st: style(el), first: text(el, 'PrintOnFirstPage', 'true') !== 'false' } : null);
  const datasets = {};
  for (const d of all('DataSet')) {
    const name = d.getAttribute('Name');
    datasets[name] = {
      fields: kids(path(d, 'Fields'), 'Field').map((f) => ({ name: f.getAttribute('Name'), col: text(f, 'DataField', ''), value: text(f, 'Value', ''),
        type: [...f.childNodes].filter((c) => c.nodeType === 1 && c.localName === 'TypeName').map((c) => c.textContent)[0] || '' })),
      filters: filters(d),
    };
  }
  const params = all('ReportParameter').map((p) => ({ name: p.getAttribute('Name'), type: text(p, 'DataType', 'String'), multi: text(p, 'MultiValue') === 'true', prompt: text(p, 'Prompt', p.getAttribute('Name')), hidden: text(p, 'Hidden') === 'true' }));
  const variables = kids(path(root, 'Variables'), 'Variable').map((v) => ({ name: v.getAttribute('Name'), value: text(v, 'Value', '') }));
  const layout = {
    v: 1,
    width: px(text(sectionEl, 'Width') || text(root, 'Width')),
    body: { height: px(text(body, 'Height')), items: items(body), st: style(body) },
    header: band(kid(page, 'PageHeader')),
    footer: band(kid(page, 'PageFooter')),
    page: { width: px(text(page, 'PageWidth', '8.5in')), height: px(text(page, 'PageHeight', '11in')), landscape: px(text(page, 'PageWidth', '8.5in')) > px(text(page, 'PageHeight', '11in')) },
    datasets, params, variables,
    language: text(root, 'Language', ''),
    code: !!text(root, 'Code', ''),
  };
  layout.regions = regions(layout);
  return layout;
}

/** data regions (tablix / chart / indicator outside a tablix) and the datasets the layout needs */
function regions(layout) {
  const out = [];
  const walk = (items, where) => { for (const it of items || []) { if (it.type === 'tablix' || it.type === 'chart') out.push({ name: it.name, type: it.type, dataset: it.dataset, where }); if (it.type === 'rect') walk(it.items, where); } };
  walk(layout.body.items, 'body');
  walk(layout.header?.items, 'header');
  walk(layout.footer?.items, 'footer');
  return out;
}

/** every expression string in the layout (for field usage and dataset needs) */
export function layoutExpressions(layout) {
  const out = [];
  const add = (v) => { if (typeof v === 'string' && v.startsWith('=')) out.push(v); };
  const walk = (o) => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) { if (typeof v === 'string') { if (k !== 'name' && k !== 'type') add(v); } else walk(v); }
  };
  walk({ body: layout.body, header: layout.header, footer: layout.footer, variables: layout.variables });
  return out;
}

/**
 * Datasets the layout reads, and per dataset how its rows can be cut down in SQL:
 *   sum:  fields used only inside Sum(Fields!X.Value) -> SUM(X) in SQL
 *   keys: every other field used -> GROUP BY
 *   raw:  true when an aggregate other than Sum is used, so rows are read as they are
 */
export function layoutNeeds(layout) {
  const exprs = layoutExpressions(layout);
  const scopesUsed = new Set();
  for (const e of exprs) for (const m of e.matchAll(/,\s*"([^"]+)"\s*\)/g)) scopesUsed.add(m[1]);
  const byDs = {};
  const dsOfRegion = new Map(layout.regions.map((r) => [r.name, r.dataset]));
  const mainDs = layout.regions[0]?.dataset || Object.keys(layout.datasets)[0];
  const add = (ds, expr) => { if (!ds) return; (byDs[ds] ||= []).push(expr); };
  // expressions inside a data region belong to its dataset; outside, to the dataset named as scope
  const walk = (o, ds) => {
    if (Array.isArray(o)) { o.forEach((x) => walk(x, ds)); return; }
    if (!o || typeof o !== 'object') return;
    const here = (o.type === 'tablix' || o.type === 'chart') && o.dataset ? o.dataset : ds;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && v.startsWith('=') && k !== 'name') {
        const named = [...v.matchAll(/,\s*"([^"]+)"\s*\)/g)].map((m) => m[1]).find((s) => layout.datasets[s]);
        add(named || here || (/Fields!/.test(v) ? mainDs : null), v);
      } else if (v && typeof v === 'object') walk(v, here);
    }
  };
  walk([layout.body, layout.header, layout.footer], null);
  for (const r of layout.regions) if (r.dataset) byDs[r.dataset] ||= [];
  const out = {};
  for (const [ds, list] of Object.entries(byDs)) {
    if (!layout.datasets[ds]) continue;
    const use = new Map();
    for (const e of list) fieldUse(e, use);
    // a calculated field is worked out row by row, before any Sum(): read the rows as they are
    const calc = new Map(layout.datasets[ds].fields.filter((f) => !f.col && String(f.value || '').startsWith('=')).map((f) => [f.name.toLowerCase(), f]));
    if ([...use.keys()].some((k) => calc.has(k.toLowerCase()))) use.set('\u0000raw', { sum: 0, other: 1 });
    for (const f of layout.datasets[ds].filters || []) fieldUse(f.e, use).set('\u0000raw', { sum: 0, other: 1 });
    // a field summed and also grouped on would lose its repeats once rows are pre-summed
    const raw = use.has('\u0000raw') || [...use.values()].some((u) => u.sum && u.other);
    use.delete('\u0000raw');
    const known = new Map(layout.datasets[ds].fields.map((f) => [f.name.toLowerCase(), f.name]));
    const sum = [], keys = [];
    for (const [f, u] of use) { const n = known.get(f.toLowerCase()); if (!n) continue; (u.other || raw ? keys : sum).push(n); }
    out[ds] = { sum: [...new Set(sum)], keys: [...new Set(keys)], raw, regions: [...dsOfRegion].filter(([, d]) => d === ds).map(([n]) => n) };
  }
  void scopesUsed;
  return out;
}

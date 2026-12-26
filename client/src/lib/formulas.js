// "All formulas" from the formulas section payload (sums only; every ratio is derived here).
import { finish } from '../../../shared/sdashboard.js';
import { formatNumber } from './i18n.js';

export function pareto(list) {
  const gs = list.map(({ k, m }) => ({ k, a: finish(m) })).sort((x, y) => y.a.ex - x.a.ex);
  const tot = gs.reduce((s, g) => s + Math.max(0, g.a.ex), 0) || 1; let cum = 0;
  gs.forEach((g) => { cum += Math.max(0, g.a.ex); g.cum = cum / tot; g.sh = g.a.ex / tot; g.cls = g.cum - g.sh < 0.8 ? 'A' : g.cum - g.sh < 0.95 ? 'B' : 'C'; });
  return gs;
}
export const hhi = (gs) => gs.reduce((s, g) => s + Math.pow(Math.max(0, g.sh) * 100, 2), 0);

export function formulas(P, dmy) {
  const a = finish(P.a);
  const days = P.days.map(({ k, m }) => ({ d: k, a: finish(m) })).sort((x, y) => x.d.localeCompare(y.d));
  const nd = days.length || 1, avgD = a.ex / nd, best = days.reduce((b, x) => (!b || x.a.ex > b.a.ex ? x : b), null);
  const wd = (d) => new Date(d + 'T00:00:00').getDay();
  const we = days.filter((x) => [0, 6].includes(wd(x.d))), wk = days.filter((x) => ![0, 6].includes(wd(x.d)));
  const avg = (l) => (l.length ? l.reduce((s, x) => s + x.a.ex, 0) / l.length : null);
  const hrs = P.hrs.map(({ k, m }) => ({ h: k, v: finish(m).ex })).sort((x, y) => y.v - x.v);
  const pk = hrs[0], top3 = hrs.slice(0, 3).reduce((s, x) => s + x.v, 0), hpos = hrs.reduce((s, x) => s + Math.max(0, x.v), 0) || 1;
  const sup = pareto(P.groups.Supplier), cat = pareto(P.groups.CategoryName), br = pareto(P.groups.BrandName), site = pareto(P.groups.SiteName), sm = pareto(P.groups.SmName);
  const pa = finish(P.promo), npa = finish(P.nonpromo), da = finish(P.disc), dpa = finish(P.deep), low = finish(P.low);
  const last = days.slice(-7), prev = days.slice(-14, -7), sum = (l) => l.reduce((s, x) => s + x.a.ex, 0);
  const half = Math.floor(days.length / 2), h1 = sum(days.slice(0, half)), h2 = sum(days.slice(half));
  const n80 = (g) => g.filter((x) => x.cls === 'A').length;
  const P2 = (v) => (isFinite(v) ? formatNumber(v * 100, { decimals: 2 }) + '%' : '');
  const N = (v) => formatNumber(v, { decimals: 2 });
  return [
    ['Sales', 'Gross sales before item discount', 'Σ (InvTotal + item discount)', 'inr', a.gs, 'Discount: % lines → InvTotal ÷ (1 − d%) − InvTotal; amount lines → LDiscAmt per line'],
    ['Sales', 'Item discount value', 'Σ item discount', 'inr', a.dv, ''],
    ['Sales', 'Item discount %', 'discount ÷ gross sales', 'pct', a.dp, ''],
    ['Sales', 'Net sales incl. GST (report NetSales)', 'Σ InvTotal', 'inr', a.n, 'InvTotal includes GST (e.g. 298.92 × 5/105 = 14.23 = GstAmt)'],
    ['Sales', 'Output GST', 'Σ GstAmt', 'inr', a.t, ''],
    ['Sales', 'Effective GST rate', 'GST ÷ sales ex-GST', 'pct', a.t / a.ex, 'Mix of 5%, 12% and 18% slabs'],
    ['Sales', 'Net sales ex-GST', 'Σ (InvTotal − GstAmt)', 'inr', a.ex, 'Revenue for P&L and all margin formulas below'],
    ['Margin', 'Cost of goods sold', 'Σ PurRate', 'inr', a.c, 'Line cost value (qty × purchase rate)'],
    ['Margin', 'Gross profit as in the report', 'Σ GrossProfit = Σ (InvTotal − PurRate)', 'inr', a.g, 'Includes GST, so it is overstated'],
    ['Margin', 'True gross profit', 'sales ex-GST − cost', 'inr', a.tg, ''],
    ['Margin', 'GST included in the report GP', 'report GP − true GP', 'inr', a.g - a.tg, 'Equals output GST'],
    ['Margin', 'True gross margin %', 'true GP ÷ sales ex-GST', 'pct', a.tgm, ''],
    ['Margin', 'True markup %', 'true GP ÷ cost', 'pct', a.tg / a.c, ''],
    ['Margin', 'Report MU(%)', 'GrossProfit ÷ PurRate', 'pct', a.mu, 'As in SSRS'],
    ['Margin', 'Report MD(%)', 'GrossProfit ÷ InvTotal', 'pct', a.md, 'This is margin on sales incl. GST, not markdown'],
    ['Margin', 'Cost-to-sales ratio', 'cost ÷ sales ex-GST', 'pct', a.c / a.ex, ''],
    ['Units & price', 'Units sold (outward)', 'Σ qty where qty > 0', 'n', a.oq, ''],
    ['Units & price', 'Units returned', 'Σ |qty| where qty < 0', 'n', a.rq, ''],
    ['Units & price', 'Net units', 'units sold − units returned', 'n', a.q, ''],
    ['Units & price', 'Average selling price (ASP) ex-GST', 'sales ex-GST ÷ net units', 'inr', a.ex / a.q, ''],
    ['Units & price', 'Average selling price incl. GST', 'InvTotal ÷ net units', 'inr', a.n / a.q, ''],
    ['Units & price', 'Average unit cost', 'cost ÷ net units', 'inr', a.c / a.q, ''],
    ['Units & price', 'Gross profit per unit', 'true GP ÷ net units', 'inr', a.tg / a.q, ''],
    ['Units & price', 'Invoice lines', 'count of lines', 'n', a.l, 'Bills are not in DataSet1 — see "needs more columns"'],
    ['Units & price', 'Average line value', 'InvTotal ÷ lines', 'inr', a.n / a.l, ''],
    ['Units & price', 'Units per line', 'net units ÷ lines', 'n2', a.q / a.l, ''],
    ['Returns', 'Return rate (units)', 'units returned ÷ units sold', 'pct', a.oq ? a.rq / a.oq : null, ''],
    ['Returns', 'Return rate (value)', 'returned value ÷ outward value', 'pct', a.ov ? a.rv / a.ov : null, ''],
    ['Returns', '"RETURN ITEMS" lines', 'lines in category / department RETURN', 'n', P.retItems, 'Placeholder items — exclude or map in the ERP'],
    ['Discount & promotion', 'Discounted lines %', 'lines with item discount ÷ lines', 'pct', P.posLines ? P.discLines / P.posLines : null, ''],
    ['Discount & promotion', 'Average discount depth (discounted lines)', 'discount ÷ gross, discounted lines only', 'pct', da.dp, ''],
    ['Discount & promotion', 'Deep-discount sales share (≥ 40%)', 'sales of lines with depth ≥ 40% ÷ sales', 'pct', dpa.n / a.n, ''],
    ['Discount & promotion', 'Deep-discount true GM %', 'true GP ÷ sales ex-GST, depth ≥ 40%', 'pct', dpa.tgm, ''],
    ['Discount & promotion', 'Promotion share of sales', 'promo sales ÷ sales', 'pct', pa.n / a.n, 'SchemeName ≠ NON PROMO'],
    ['Discount & promotion', 'Promo vs non-promo margin gap', 'promo true GM % − non-promo true GM %', 'pct', pa.ex ? pa.tgm - npa.tgm : null, ''],
    ['Discount & promotion', 'Discount as % of margin', 'discount ÷ (true GP + discount)', 'pct', a.dv / (a.tg + a.dv), 'Share of the potential margin given away'],
    ['Profit leakage', 'Lines sold below cost', 'count where sales ex-GST < cost', 'n', a.neg, 'See Exceptions'],
    ['Profit leakage', 'Loss on below-cost lines', 'Σ true GP of those lines', 'inr', a.negv, ''],
    ['Profit leakage', 'Low-margin sales share (< 10%)', 'sales of lines with true GM < 10% ÷ sales', 'pct', low.n / a.n, ''],
    ['Time', 'Trading days', 'distinct dates', 'n', days.length, ''],
    ['Time', 'Average daily sales ex-GST', 'sales ex-GST ÷ trading days', 'inr', avgD, ''],
    ['Time', 'Best day', 'max daily sales ex-GST', 'txt', best ? dmy(best.d) + ' · Rs ' + N(best.a.ex) : '', ''],
    ['Time', 'Projected month (run-rate)', 'average daily × 30', 'inr', avgD * 30, ''],
    ['Time', 'Weekend index', 'avg Sat–Sun day ÷ avg weekday', 'x', we.length && wk.length ? avg(we) / avg(wk) : null, ''],
    ['Time', 'Peak hour', 'hour with highest sales', 'txt', pk ? pk.h + ':00 · ' + P2(pk.v / hpos) + ' of sales' : '', ''],
    ['Time', 'Top 3 hours share', 'sales in best 3 hours ÷ sales', 'pct', top3 / hpos, 'Use for staff rostering'],
    ['Growth', 'Last 7 days vs previous 7 days', 'Σ last 7 ÷ Σ previous 7 − 1', 'pct', prev.length === 7 ? sum(last) / sum(prev) - 1 : null, 'Within the selected dates'],
    ['Growth', 'Second half vs first half of period', 'Σ 2nd half ÷ Σ 1st half − 1', 'pct', h1 ? h2 / h1 - 1 : null, ''],
    ['Mix & concentration', 'Largest site share', 'top site sales ex-GST ÷ sales ex-GST', 'pct', site[0] ? site[0].sh : null, site[0] ? site[0].k : ''],
    ['Mix & concentration', 'Suppliers with sales', 'distinct suppliers', 'n', sup.length, ''],
    ['Mix & concentration', 'Top 5 suppliers share', 'Σ top 5 ÷ sales', 'pct', sup.slice(0, 5).reduce((s, g) => s + g.sh, 0), ''],
    ['Mix & concentration', 'Supplier concentration (HHI)', 'Σ (share %)²', 'n', hhi(sup), '< 1,500 diversified · 1,500–2,500 moderate · > 2,500 concentrated'],
    ['Mix & concentration', 'Categories making 80% of sales', 'A-class categories ÷ categories', 'txt', n80(cat) + ' of ' + cat.length + ' (' + P2(cat.length ? n80(cat) / cat.length : 0) + ')', ''],
    ['Mix & concentration', 'Brands making 80% of sales', 'A-class brands ÷ brands', 'txt', n80(br) + ' of ' + br.length + ' (' + P2(br.length ? n80(br) / br.length : 0) + ')', ''],
    ['People', 'Active salesmen', 'distinct SmName', 'n', sm.length, 'Excludes NA'],
    ['People', 'Sales per salesman', 'sales ex-GST ÷ salesmen', 'inr', sm.length ? a.ex / sm.length : null, ''],
    ['People', 'True GP per salesman', 'true GP ÷ salesmen', 'inr', sm.length ? a.tg / sm.length : null, ''],
    ['People', 'Top salesman share', 'best salesman sales ÷ sales', 'pct', sm[0] ? sm[0].sh : null, sm[0] ? sm[0].k : ''],
    ['Data quality', 'Lines with Division or Department NA', 'count', 'n', P.na, 'Fix in item master'],
  ];
}

export const NEEDS = [
  ['Bills, average transaction value (ATV), units per transaction (UPT)', 'BillNo / InvoiceNo per line'],
  ['Footfall conversion', 'Footfall count per store per day (door counter)'],
  ['Sell-through %, stock cover, GMROI, inventory turns, ageing', 'Closing stock qty and value by item and store; GRN qty'],
  ['Markdown on MRP, price-band analysis', 'MRP per line'],
  ['Sales per sq.ft, rent and staff productivity', 'Store area (sq.ft), staff count, rent'],
  ['Like-for-like growth, year-on-year', 'Same period last year (date range ≥ 13 months)'],
  ['Budget / target achievement', 'Sales budget by store, category, month'],
  ['Customer metrics (repeat %, basket, loyalty)', 'Customer / mobile number per bill'],
  ['Item-level ABC, size curves, slow movers', 'ItemCode / barcode, size, colour'],
];

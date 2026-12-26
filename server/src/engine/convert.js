// RDL Studio result -> saved report definition + the SQL each section runs. No database access here
// (used by the server, the bulk converter and the Studio save).
// Sections of a converted report:
//   kpis          totals of the measures + the report's ratios
//   lookups       filter lists, from the RDL's ValidValues datasets
//   d-<field>     one section per dimension: by member, and by member × the drill field
// Data: the report's own dataset query, run live (sp_executesql) for the user's filters. If the DBA has
// installed the micro tables from the SQL pack (rcq.<Report>_Agg) and only dates are filtered, the instant
// rcq.fn_<Report>_By functions are used instead.
import { sid, br } from '../../../shared/rdl/studio.js';
import { resultColumns } from '../../../shared/rdl/sqlColumns.js';

export const SQLT = { date: 'DATETIME', list: 'NVARCHAR(MAX)', int: 'INT', float: 'FLOAT', bool: 'BIT', string: 'NVARCHAR(MAX)' };
// RDL <DataType> -> the app's single-value input type (multi-value parameters are always 'list': one comma list)
const DT = { DateTime: 'date', Integer: 'int', Float: 'float', Boolean: 'bool', String: 'string' };

/** One report parameter with every property of SSRS's "Report Parameter Properties" dialog. */
export function paramDef(p, pname, sqlName) {
  const dataType = p?.type || (/date/i.test(sqlName) ? 'DateTime' : 'String');
  const multi = !!p?.multi;
  const type = multi ? 'list' : DT[dataType] || 'string';
  const hidden = !!p?.hidden, internal = !!p?.internal;
  const nullable = !!p?.nullable, allowBlank = !!p?.allowBlank;
  const staticValues = p?.staticValues || [];
  const hasList = !!(p?.list && p.list !== 'static') || staticValues.length > 0;
  // SSRS asks for a value unless the parameter takes null (or blank, for text); hidden/internal ones never ask
  const required = !hidden && !internal && !multi && !nullable && (type === 'date' || hasList);
  const defaults = p ? (p.defs || (p.def ? String(p.def).split(/\s*,\s*/) : [])) : [];
  return {
    name: pname, sqlName, type, dataType, multi, nullable, allowBlank, hidden, internal,
    prompt: (p?.prompt || pname).trim(), required,
    list: p?.list || '', valueField: p?.valueField || '', labelField: p?.labelField || '', staticValues,
    defaults, defaultFrom: p?.defFrom || null, default: p?.def || '',
  };
}


const isRatioPct = (r) => (typeof r.pct === 'boolean' ? r.pct : /\/\s*NULLIF/i.test(r.sql) && !/avg|average|per_?(bill|unit|item)/i.test(r.name));

/** Everything the engine and the screen need, worked out once when the report is saved. */
export function definitionFromStudio(R, meta = {}) {
  const m = R.model, d = R.datasets.find((x) => x.name === m.ds) || R.mainDs;
  if (!d) throw new Error('No dataset to convert');
  const QF = (d.qfields || d.fields).filter((f) => f.col || R.kind === 'sql');
  const fields = QF.map((f) => f.name);
  const meas = m.meas.filter((x) => fields.includes(x));
  const dims = m.dims.filter((x) => fields.includes(x));
  const sub = fields.includes(m.sub) ? m.sub : '';
  // latest value per row (MAX), e.g. "last bill time": shown, never summed
  const info = (m.info || []).filter((x) => fields.includes(x) && !meas.includes(x));
  const ratios = m.ratios.filter((r) => r.sql && [...r.sql.matchAll(/\[(\w+)\]/g)].every((x) => meas.includes(x[1])))
    .map((r) => ({ name: r.name, sql: r.sql, pct: isRatioPct(r) }));

  // report parameters the dataset really uses
  const qp = new Map((d.qparams || []).map((q) => [q.name.replace(/^@/, '').toLowerCase(), q.value]));
  const params = [];
  for (const v of d.params) {
    const expr = qp.get(v.toLowerCase()) || '';
    const pname = (expr.match(/Parameters!(\w+)\.Value/) || [])[1] || v;
    const p = R.params.find((x) => x.name.toLowerCase() === pname.toLowerCase());
    params.push(paramDef(p, pname, v));
  }
  // multi-value IN (@x) → All or comma list (same rewrite as the Studio's procedures)
  const command = rewriteIn(d.command.trim(), params);
  // filter lists from other (non-infrastructure, parameter-free) datasets
  const lookups = params.filter((p) => p.list && p.list !== 'static').map((p) => {
    const ld = R.datasets.find((x) => x.name === p.list);
    return ld && !ld.infra && !ld.params.length ? { param: p.name, dataset: ld.name, command: ld.command.trim(), valueField: p.valueField, labelField: p.labelField } : null;
  }).filter(Boolean);
  // "Get values from a query" defaults that come from another dataset than the list
  const defaultLookups = params.filter((p) => p.defaultFrom && p.defaultFrom.dataset !== p.list).map((p) => {
    const ld = R.datasets.find((x) => x.name === p.defaultFrom.dataset);
    return ld && !ld.infra && !ld.params.length ? { param: p.name, dataset: ld.name, command: ld.command.trim(), valueField: p.defaultFrom.valueField } : null;
  }).filter(Boolean);

  // SSRS shows every visible parameter, not only the ones the main dataset reads:
  //   firm      a visible parameter whose list comes from the login / host datasets (FIRM = TradeName): the app's company
  //   uiParams  visible parameters only the design reads (e.g. Column Basket = ColList in column visibility)
  const inMain = new Set(params.map((p) => p.name.toLowerCase()));
  const uiParams = [];
  for (const p of R.params) {
    if (inMain.has(p.name.toLowerCase()) || p.hidden || p.internal) continue;
    const ld = p.list && p.list !== 'static' ? R.datasets.find((x) => x.name === p.list) : null;
    const u = { ...paramDef(p, p.name, null), sqlName: null, uiOnly: true, required: false };
    if (ld?.infra) { u.firm = /db$|database/i.test(p.valueField || p.name) ? 'db' : 'company'; u.type = 'string'; u.multi = false; } // which company / database the session reads
    uiParams.push(u);
    if (ld && !ld.infra && !ld.params.length) lookups.push({ param: p.name, dataset: ld.name, command: ld.command.trim(), valueField: p.valueField, labelField: p.labelField });
  }
  // cascading parameters: a list whose dataset reads other report parameters (Bills <- Supplier)
  const known = new Map([...params, ...uiParams].filter((p) => p.sqlName).map((p) => [p.name.toLowerCase(), p]));
  const cascades = [];
  for (const p of [...params, ...uiParams]) {
    if (!p.list || p.list === 'static') continue;
    const ld = R.datasets.find((x) => x.name === p.list);
    if (!ld || ld.infra || !ld.params.length) continue;
    const lqp = new Map((ld.qparams || []).map((q) => [q.name.replace(/^@/, '').toLowerCase(), q.value]));
    const deps = ld.params.map((v) => {
      const dn = ((lqp.get(v.toLowerCase()) || '').match(/Parameters!(\w+)\.Value/) || [])[1] || v;
      const dp = known.get(dn.toLowerCase());
      return dp ? { sqlName: v, param: dp.name, type: dp.type } : null;
    });
    if (deps.some((x) => !x)) continue;
    p.cascade = deps.map((x) => x.param);
    cascades.push({ param: p.name, dataset: ld.name, command: rewriteInStrict(ld.command.trim(), deps), valueField: p.valueField, labelField: p.labelField, deps });
  }
  // a multi-value list with no "All" item: SSRS can only send real values, so the query has no "All" branch.
  // The app's "All" (every value ticked) is then sent as the whole list, unless the query was given an All shortcut.
  for (const p of [...params, ...uiParams]) {
    if (p.type !== 'list' || p.cascade) continue;
    const ld = p.list && p.list !== 'static' ? R.datasets.find((x) => x.name === p.list) : null;
    const listHasAll = p.staticValues.some((o) => String(o.value).toLowerCase() === 'all') || (ld ? /'all'/i.test(ld.command) : false);
    const shortcut = p.sqlName && new RegExp(`@${p.sqlName}\\s*=\\s*N'All'`, 'i').test(command);
    if (!listHasAll && !shortcut && (p.staticValues.length || ld)) p.expandAll = true;
  }
  const order = new Map(R.params.map((p, i) => [p.name.toLowerCase(), i]));
  const paramOrder = [...params, ...uiParams].map((p) => p.name).sort((a, b) => (order.get(a.toLowerCase()) ?? 999) - (order.get(b.toLowerCase()) ?? 999));

  const fromP = params.find((p) => p.sqlName === m.fromP)?.name || params.find((p) => p.type === 'date')?.name || '';
  const toP = params.find((p) => p.sqlName === m.toP)?.name || params.filter((p) => p.type === 'date')[1]?.name || '';

  const def = {
    generic: 1,
    id: meta.id, title: meta.title || R.name, source: meta.source || R.name + '.' + R.kind, savedAt: meta.savedAt || new Date().toISOString(),
    microName: sid(R.name),
    dataset: d.name,
    command,
    ...tempColumns(d, QF, meas),
    params, uiParams, paramOrder, cascades, lookups, defaultLookups, fromP, toP,
    dims, sub, measures: meas, ratios, info,
    funcs: funcsIn([command, ...lookups.map((l) => l.command), ...defaultLookups.map((l) => l.command), ...cascades.map((l) => l.command)]),
    findings: R.findings.map((f) => ({ sev: f.sev, t: f.t })),
  };
  if (def.columnOrder === 'rdl') def.findings.push({ sev: 'med', t: `Column order of ${d.name} could not be read from its SQL: the app assumes the RDL field order. Check sections/kpis.sql in SSMS before going live.` });
  return def;
}

/** multi-value IN (@x) -> All or a comma list through dbo.fnSplit */
export function rewriteIn(command, params) {
  for (const p of params.filter((x) => x.type === 'list')) {
    command = command.replace(new RegExp('([A-Za-z_][\\w.\\[\\]]*)\\s+IN\\s*\\(\\s*@' + p.sqlName + '\\s*\\)', 'gi'),
      (all, c) => `(@${p.sqlName} = N'All' OR CAST(${c} AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@${p.sqlName}, ',')))`);
  }
  return command;
}

/**
 * A cascading list's query: IN (@x) as SSRS runs it (the list of ticked values, no "All" shortcut: SSRS sends
 * the literal value All when the parent's own list has an All item, and the child query matches it as text).
 */
export function rewriteInStrict(command, deps) {
  for (const d of deps.filter((x) => x.type === 'list')) {
    command = command.replace(new RegExp('([A-Za-z_][\\w.\\[\\]]*)\\s+IN\\s*\\(\\s*@' + d.sqlName + '\\s*\\)', 'gi'),
      (all, c) => `CAST(${c} AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@${d.sqlName}, ','))`);
  }
  return command;
}

/** dbo functions the SQL calls (after the converter's own rewrites, so dbo.fnSplit is included) */
function funcsIn(texts) {
  const out = new Map();
  for (const t of texts) for (const m of t.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').matchAll(/\bdbo\s*\.\s*\[?(\w+)\]?\s*\(/gi)) out.set(m[1].toLowerCase(), m[1]);
  return [...out.values()];
}

/** #raw columns in the order the dataset's SQL returns them (INSERT … EXEC is positional). */
function tempColumns(d, QF, meas) {
  const type = (n) => (meas.includes(n) ? 'DECIMAL(19,4)' : 'NVARCHAR(4000)');
  const rdl = { columns: QF.map((f) => ({ name: f.name, type: type(f.name) })), columnOrder: 'rdl' };
  const cols = resultColumns(d.command);
  if (!cols) return rdl;
  const left = [...QF];
  const columns = cols.map((c, i) => {
    const k = left.findIndex((f) => (f.col || f.name).toLowerCase() === c.toLowerCase());
    if (k < 0) return { name: `_unused${i + 1}`, type: 'NVARCHAR(4000)' };
    const [f] = left.splice(k, 1);
    return { name: f.name, type: type(f.name) };
  });
  return left.length ? rdl : { columns, columnOrder: 'sql' };
}

// ---------------------------------------------------------------------------------------------
const sums = (def) => def.measures.map((x) => `CAST(SUM(${br(x)}) AS DECIMAL(19,4)) AS ${br(x)}`).join(', ');
const infoCols = (def) => (def.info || []).map((x) => `, MAX(${br(x)}) AS ${br(x)}`).join('');
const ratioCols = (def) => def.ratios.map((r) => `, ${r.sql} AS ${br(r.name)}`).join('');
const member = (f) => `ISNULL(CAST(${br(f)} AS NVARCHAR(4000)), N'NA')`;

function rawLoad(def) {
  const decl = def.params.map((p) => `@${p.sqlName} ${SQLT[p.type]}`).join(', ');
  const pass = def.params.map((p) => `@${p.sqlName} = @${p.sqlName}`).join(', ');
  return `CREATE TABLE #raw (${def.columns.map((c) => `${br(c.name)} ${c.type} NULL`).join(', ')});
INSERT INTO #raw EXEC sp_executesql @__cmd${def.params.length ? `, N'${decl}', ${pass}` : ''};${extraFilterSql(def)}`;
}

/**
 * Report Designer "extra filters": SQL conditions on the dataset's own columns, filled in at run time.
 *   target 'result' (default)  applied to the rows the dataset returned (works with any query, also temp-table batches)
 *   target 'query'             pasted into the dataset SQL where it has the marker  /*@FILTERS*\/  (faster, any column there)
 * A filter whose parameter is empty, or All, is skipped. "AND Site IN (@Site)" takes a comma list (dbo.fnSplit).
 */
const fragOf = (def, f) => {
  const p = def.params.find((x) => x.name === f.param);
  if (!p || !String(f.sql || '').trim()) return null;
  let c = rewriteIn(String(f.sql).trim().replace(/^(AND|WHERE)\s+/i, ''), [p]);
  const v = `CAST(@${p.sqlName} AS NVARCHAR(4000))`;
  return `(@${p.sqlName} IS NULL OR ${v} = N'' OR ${v} = N'All' OR (${c}))`;
};
export function extraFilterSql(def) {
  const parts = (def.extraFilters || []).filter((f) => (f.target || 'result') === 'result').map((f) => fragOf(def, f)).filter(Boolean);
  return parts.length ? `\nDELETE FROM #raw WHERE CASE WHEN ${parts.join(' AND ')} THEN 1 ELSE 0 END = 0; -- Report Designer filters` : '';
}
/** the dataset SQL with the 'query' filters pasted at its marker */
export function commandWithFilters(def, command = def.command) {
  const parts = (def.extraFilters || []).filter((f) => f.target === 'query').map((f) => fragOf(def, f)).filter(Boolean);
  if (!/\/\*\s*@FILTERS\s*\*\//i.test(command)) return command;
  return command.replace(/\/\*\s*@FILTERS\s*\*\//gi, parts.length ? ' AND ' + parts.join(' AND ') + ' ' : ' ');
}

/** SQL of a section in live mode (the dataset query runs for the filters). */
export function liveSql(def, section) {
  const head = rawLoad(def);
  const S = def.measures.length ? sums(def) + ', ' : '';
  if (section === 'kpis') return `${head}\nSELECT N'All' AS Member, ${S}COUNT(*) AS Lines${ratioCols(def)}${infoCols(def)} FROM #raw;\nDROP TABLE #raw;`;
  const f = section.slice(2);
  const bySub = def.sub && def.sub !== f;
  return `${head}
SELECT ${member(f)} AS Member, ${S}COUNT(*) AS Lines${ratioCols(def)}${infoCols(def)} FROM #raw GROUP BY ${br(f)};
${bySub ? `SELECT ${member(f)} AS Member, ${member(def.sub)} AS Sub, ${S}COUNT(*) AS Lines${ratioCols(def)}${infoCols(def)} FROM #raw GROUP BY ${br(f)}, ${br(def.sub)};` : `SELECT TOP 0 N'' AS Member, N'' AS Sub;`}
DROP TABLE #raw;`;
}

/** Live mode, shared by every section: the dataset runs once, grouped by all dimensions (members as text, like the sections). */
export function cubeSql(def, dims) {
  const S = def.measures.length ? sums(def) + ', ' : '';
  const keys = dims.map((f) => member(f));
  return `${rawLoad(def)}
SELECT ${dims.map((f, i) => `${keys[i]} AS ${br(f)}, `).join('')}${S}COUNT(*) AS Lines${infoCols(def)}
FROM #raw${keys.length ? `\nGROUP BY ${keys.join(', ')}` : ''};
DROP TABLE #raw;`;
}

/** "Build your own view": the report query grouped by the fields the user picked (already checked against def.columns). */
export function exploreSql(def, by) {
  const S = def.measures.length ? sums(def) + ', ' : '';
  const keys = by.map((f) => member(f));
  return `${rawLoad(def)}
SELECT ${by.map((f, i) => `${keys[i]} AS ${br(f)}, `).join('')}${S}COUNT(*) AS Lines${infoCols({ info: (def.info || []).filter((x) => !by.includes(x)) })}
FROM #raw${keys.length ? `\nGROUP BY ${keys.join(', ')}` : ''};
DROP TABLE #raw;`;
}

/** SQL of a section in micro mode (rcq tables from the SQL pack). */
export function microSql(def, section) {
  const N = def.microName;
  if (section === 'kpis') return `SELECT * FROM rcq.fn_${N}_By(N'_ALL', @__from, @__to);`;
  const f = section.slice(2);
  return `SELECT * FROM rcq.fn_${N}_By(N'${f.replace(/'/g, "''")}', @__from, @__to);
${def.sub && def.sub !== f ? `SELECT * FROM rcq.fn_${N}_BySub(N'${f.replace(/'/g, "''")}', @__from, @__to);` : `SELECT TOP 0 N'' AS Member, N'' AS Sub;`}`;
}

/**
 * SSMS copies: a list whose RDL query has no "All" branch (Site = Branchid IN (@Branch)) must get every value,
 * as the app sends it, or the script returns nothing. Static lists inline, dataset lists read their own query.
 */
export function expandAllSql(def, p) {
  const v = `@${p.sqlName}`;
  const note = `-- "All" of ${p.prompt} = every value of its list (the RDL query has no All branch, as SSRS sends real values)`;
  if (p.staticValues?.length) return `${note}\nSET ${v} = N'${p.staticValues.map((o) => String(o.value).replace(/'/g, "''")).filter((x) => x.toLowerCase() !== 'all').join(',')}';`;
  const l = (def.lookups || []).find((x) => x.param === p.name);
  if (!l) return '';
  const body = l.command.replace(/;\s*$/, '').replace(/\border\s+by\s+[^()]*$/i, '');
  return `${note}
IF ${v} = N'All' BEGIN
  SET ${v} = N'';
  SELECT ${v} = ${v} + CASE WHEN ${v} = N'' THEN N'' ELSE N',' END + CAST(x.${br(l.valueField)} AS NVARCHAR(4000))
    FROM (${body}) x WHERE CAST(x.${br(l.valueField)} AS NVARCHAR(4000)) <> N'All';
END`;
}

/**
 * Does the dataset really filter by the From / To dates? Many RDLs read them into a variable and leave the date
 * lines commented out (SupplierStockMovementDetailed). Then an empty result is never a date problem.
 */
export function datesUsed(def) {
  const names = [def.fromP, def.toP].filter(Boolean).map((n) => def.params.find((p) => p.name === n)?.sqlName).filter(Boolean);
  if (!names.length) return false;
  const code = String(def.command || '').replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  const seen = new Set(), todo = names.map((n) => n.toLowerCase());
  while (todo.length) {
    const n = todo.pop();
    if (seen.has(n)) continue;
    seen.add(n);
    const re = new RegExp(`@${n}\\b`, 'gi');
    let m;
    while ((m = re.exec(code))) {
      // SELECT @x = ...@n... / SET @x = ...@n... : the date lives on in @x; anything else is a real use
      const before = code.slice(Math.max(0, m.index - 300), m.index), after = code.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (/(?:DECLARE|,)\s*$/i.test(before) && /^\s+\w/.test(after) && !/^\s*=/.test(after)) continue; // DECLARE @x INT
      if (/(?:SELECT|SET)\s*$/i.test(before) && /^\s*=/.test(after)) continue; // the target of SET @x = / SELECT @x =

      const as = before.match(/(?:SELECT|SET)\s+@(\w+)\s*=\s*[^;]*$/i);
      if (as && !/\b(FROM|WHERE|SELECT\s+[^@])\b/i.test(before.slice(before.lastIndexOf(as[0]) + as[0].indexOf('=')))) { todo.push(as[1].toLowerCase()); continue; }
      return true;
    }
  }
  return false;
}

/**
 * May the summary (micro) tables answer for this report? They file every row under ONE date column. A dataset with two
 * date columns (EntryDate and InvoiceDate) may be filtered on the other one, and the tables would then give other totals
 * than the report: such a report always reads live data and its tables are not installed.
 */
export const microUsable = (def) => (def.layout?.datasets?.[def.dataset]?.fields || []).filter((f) => f.col && f.type === 'System.DateTime').length < 2;

export const pad = (n) => String(n).padStart(2, '0');
export const isoDaysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

/** Runnable copies for SSMS: the exact SQL each section runs, with example parameter values. */
export function sectionScripts(def) {
  const decl = def.params.map((p) => {
    const v = p.type === 'date' ? `'${p.name === def.toP ? isoDaysAgo(1) : isoDaysAgo(30)}'` : p.type === 'int' || p.type === 'float' || p.type === 'bool' ? '0' : "N'All'";
    const line = `DECLARE @${p.sqlName} ${SQLT[p.type]} = ${v};   -- ${p.prompt}`;
    return p.expandAll ? line + '\n' + expandAllSql(def, p) : line;
  }).join('\n');
  const cmd = `DECLARE @__cmd NVARCHAR(MAX) = N'${commandWithFilters(def).replace(/'/g, "''")}';`;
  const out = {};
  for (const s of ['kpis', ...def.dims.map((x) => 'd-' + x)]) {
    out[`sections/${s}.sql`] = `/* ${def.title} — section "${s}" exactly as the app runs it (live mode).
   Change the values below, run in SSMS on the ERP database, and compare with the screen / SSRS. */
SET NOCOUNT ON;
${decl}
${cmd}
${liveSql(def, s)}
`;
  }
  // cascading filter lists (e.g. the Bills of the ticked suppliers), as the app runs them
  for (const c of def.cascades || []) {
    out[`sections/lookup-${c.param}.sql`] = `/* ${def.title} — filter list "${c.param}" (dataset ${c.dataset}), filled from ${c.deps.map((d) => d.param).join(', ')}.
   The app runs this each time ${c.deps.map((d) => d.param).join(' / ')} changes. Multi-value parents arrive as one comma list. */
SET NOCOUNT ON;
${c.deps.map((d) => `DECLARE @${d.sqlName} ${SQLT[d.type]} = N'All';`).join('\n')}
${c.command.replace(/;\s*$/, '')};
`;
  }
  out['sections/00_tally_check.sql'] = `/* ${def.title} — every dimension must add up to the headline totals (same filters). PASS / CHECK per dimension. */
SET NOCOUNT ON;
${decl}
${cmd}
${rawLoad(def)}
DECLARE @tot TABLE (${def.measures.map((x) => `${br(x)} DECIMAL(19,4)`).join(', ')}${def.measures.length ? ', ' : ''}Lines INT);
INSERT INTO @tot SELECT ${def.measures.map((x) => `SUM(${br(x)})`).join(', ')}${def.measures.length ? ', ' : ''}COUNT(*) FROM #raw;
${def.dims.map((f) => `SELECT N'${f.replace(/'/g, "''")}' AS Dimension, CASE WHEN ${[...def.measures.map((x) => `ABS(ISNULL(g.${br(x)},0) - ISNULL(t.${br(x)},0)) < 0.01`), 'g.Lines = t.Lines'].join(' AND ')} THEN 'PASS' ELSE 'CHECK' END AS result,
       ${[...def.measures.map((x) => `g.${br(x)} AS ${br('sum_' + x)}, t.${br(x)} AS ${br('total_' + x)}`), 'g.Lines AS sum_lines, t.Lines AS total_lines'].join(', ')}
  FROM (SELECT ${def.measures.map((x) => `SUM(${br(x)}) AS ${br(x)}`).join(', ')}${def.measures.length ? ', ' : ''}SUM(Lines) AS Lines FROM (SELECT ${def.measures.map((x) => `SUM(${br(x)}) AS ${br(x)}`).join(', ')}${def.measures.length ? ', ' : ''}COUNT(*) AS Lines FROM #raw GROUP BY ${br(f)}) x) g CROSS JOIN @tot t;`).join('\n')}
DROP TABLE #raw;
`;
  return out;
}


/**
 * The RDLs turn dates into ERP integers with dbo.englishHBS(CONVERT(varchar, <date>, 105)) and back with
 * dbo.ConvertHBSDate(<int>). A read-only login may not EXECUTE them, and once per row they are slow. When the
 * database's date format is known (see erpDate.js: yyyymmdd or days) every call is replaced by plain SQL,
 * whatever its argument (@param, GETDATE(), a column, a 'dd-mm-yyyy' string). mode "function" keeps them.
 */
/** ERP hbs integer -> date, SQL Server 2008 safe (no TRY_CONVERT): NULL when the number is not a real date */
export function hbsToDateSql(n, type = 'datetime') {
  const ymd = `CAST(((${n}) / 416 + 1950) * 10000 + (((${n}) % 416) / 32) * 100 + (${n}) % 32 AS char(8))`;
  return `CASE WHEN (${n}) BETWEEN 449 AND 104000 AND ISDATE(${ymd}) = 1 THEN CONVERT(${type}, ${ymd}, 112) END`;
}

export function rewriteErpDate(command, { mode, epoch, offset }) {
  if (mode !== 'yyyymmdd' && mode !== 'days' && mode !== 'hbs') return command;
  const ep = String(epoch).replace(/'/g, ''), off = Number(offset) || 0;
  // hbs = the ERP's own encoding (year - 1950) * 416 + month * 32 + day, and back (month * 32 + day is at most 415)
  const toInt = (d) => (mode === 'yyyymmdd' ? `CONVERT(int, CONVERT(char(8), CAST(${d} AS date), 112))`
    : mode === 'hbs' ? `((YEAR(CAST(${d} AS date)) - 1950) * 416 + MONTH(CAST(${d} AS date)) * 32 + DAY(CAST(${d} AS date)))`
    : `(DATEDIFF(day, '${ep}', CAST(${d} AS date)) + ${off})`);
  const toDate = (n) => (mode === 'yyyymmdd' ? `CONVERT(datetime, CONVERT(char(8), ${n}), 112)`
    : mode === 'hbs' ? hbsToDateSql(n, 'datetime')
    : `DATEADD(day, (${n}) - ${off}, CAST('${ep}' AS datetime))`);
  const english = (arg) => {
    // CONVERT(varchar[(n)], <date expr>, 105) -> the date expression itself
    const m = arg.match(/^\s*CONVERT\s*\(\s*n?varchar\s*(?:\(\s*\d+\s*\))?\s*,([\s\S]*),\s*105\s*\)\s*$/i);
    if (m && balanced(m[1])) return toInt(m[1].trim());
    return toInt(`CONVERT(date, ${arg.trim()}, 105)`); // a 'dd-mm-yyyy' string
  };
  return replaceCalls(replaceCalls(command, 'englishHBS', english), 'ConvertHBSDate', (arg) => toDate(arg.trim()));
}
const balanced = (t) => { let d = 0; for (const ch of t) { if (ch === '(') d++; else if (ch === ')' && --d < 0) return false; } return d === 0; };
/** replace every call of [dbo.]name(...) (any case, brackets allowed) using its balanced argument text */
function replaceCalls(text, name, fn) {
  const re = new RegExp(`(?:\\[?dbo\\]?\\s*\\.\\s*)?\\[?${name}\\]?\\s*\\(`, 'gi');
  let out = '', last = 0, m;
  while ((m = re.exec(text))) {
    let i = m.index + m[0].length, depth = 1, q = false;
    for (; i < text.length && depth; i++) {
      const ch = text[i];
      if (ch === "'") q = !q; else if (!q && ch === '(') depth++; else if (!q && ch === ')') depth--;
    }
    if (depth) break;
    out += text.slice(last, m.index) + fn(text.slice(m.index + m[0].length, i - 1));
    last = i; re.lastIndex = i;
  }
  return out + text.slice(last);
}

/** DBA script: rights the app's read-only login needs for the functions this report's SQL calls. */
export function grantsSql(def) {
  const fns = [...new Set(def.funcs || [])];
  return `/* ${def.title} — rights for the app's login. RUN ON: the ERP database, as a DBA (once).
   The app reads with a read-only login (db_datareader). This report's SQL also calls these functions,
   which need EXECUTE (scalar) or SELECT (table-valued). Without them the page shows the SQL Server
   "permission denied" message for this report.
   Not needed for dbo.englishHBS / dbo.ConvertHBSDate when ERP_DATE_MODE is yyyymmdd or days: the app then
   replaces those calls with plain SQL. */
DECLARE @user SYSNAME = N'Retail_ReadUser';   -- the app's database user (MSSQL_USER in server/.env)
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql = @sql + N'GRANT ' + CASE WHEN o.type IN ('IF', 'TF') THEN N'SELECT' ELSE N'EXECUTE' END
     + N' ON ' + QUOTENAME(SCHEMA_NAME(o.schema_id)) + N'.' + QUOTENAME(o.name) + N' TO ' + QUOTENAME(@user) + N';' + NCHAR(10)
  FROM sys.objects o
 WHERE o.schema_id = SCHEMA_ID(N'dbo') AND o.type IN ('FN', 'FS', 'IF', 'TF')
   AND o.name IN (${fns.length ? fns.map((f) => `N'${f.replace(/'/g, "''")}'`).join(', ') : "N''"});
PRINT @sql;   -- what is granted
EXEC sp_executesql @sql;
`;
}

// ---------------------------------------------------------------------------------------------
// RDL design view: the rows the layout needs, cut down in SQL where the layout allows it
//   (fields used only inside Sum() are summed, the others grouped on; [__n] = source rows per row)
const LAYOUT_TYPES = { 'System.Int16': 'INT', 'System.Int32': 'INT', 'System.Byte': 'INT', 'System.Int64': 'BIGINT', 'System.Decimal': 'DECIMAL(38,6)',
  'System.Double': 'FLOAT', 'System.Single': 'FLOAT', 'System.DateTime': 'DATETIME', 'System.Boolean': 'BIT' };
export const LAYOUT_MAX_ROWS = Math.max(1000, Number(process.env.LAYOUT_MAX_ROWS) || 200000);

export function layoutSql(def, typed = true) {
  const L = def.layout, need = L.needs?.[def.dataset] || { keys: [], sum: [], raw: true };
  const ftype = new Map((L.datasets[def.dataset]?.fields || []).map((f) => [f.name, LAYOUT_TYPES[f.type]]));
  const cols = def.columns.map((c) => ({ ...c, type: typed && !def.measures.includes(c.name) && ftype.get(c.name) ? ftype.get(c.name) : c.type }));
  const have = new Set(cols.map((c) => c.name));
  const keys = need.keys.filter((k) => have.has(k)), sums = need.sum.filter((k) => have.has(k));
  const decl = def.params.map((p) => `@${p.sqlName} ${SQLT[p.type]}`).join(', ');
  const pass = def.params.map((p) => `@${p.sqlName} = @${p.sqlName}`).join(', ');
  // [__o] numbers the rows as the dataset returns them: SSRS shows Fields!X.Value of a group from its first row
  const load = `CREATE TABLE #raw (${cols.map((c) => `${br(c.name)} ${c.type} NULL`).join(', ')}, [__o] INT IDENTITY(1,1));
INSERT INTO #raw EXEC sp_executesql @__cmd${def.params.length ? `, N'${decl}', ${pass}` : ''};${extraFilterSql(def)}`;
  const sel = need.raw || (!keys.length && !sums.length)
    ? `SELECT TOP (${LAYOUT_MAX_ROWS + 1}) ${cols.filter((c) => !c.name.startsWith('_unused')).map((c) => br(c.name)).join(', ')}, 1 AS [__n] FROM #raw ORDER BY [__o];`
    : `SELECT TOP (${LAYOUT_MAX_ROWS + 1}) ${[...keys.map(br), ...sums.map((x) => `CAST(SUM(${br(x)}) AS DECIMAL(38,6)) AS ${br(x)}`), 'COUNT(*) AS [__n]'].join(', ')} FROM #raw${keys.length ? `\nGROUP BY ${keys.map(br).join(', ')}\nORDER BY MIN([__o])` : ''};`;
  // other datasets the layout reads (each as it is) and the parameter lists (for Parameters!X.Label)
  const extra = (def.layoutDatasets || []).map((x, i) => {
    const xd = x.params.map((n) => def.params.find((p) => p.sqlName.toLowerCase() === n.toLowerCase())).filter(Boolean);
    return `EXEC sp_executesql @__x${i}${xd.length ? `, N'${xd.map((p) => `@${p.sqlName} ${SQLT[p.type]}`).join(', ')}', ${xd.map((p) => `@${p.sqlName} = @${p.sqlName}`).join(', ')}` : ''};`;
  });
  const looks = def.lookups.map((l) => l.command.replace(/;\s*$/, '') + ';');
  return `${load}\n${sel}\nDROP TABLE #raw;${extra.length ? '\n' + extra.join('\n') : ''}${looks.length ? '\n' + looks.join('\n') : ''}`;
}

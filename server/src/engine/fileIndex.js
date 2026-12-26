// What every generated file is for: FILES.md in each converted report, and INDEX.md over all of them,
// so a developer can see at a glance which SQL belongs to which RDL and what to run.
import fs from 'node:fs';
import path from 'node:path';
import { packs, prerunAllSql } from '../setup/packs.js';
import { microUsable } from './convert.js';

const RULES = [
  [/^report\.json$/, 'App', 'What the app runs: parameters, list datasets, dimensions, measures, ratios, dataset SQL. Edit via RDL Studio → Model and save again.', 'App server (read by the app)'],
  [/^source\.(rdl|sql)$/, 'Source', 'The RDL (or SQL) exactly as saved.', '—'],
  [/^studio-model\.json$/, 'Source', 'The RDL Studio model used (dimensions, measures, ratios, date field and mode).', '—'],
  [/^FILES\.md$/, 'Docs', 'This list.', '—'],
  [/^sections\/00_tally_check\.sql$/, 'Check (SSMS)', 'Start here. PASS / CHECK per dimension: every dimension must add up to the headline totals for the same filters.', 'ERP database (SSMS, read-only login OK)'],
  [/^sections\/kpis\.sql$/, 'Check (SSMS)', 'Headline section: totals of all measures and ratios, exactly as the page runs it.', 'ERP database (SSMS, read-only login OK)'],
  [/^sections\/d-(.+)\.sql$/, 'Check (SSMS)', (m) => `Section “${m[1]}”: totals by ${m[1]} and the drill split, exactly as the page runs it.`, 'ERP database (SSMS, read-only login OK)'],
  [/^sql\/00_grants_.*\.sql$/, 'Rights (DBA)', 'Run first on the ERP database: gives the app\'s read-only login EXECUTE / SELECT on the functions this report calls.', 'ERP database (DBA)'],
  [/^sql\/10_.*_micro\.sql$/, 'DBA install', 'Creates schema rcq: Fact and Agg tables, report procedure, refresh procedure, instant functions fn_<Report>_By / _BySub, CLIQ view, read grants. Run once as DBA.', 'ERP database (DBA)'],
  [/^sql\/11_.*_agent_job\.sql$/, 'DBA install', 'SQL Agent job (msdb, sysadmin): refresh the last 2 days every 15 minutes and the last 35 days nightly. Set @db, run after 10.', 'msdb on the ERP server (sysadmin)'],
  [/^sql\/12_.*_validate\.sql$/, 'DBA check', 'Read-only check after the first refresh: micro tables vs the original report query, row counts and every measure, for a closed period.', 'ERP database (DBA, read-only)'],
  [/^sql\/13_.*_jobs\.sql$/, 'DBA install', 'Run on the CLIQinteliQ dashboard database: pull job (created disabled) for the dataset mapped in RDL Studio.', 'CLIQinteliQ dashboard database'],
  [/_formulas\.json$/, 'Docs', 'Every expression of the RDL with its meaning, SQL and JavaScript.', '—'],
  [/^sql\/micro-export-.*\.js$/, 'Tool', 'Node script: exports rcq.<Report>_Agg as one gzip JSON per month, for screens that must open instantly.', 'Any machine with Node (read-only login)'],
  [/_README\.md$/, 'Docs', 'RDL Studio notes for this pack: order to run, refresh, how to query.', '—'],
  [/_analysis\.md$/, 'Docs', 'RDL Studio analysis: datasets, tables read, layout, formulas, security findings.', '—'],
];

export function describe(name) {
  for (const [re, kind, what, where] of RULES) { const m = name.match(re); if (m) return { kind, what: typeof what === 'function' ? what(m) : what, where }; }
  return { kind: 'Other', what: '', where: '—' };
}

export const ORDER = ['Rights (DBA)', 'Check (SSMS)', 'DBA install', 'DBA check', 'App', 'Tool', 'Docs', 'Source', 'Other'];
const sortFiles = (names) => names.map((n) => ({ name: n, ...describe(n) }))
  .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));

/** FILES.md for one converted report */
export function filesMd(def, names) {
  const rows = sortFiles([...names, 'FILES.md']);
  return `# ${def.title} — generated files

Converted from \`${def.source}\` on ${def.savedAt.slice(0, 10)} · report id \`${def.id}\` · opens at \`#/${def.id}\`
Dataset ${def.dataset} · dimensions: ${def.dims.join(', ') || '(none)'} · measures: ${def.measures.join(', ') || '(none)'} · drill: ${def.sub || '(none)'}
Parameters: ${def.params.map((p) => `@${p.sqlName} (${p.type})`).join(', ') || '(none)'}
${(() => { const all = [...def.params, ...(def.uiParams || [])], by = (n) => all.find((p) => p.name === n); const shown = (def.paramOrder || all.map((p) => p.name)).map(by).filter((p) => p && !p.hidden && !p.internal);
  return `Filter bar (as in SSRS): ${shown.map((p) => `${p.prompt} (${p.firm ? 'company' : p.multi ? 'multi' : p.type}${p.cascade ? ', from ' + p.cascade.join(' + ') : ''}${p.uiOnly && !p.firm ? ', design only' : ''})`).join(' · ') || '(none)'}`; })()}

How to go on:
0. Rights (DBA, once): run \`sql/00_grants_…\` on the ERP database so the app's read-only login may call the functions this report uses.
1. Check: run \`sections/00_tally_check.sql\` in SSMS on the ERP database, then any \`sections/*.sql\` and compare with SSRS.
2. Speed up (optional, DBA): run \`sql/10_…\`, then \`sql/11_…\`, then \`sql/12_…\` to validate. ${!microUsable(def) ? 'This page stays live: the report has more than one date column (for example entry date and invoice date), and the micro tables are filed under only one of them. They then serve CLIQinteliQ and the export script.' : def.toP && !(def.info || []).length ? 'The page then reads the micro tables automatically when only dates are filtered.' : 'This page stays live (it takes one report date or shows latest values); the micro tables then serve CLIQinteliQ and the export script.'}
3. Change dimensions / measures: open RDL Studio, attach the RDL, Model tab, Save as report.

| File | Use | Run on | What it does |
|---|---|---|---|
${rows.map((r) => `| \`${r.name}\` | ${r.kind} | ${r.where} | ${r.what} |`).join('\n')}
`;
}

/** INDEX.md over every converted report in the data folder */
export function writeIndex(dataDir, defs) {
  const list = [...defs].sort((a, b) => a.title.localeCompare(b.title));
  const md = `# Converted RDL reports — index

${list.length} reports. Each folder \`rdl-<name>/\` has a FILES.md describing its files. Regenerated on every save.

| Report | Source RDL | Saved | Sections | SSMS checks | DBA pack |
|---|---|---|---|---|---|
${list.map((d) => `| [${d.title}](${d.id}/FILES.md) | \`${d.source}\` | ${String(d.savedAt).slice(0, 10)} | ${d.dims.length + 1} | \`${d.id}/sections/\` (${d.dims.length + 2} files) | \`${d.id}/sql/10_rcq_${d.microName}_micro.sql\` … 13 |`).join('\n')}
`;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'INDEX.md'), md);
  // one script for a DBA: everything the automatic pre-run installs on a tenant database
  fs.mkdirSync(path.join(dataDir, '_prerun'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, '_prerun', 'PRERUN_ALL.sql'), prerunAllSql(packs(dataDir, list), Number(process.env.PRERUN_REFRESH_DAYS) || 35));
}

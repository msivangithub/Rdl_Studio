// Turns an SSRS .rdl file into a report definition the engine can serve straight away:
// every RDL dataset becomes its own section endpoint (micro-query), every report parameter a typed,
// validated API parameter. Then build the screen for it (see README "Adding the next report").
//
//   npm run import-rdl --prefix server -- path/to/Report.rdl [report-id]
//
// Writes server/src/reports/<id>/report.js and server/src/reports/<id>/datasets/<DataSet>.sql
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [file, idArg] = process.argv.slice(2);
if (!file) { console.error('Usage: npm run import-rdl -- <file.rdl> [report-id]'); process.exit(2); }
const xml = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
const id = (idArg || path.basename(file, path.extname(file))).toLowerCase().replace(/[^a-z0-9-]+/g, '-');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tag = (src, t) => { const m = src.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)); return m ? unesc(m[1]) : null; };
const all = (src, t) => [...src.matchAll(new RegExp(`<${t}\\s+Name="([^"]+)"[^>]*>([\\s\\S]*?)</${t}>`, 'g'))].map((m) => ({ name: m[1], body: m[2] }));

// report parameters
const params = {};
for (const p of all(xml, 'ReportParameter')) {
  const dt = tag(p.body, 'DataType');
  const multi = /<MultiValue>true<\/MultiValue>/.test(p.body);
  const type = multi ? 'list' : dt === 'DateTime' ? 'date' : dt === 'Integer' ? 'int' : 'string';
  const hidden = /<Hidden>true<\/Hidden>/.test(p.body);
  params[p.name] = { type, prompt: tag(p.body, 'Prompt') || p.name, ...(hidden ? { hidden: true } : {}) };
}

// datasets
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reports', id);
fs.mkdirSync(path.join(dir, 'datasets'), { recursive: true });
const datasets = [];
for (const d of all(xml, 'DataSet')) {
  const cmd = tag(d.body, 'CommandText');
  if (!cmd) continue;
  const source = tag(d.body, 'DataSourceName');
  const qp = [...d.body.matchAll(/<QueryParameter\s+Name="@?([^"]+)">\s*<Value>([\s\S]*?)<\/Value>/g)]
    .map((m) => ({ name: m[1], expr: unesc(m[2]), param: (unesc(m[2]).match(/Parameters!(\w+)\.Value/) || [])[1] }));
  const fields = [...d.body.matchAll(/<Field\s+Name="([^"]+)"/g)].map((m) => m[1]);
  fs.writeFileSync(path.join(dir, 'datasets', `${d.name}.sql`), `-- ${d.name} from ${path.basename(file)} (data source ${source})\n-- fields: ${fields.join(', ')}\n${cmd.trim()}\n`);
  datasets.push({ name: d.name, source, qp, fields });
}

const bindLines = [];
const seen = new Set();
for (const ds of datasets) for (const q of ds.qp) {
  if (seen.has(q.name)) continue; seen.add(q.name);
  if (!q.param) { bindLines.push(`    // @${q.name} = ${q.expr}  (expression: bind it by hand)`); continue; }
  const t = params[q.param]?.type || 'string';
  const v = t === 'list' ? `p.${q.param}.length ? p.${q.param}.join(',') : 'All'` : `p.${q.param}`;
  const st = t === 'date' ? 'sql.Date' : t === 'int' ? 'sql.Int' : 'sql.NVarChar(sql.MAX)';
  bindLines.push(`    ${JSON.stringify(q.name)}: [${st}, ${v}],   // ${q.expr}`);
}

const out = `// Generated from ${path.basename(file)} by tools/importRdl.js. Every dataset is its own section:
//   GET /api/reports/${id}/sections/<DataSet>?<params>
// Check: data sources other than your main database, functions the login may not EXECUTE
// (e.g. dbo.englishHBS, dbo.fnSplit), hidden connection parameters (Host, SqlU, SqlP ...), and multi-value
// parameters: SSRS expands \`IN (@X)\` itself; here @X arrives as one comma string, so use a split there.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from '../../db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ds = (name) => fs.readFileSync(path.join(here, 'datasets', name + '.sql'), 'utf8');

export default {
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(path.basename(file, path.extname(file)))},
  source: ${JSON.stringify(path.basename(file))},
  params: ${JSON.stringify(params, null, 2).replace(/\n/g, '\n  ')},
  async prepare(p) {
    return { bind: {
${bindLines.join('\n')}
    } };
  },
  sections: {
${datasets.map((d) => `    // data source ${d.source}; fields ${d.fields.join(', ')}\n    ${JSON.stringify(d.name)}: { sql: ds(${JSON.stringify(d.name)}) },`).join('\n')}
  },
};
`;
fs.writeFileSync(path.join(dir, 'report.js'), out);
console.log(`Wrote ${path.relative(process.cwd(), dir)}: ${datasets.length} dataset sections, ${Object.keys(params).length} parameters.`);

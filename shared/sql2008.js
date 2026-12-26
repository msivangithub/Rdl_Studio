// SQL Server 2008 R2 check: finds syntax that needs SQL Server 2012 or newer (or compatibility level 110+).
// Comments and string literals are ignored. Used by `npm run check-sql2008` and by RDL Studio saves.
const RULES = [
  [/\bTRY_(CONVERT|CAST|PARSE)\s*\(/i, 'TRY_CONVERT / TRY_CAST / TRY_PARSE (2012): use CASE WHEN ISNUMERIC(..)=1 / ISDATE(..)=1 THEN CONVERT(..) END'],
  [/\bIIF\s*\(/i, 'IIF (2012): use CASE WHEN .. THEN .. ELSE .. END'],
  [/\bCONCAT(_WS)?\s*\(/i, 'CONCAT (2012): use + with ISNULL(..)'],
  [/\bFORMAT\s*\(/i, 'FORMAT (2012): use CONVERT(varchar, .., style)'],
  [/\bCHOOSE\s*\(/i, 'CHOOSE (2012): use CASE'],
  [/\b(EOMONTH|DATEFROMPARTS|DATETIMEFROMPARTS|DATETIME2FROMPARTS|SMALLDATETIMEFROMPARTS|TIMEFROMPARTS|DATEDIFF_BIG|DATE_BUCKET|DATETRUNC)\s*\(/i, 'date function from 2012+: use DATEADD / DATEDIFF'],
  [/\b(LAG|LEAD|FIRST_VALUE|LAST_VALUE|PERCENTILE_CONT|PERCENTILE_DISC|CUME_DIST|PERCENT_RANK)\s*\(/i, 'analytic function (2012): use ROW_NUMBER() and a self join'],
  [/\bOVER\s*\((?:[^()]|\([^()]*\))*\bORDER\s+BY\b(?:[^()]|\([^()]*\))*\)/i, 'OVER (ORDER BY ..) on an aggregate (2012) — only ROW_NUMBER/RANK/DENSE_RANK/NTILE may have ORDER BY', (m, before) => !/\b(ROW_NUMBER|RANK|DENSE_RANK|NTILE)\s*\(\s*[^()]*\)\s*$/i.test(before)],
  [/\b(ROWS|RANGE)\s+(BETWEEN|UNBOUNDED|CURRENT)\b/i, 'window frame ROWS/RANGE (2012)'],
  [/\bOFFSET\s+\S+\s+ROWS?\b/i, 'OFFSET .. FETCH (2012): use ROW_NUMBER()'],
  [/\bTHROW\b/i, 'THROW (2012): use RAISERROR(.., 16, 1)'],
  [/\bCREATE\s+OR\s+ALTER\b/i, 'CREATE OR ALTER (2016): IF OBJECT_ID(..) IS NULL EXEC(\'CREATE ..\') then ALTER'],
  [/\b(DROP|ALTER)\s+\w+\s+IF\s+EXISTS\b/i, 'DROP .. IF EXISTS (2016): IF OBJECT_ID(..) IS NOT NULL DROP ..'],
  [/\b(ISJSON|OPENJSON|JSON_VALUE|JSON_QUERY|JSON_MODIFY|JSON_OBJECT|JSON_ARRAY)\s*\(/i, 'JSON function (2016)'],
  [/\b(STRING_SPLIT|STRING_AGG|STRING_ESCAPE|TRANSLATE|GREATEST|LEAST|GENERATE_SERIES)\s*\(/i, 'string/set function from 2016+: use dbo.fnSplit / FOR XML PATH'],
  [/(?<![LR])\bTRIM\s*\(/i, 'TRIM (2017): use LTRIM(RTRIM(..))'],
  [/\bCREATE\s+SEQUENCE\b|\bNEXT\s+VALUE\s+FOR\b/i, 'SEQUENCE (2012): use IDENTITY'],
  [/\bAT\s+TIME\s+ZONE\b/i, 'AT TIME ZONE (2016)'],
  [/\bWITH\s+RESULT\s+SETS\b/i, 'WITH RESULT SETS (2012)'],
];

/** blank out comments and string literals, keeping line numbers */
export function stripSql(text) {
  return String(text)
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length))
    .replace(/N?'(?:[^']|'')*'/g, (m) => "'" + m.slice(1, -1).replace(/[^\n]/g, ' ') + "'");
}

/** -> [{ line, rule, text }] */
export function check2008(text) {
  const s = stripSql(text), out = [];
  for (const [re, rule, keep] of RULES) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    for (const m of s.matchAll(g)) {
      if (keep && !keep(m[0], s.slice(Math.max(0, m.index - 80), m.index))) continue;
      const line = s.slice(0, m.index).split('\n').length;
      out.push({ line, rule, text: String(text).split('\n')[line - 1].trim().slice(0, 160) });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

// The SQL each converted report installs on a tenant's ERP database (its RDL Studio micro pack), in run order.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { microUsable } from '../engine/convert.js';

/** [{ id, title, micro, file, text, hash }] for every converted report that has a micro pack */
export function packs(dataDir, defs) {
  return defs.filter(microUsable).sort((a, b) => a.title.localeCompare(b.title)).map((d) => {
    const file = `sql/10_rcq_${d.microName}_micro.sql`, full = path.join(dataDir, d.id, file);
    if (!fs.existsSync(full)) return null;
    const text = fs.readFileSync(full, 'utf8');
    return { id: d.id, title: d.title, micro: d.microName, file, text, hash: crypto.createHash('sha1').update(text).digest('hex') };
  }).filter(Boolean);
}

/** split a script on GO lines, like SSMS / sqlcmd */
export const batches = (text) => text.split(/^\s*GO\s*;?\s*$/gim).map((b) => b.trim()).filter((b) => b && !/^(--[^\n]*\s*|\/\*[\s\S]*?\*\/\s*)*$/.test(b));

export const SETUP_TABLE = `IF SCHEMA_ID('rcq') IS NULL EXEC('CREATE SCHEMA rcq');
IF OBJECT_ID('rcq.AppSetup', 'U') IS NULL
CREATE TABLE rcq.AppSetup(Report NVARCHAR(100) NOT NULL PRIMARY KEY, PackHash CHAR(40) NOT NULL, Status NVARCHAR(10) NOT NULL,
  Message NVARCHAR(1000) NULL, Ms INT NULL, At DATETIME NOT NULL DEFAULT(GETDATE()));`;

/** drop the micro tables of a report whose model changed (the pack recreates them, the refresh refills them) */
export const dropTables = (micro) => `IF OBJECT_ID('rcq.${micro}_Agg', 'U') IS NOT NULL DROP TABLE rcq.${micro}_Agg;
IF OBJECT_ID('rcq.${micro}_Fact', 'U') IS NOT NULL DROP TABLE rcq.${micro}_Fact;`;

export const refreshSql = (micro, days) => `EXEC rcq.usp_${micro}_Refresh @Days = ${Number(days) || 35};`;

export const recordSql = (p, status, message) => `MERGE rcq.AppSetup AS t USING (SELECT N'${p.micro}' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '${p.hash}', Status = N'${status}', Message = ${message ? `N'${String(message).slice(0, 900).replace(/'/g, "''")}'` : 'NULL'}, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'${p.micro}', '${p.hash}', N'${status}', ${message ? `N'${String(message).slice(0, 900).replace(/'/g, "''")}'` : 'NULL'});`;

/** one file a DBA can run in SSMS on a tenant database: the same as the automatic pre-run */
export function prerunAllSql(list, days) {
  const out = [`/* PRERUN_ALL.sql — installs the SQL of every converted report on ONE tenant ERP database, so reports open
   instantly. The app does the same automatically when a tenant first logs in (and after a report changes).
   RUN ON: the tenant's ERP database, as a login that may create schema / tables / procedures (db_owner).
   Safe to run again: each report is skipped when rcq.AppSetup shows the same pack already installed.
   Reports: ${list.length} · initial refresh: last ${days} days.  Generated ${new Date().toISOString().slice(0, 10)}. */
SET NOCOUNT ON;
GO
${SETUP_TABLE}
GO`];
  for (const p of list) {
    out.push(`/* ===================== ${p.title} (${p.id}) ===================== */
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'${p.micro}' AND PackHash = '${p.hash}' AND Status = N'OK')
  BEGIN PRINT 'skip ${p.title.replace(/'/g, "''")}: already installed'; SET NOEXEC ON; END
GO
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'${p.micro}' AND PackHash <> '${p.hash}')
BEGIN
${dropTables(p.micro)}
END
GO
${recordSql(p, 'RUNNING')}
GO
${p.text.trim()}
GO
${refreshSql(p.micro, days)}
GO
${recordSql(p, 'OK')}
GO
SET NOEXEC OFF;
GO`);
  }
  out.push(`SELECT Report, Status, Message, At FROM rcq.AppSetup ORDER BY Report;`);
  return out.join('\n');
}

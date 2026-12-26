# Report Designer and report definitions in the database (2.1.0)

## Report Designer: change any converted report without code

Open it from the sidebar (✎ next to each converted report) or from the report page (“Open in Report Designer”).
Address: `#/studio/designer/<report id>`. Only RDL Studio admins (`STUDIO_ADMINS`) can open it in multi-company
mode; in single-database mode everyone can (same rule as RDL Studio).

| Tab | What you can change (same idea as MS Report Builder) |
|---|---|
| **Parameters** | Name, SQL name (@name), Prompt, Data type (Text, Integer, Float, Date/Time, Boolean), Allow blank, Allow null, Allow multiple values, Visible / Hidden / Internal, Available values (none, a list of label + value, or a dataset with value and label fields), Default values (none, values, =Today(), All, or from a dataset), order on the filter bar (drag or ↑ ↓), the report's From / To date pair. Add and delete (with a warning when SQL still uses it). |
| **Datasets / SQL** | The SQL of the main dataset and of every list dataset, with line numbers. Lines SQL Server 2008 R2 would reject (TRY_CONVERT, IIF, CONCAT, FORMAT, STRING_SPLIT, TRIM, OFFSET/FETCH, LAG/LEAD, DROP … IF EXISTS, CREATE OR ALTER, …) are marked ⚠ and listed at the top. **Test SQL** runs it on the live database with values you type and shows the first 10 rows, the columns and their types, or SQL Server's error. Add / delete / rename list datasets. A list dataset that reads another parameter (`WHERE Supplier IN (@Supplier)`) becomes a cascading list. |
| **Columns / Layout** | Every column of the main dataset: Measure (summed: headline tiles and every table), Section (one table per value), Info (latest value) or Not shown; display name, format (`#,##0.00`, `#,##0`, `0.0%`, `N2`, `P1`, `C2`), width, visible, order. “Apply to” = all sections, the headline tiles, or one section; sections can be hidden. Add a column the SQL returns (Test SQL lists new ones; numeric ones arrive as measures). |
| **Filters** | Extra filters the user fills in at run time. Each has a label, the parameter it reads, a SQL condition (`AND SiteCode IN (@Site)`, `AND Age >= @MinAge`) and its place on the filter bar. It applies to the rows the dataset returns (any column it returns), or inside the SQL at a `/*@FILTERS*/` marker. An empty value or All skips it. |

**Save** checks everything (names, missing parameters, columns the SQL does not return, SQL Server 2008 R2), then:
1. writes `server/reports-data/<id>/report.json` (the one before goes to `reports-data/_history/<id>/`),
2. re-writes the report's section SQL files (`sections/*.sql`) so SSMS runs exactly what the app runs,
3. saves to RC26masterDB `webapp.ReportDefinition` (the version before goes to `webapp.ReportDefinitionHistory`),
4. replaces the report in the running app (no restart).

**History** lists earlier versions; **Restore** puts one back. `npm run regenerate` keeps Report Designer changes
(they are stored in report.json → `designer.overrides`). Saving a changed RDL in RDL Studio replaces them (the
version before is in the history).

## Nothing lost on a reinstall: report definitions in RC26masterDB

`server/sql/master/02_report_definitions.sql` (SQL Server 2008 R2 to 2022, safe to run again):

| Object | Holds |
|---|---|
| `webapp.ReportDefinition` | one row per report: ReportId, ReportName, ReportJson (full report.json), SourceRdl (the original RDL), Version, CreatedAt/By, UpdatedAt/By (UTC) |
| `webapp.ReportDefinitionFile` | every other file of the report folder: the RDL Studio SQL pack (micro tables, procedures, views, agent job, validation), section SQL, tally check, grants, docs |
| `webapp.ReportDefinitionHistory` | every earlier report.json, with who replaced it and when |
| `webapp.usp_ReportDefinition_List / _Get / _Save / _SaveFile / _KeepFiles / _Delete / _History` | the only way the app reads and writes them (the app login gets EXECUTE only) |

- **At start-up** (multi-company mode, `MASTER_SERVER` set) the tables are created when `MASTER_ADMIN_USER` (or
  `MASTER_USER`) may create tables; otherwise the log says what a DBA must run. Then, per report, the newer side
  wins: a database row newer than report.json (or whose folder is missing) is written to disk; a report.json newer
  than its row (or with no row) is copied to the database. `REPORTS_DB_SYNC=both|pull|push|off`.
- **Every save** in RDL Studio or the Report Designer writes disk and database. Deleting a report marks the row
  deleted (it stays restorable).
- `npm run reports:install` creates the tables (as `MASTER_ADMIN_USER`).
- `npm run reports:push` copies every report folder into the database (first-time setup).
- `npm run reports:pull` writes every report from the database to `reports-data` (restore after a reinstall).
- Single-database mode (no master database): disk only, with copies in `reports-data/_history/`.

## SupplierStockMovementDetailed: why the tiles showed 0.00

The RDL's main query filters sites with `CS.Branchid IN (SELECT Item FROM @BranchItems)` and has **no “All”
branch** for Site (Supplier and Bill have one). SSRS always sends the real site codes. The app's “All” on Select
Site must therefore send every site code; the screen in the PDF (version 1.7.0) sent the word `All`, so every row
was filtered out and every tile was 0.00. The dates were not the cause: the RDL reads FromDate / ToDate into
@intFromDate / @intToDate but the date lines are commented out, so the report ignores dates (they are hidden in
SSRS too).

- Since 1.9.0 the app sends the full site list for “All” (`expandAll`). Use 2.1.0 (sidebar shows the version).
- 2.1.0: the SSMS files `sections/*.sql` and `00_tally_check.sql` now expand All the same way (they returned nothing
  with `@Branch = N'All'`).
- 2.1.0: when a report's SQL ignores its dates, the “No data” note says so and lists the filters sent, instead of
  pointing at the invoice dates.

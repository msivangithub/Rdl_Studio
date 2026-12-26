# CalendarStyleSalesReport — generated files

Converted from `CalendarStyleSalesReport.rdl` on 2026-12-16 · report id `rdl-calendarstylesalesreport` · opens at `#/rdl-calendarstylesalesreport`
Dataset DataSet1 · dimensions: Branchid, Week · measures: NetSales · drill: Week
Parameters: @Month (string), @Branch (list)
Filter bar (as in SSRS): Firm (company) · Select Month (string) · Select Site (multi)

How to go on:
0. Rights (DBA, once): run `sql/00_grants_…` on the ERP database so the app's read-only login may call the functions this report uses.
1. Check: run `sections/00_tally_check.sql` in SSMS on the ERP database, then any `sections/*.sql` and compare with SSRS.
2. Speed up (optional, DBA): run `sql/10_…`, then `sql/11_…`, then `sql/12_…` to validate. This page stays live (it takes one report date or shows latest values); the micro tables then serve CLIQinteliQ and the export script.
3. Change dimensions / measures: open RDL Studio, attach the RDL, Model tab, Save as report.

| File | Use | Run on | What it does |
|---|---|---|---|
| `sql/00_grants_CalendarStyleSalesReport.sql` | Rights (DBA) | ERP database (DBA) | Run first on the ERP database: gives the app's read-only login EXECUTE / SELECT on the functions this report calls. |
| `sections/00_tally_check.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Start here. PASS / CHECK per dimension: every dimension must add up to the headline totals for the same filters. |
| `sections/d-Branchid.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Branchid”: totals by Branchid and the drill split, exactly as the page runs it. |
| `sections/d-Week.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Week”: totals by Week and the drill split, exactly as the page runs it. |
| `sections/kpis.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Headline section: totals of all measures and ratios, exactly as the page runs it. |
| `sql/10_rcq_CalendarStyleSalesReport_micro.sql` | DBA install | ERP database (DBA) | Creates schema rcq: Fact and Agg tables, report procedure, refresh procedure, instant functions fn_<Report>_By / _BySub, CLIQ view, read grants. Run once as DBA. |
| `sql/11_rcq_CalendarStyleSalesReport_agent_job.sql` | DBA install | msdb on the ERP server (sysadmin) | SQL Agent job (msdb, sysadmin): refresh the last 2 days every 15 minutes and the last 35 days nightly. Set @db, run after 10. |
| `sql/12_rcq_CalendarStyleSalesReport_validate.sql` | DBA check | ERP database (DBA, read-only) | Read-only check after the first refresh: micro tables vs the original report query, row counts and every measure, for a closed period. |
| `report.json` | App | App server (read by the app) | What the app runs: parameters, list datasets, dimensions, measures, ratios, dataset SQL. Edit via RDL Studio → Model and save again. |
| `sql/micro-export-CalendarStyleSalesReport.js` | Tool | Any machine with Node (read-only login) | Node script: exports rcq.<Report>_Agg as one gzip JSON per month, for screens that must open instantly. |
| `FILES.md` | Docs | — | This list. |
| `sql/CalendarStyleSalesReport_analysis.md` | Docs | — | RDL Studio analysis: datasets, tables read, layout, formulas, security findings. |
| `sql/CalendarStyleSalesReport_formulas.json` | Docs | — | Every expression of the RDL with its meaning, SQL and JavaScript. |
| `sql/CalendarStyleSalesReport_README.md` | Docs | — | RDL Studio notes for this pack: order to run, refresh, how to query. |
| `source.rdl` | Source | — | The RDL (or SQL) exactly as saved. |
| `studio-model.json` | Source | — | The RDL Studio model used (dimensions, measures, ratios, date field and mode). |

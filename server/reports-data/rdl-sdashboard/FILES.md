# SDashBoard — generated files

Converted from `SDashBoard.rdl` on 2026-12-16 · report id `rdl-sdashboard` · opens at `#/rdl-sdashboard`
Dataset DataSet1 · dimensions: SiteName, Supplier, Division, Department, CategoryName, BrandName, SmName, SchemeName, SalesTime, LDiscAmt, Design · measures: InvTotal, SalesQty, PurRate, GrossProfit, GstAmt · drill: SiteName
Parameters: @FromDate (date), @ToDate (date), @DivName (list), @DepName (list), @Supplier (list), @Branch (list)
Filter bar (as in SSRS): Select Firm (company) · Financial Year (company) · From Date (date) · To Date (date) · Division (multi) · Department (multi) · Supplier (multi) · Select SiteName (multi)

How to go on:
0. Rights (DBA, once): run `sql/00_grants_…` on the ERP database so the app's read-only login may call the functions this report uses.
1. Check: run `sections/00_tally_check.sql` in SSMS on the ERP database, then any `sections/*.sql` and compare with SSRS.
2. Speed up (optional, DBA): run `sql/10_…`, then `sql/11_…`, then `sql/12_…` to validate. The page then reads the micro tables automatically when only dates are filtered.
3. Change dimensions / measures: open RDL Studio, attach the RDL, Model tab, Save as report.

| File | Use | Run on | What it does |
|---|---|---|---|
| `sql/00_grants_SDashBoard.sql` | Rights (DBA) | ERP database (DBA) | Run first on the ERP database: gives the app's read-only login EXECUTE / SELECT on the functions this report calls. |
| `sections/00_tally_check.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Start here. PASS / CHECK per dimension: every dimension must add up to the headline totals for the same filters. |
| `sections/d-BrandName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “BrandName”: totals by BrandName and the drill split, exactly as the page runs it. |
| `sections/d-CategoryName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “CategoryName”: totals by CategoryName and the drill split, exactly as the page runs it. |
| `sections/d-Department.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Department”: totals by Department and the drill split, exactly as the page runs it. |
| `sections/d-Design.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Design”: totals by Design and the drill split, exactly as the page runs it. |
| `sections/d-Division.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Division”: totals by Division and the drill split, exactly as the page runs it. |
| `sections/d-LDiscAmt.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “LDiscAmt”: totals by LDiscAmt and the drill split, exactly as the page runs it. |
| `sections/d-SalesTime.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “SalesTime”: totals by SalesTime and the drill split, exactly as the page runs it. |
| `sections/d-SchemeName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “SchemeName”: totals by SchemeName and the drill split, exactly as the page runs it. |
| `sections/d-SiteName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “SiteName”: totals by SiteName and the drill split, exactly as the page runs it. |
| `sections/d-SmName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “SmName”: totals by SmName and the drill split, exactly as the page runs it. |
| `sections/d-Supplier.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Supplier”: totals by Supplier and the drill split, exactly as the page runs it. |
| `sections/kpis.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Headline section: totals of all measures and ratios, exactly as the page runs it. |
| `sql/10_rcq_SDashBoard_micro.sql` | DBA install | ERP database (DBA) | Creates schema rcq: Fact and Agg tables, report procedure, refresh procedure, instant functions fn_<Report>_By / _BySub, CLIQ view, read grants. Run once as DBA. |
| `sql/11_rcq_SDashBoard_agent_job.sql` | DBA install | msdb on the ERP server (sysadmin) | SQL Agent job (msdb, sysadmin): refresh the last 2 days every 15 minutes and the last 35 days nightly. Set @db, run after 10. |
| `sql/13_dashboard_SDashBoard_jobs.sql` | DBA install | CLIQinteliQ dashboard database | Run on the CLIQinteliQ dashboard database: pull job (created disabled) for the dataset mapped in RDL Studio. |
| `sql/12_rcq_SDashBoard_validate.sql` | DBA check | ERP database (DBA, read-only) | Read-only check after the first refresh: micro tables vs the original report query, row counts and every measure, for a closed period. |
| `report.json` | App | App server (read by the app) | What the app runs: parameters, list datasets, dimensions, measures, ratios, dataset SQL. Edit via RDL Studio → Model and save again. |
| `sql/micro-export-SDashBoard.js` | Tool | Any machine with Node (read-only login) | Node script: exports rcq.<Report>_Agg as one gzip JSON per month, for screens that must open instantly. |
| `FILES.md` | Docs | — | This list. |
| `sql/SDashBoard_analysis.md` | Docs | — | RDL Studio analysis: datasets, tables read, layout, formulas, security findings. |
| `sql/SDashBoard_formulas.json` | Docs | — | Every expression of the RDL with its meaning, SQL and JavaScript. |
| `sql/SDashBoard_README.md` | Docs | — | RDL Studio notes for this pack: order to run, refresh, how to query. |
| `source.rdl` | Source | — | The RDL (or SQL) exactly as saved. |
| `studio-model.json` | Source | — | The RDL Studio model used (dimensions, measures, ratios, date field and mode). |

# SupplierStockMovementDetailed — generated files

Converted from `SupplierStockMovementDetailed.rdl` on 2026-12-16 · report id `rdl-supplierstockmovementdetailed` · opens at `#/rdl-supplierstockmovementdetailed`
Dataset DataSet1 · dimensions: PartyName, customeArticle, Branchid, MNID, Refno · measures: OPQTY, OPVALUE, OPMRPVALUE, RECQTY, RECVALUE, RECMRPVALUE, EXPQTY, EXPVALUE, EXPMRPVALUE, RETURNQTY, RETURNVALUE, RETURNMRPVALUE, BRANCHRETQTY, BRANCHRETVALUE, BRANCHRETMRPVALUE, POSQTY, POSVALUE, POSMRPVALUE, POSRETQTY, POSRETVALUE, POSRETMRPVALUE, EXCESSQTY, EXCESSVALUE, EXCESSMRPVALUE, SHORTQTY, SHORTVALUE, SHORTMRPVALUE, BALQTY, BALVALUE, BALMRPVALUE · drill: Branchid
Parameters: @Groupwise (list), @Supplier (list), @Bill (list), @Branch (list), @FromDate (date), @ToDate (date)
Filter bar (as in SSRS): FIRM (company) · Select Supplier (multi) · GroupBy (multi) · Select Bills (multi, from Supplier) · Select Site (multi) · Column Basket (multi, design only)

How to go on:
0. Rights (DBA, once): run `sql/00_grants_…` on the ERP database so the app's read-only login may call the functions this report uses.
1. Check: run `sections/00_tally_check.sql` in SSMS on the ERP database, then any `sections/*.sql` and compare with SSRS.
2. Speed up (optional, DBA): run `sql/10_…`, then `sql/11_…`, then `sql/12_…` to validate. The page then reads the micro tables automatically when only dates are filtered.
3. Change dimensions / measures: open RDL Studio, attach the RDL, Model tab, Save as report.

| File | Use | Run on | What it does |
|---|---|---|---|
| `sql/00_grants_SupplierStockMovementDetailed.sql` | Rights (DBA) | ERP database (DBA) | Run first on the ERP database: gives the app's read-only login EXECUTE / SELECT on the functions this report calls. |
| `sections/00_tally_check.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Start here. PASS / CHECK per dimension: every dimension must add up to the headline totals for the same filters. |
| `sections/d-Branchid.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Branchid”: totals by Branchid and the drill split, exactly as the page runs it. |
| `sections/d-customeArticle.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “customeArticle”: totals by customeArticle and the drill split, exactly as the page runs it. |
| `sections/d-MNID.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “MNID”: totals by MNID and the drill split, exactly as the page runs it. |
| `sections/d-PartyName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “PartyName”: totals by PartyName and the drill split, exactly as the page runs it. |
| `sections/d-Refno.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Refno”: totals by Refno and the drill split, exactly as the page runs it. |
| `sections/kpis.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Headline section: totals of all measures and ratios, exactly as the page runs it. |
| `sql/10_rcq_SupplierStockMovementDetailed_micro.sql` | DBA install | ERP database (DBA) | Creates schema rcq: Fact and Agg tables, report procedure, refresh procedure, instant functions fn_<Report>_By / _BySub, CLIQ view, read grants. Run once as DBA. |
| `sql/11_rcq_SupplierStockMovementDetailed_agent_job.sql` | DBA install | msdb on the ERP server (sysadmin) | SQL Agent job (msdb, sysadmin): refresh the last 2 days every 15 minutes and the last 35 days nightly. Set @db, run after 10. |
| `sql/12_rcq_SupplierStockMovementDetailed_validate.sql` | DBA check | ERP database (DBA, read-only) | Read-only check after the first refresh: micro tables vs the original report query, row counts and every measure, for a closed period. |
| `report.json` | App | App server (read by the app) | What the app runs: parameters, list datasets, dimensions, measures, ratios, dataset SQL. Edit via RDL Studio → Model and save again. |
| `sql/micro-export-SupplierStockMovementDetailed.js` | Tool | Any machine with Node (read-only login) | Node script: exports rcq.<Report>_Agg as one gzip JSON per month, for screens that must open instantly. |
| `FILES.md` | Docs | — | This list. |
| `sql/SupplierStockMovementDetailed_analysis.md` | Docs | — | RDL Studio analysis: datasets, tables read, layout, formulas, security findings. |
| `sql/SupplierStockMovementDetailed_formulas.json` | Docs | — | Every expression of the RDL with its meaning, SQL and JavaScript. |
| `sql/SupplierStockMovementDetailed_README.md` | Docs | — | RDL Studio notes for this pack: order to run, refresh, how to query. |
| `source.rdl` | Source | — | The RDL (or SQL) exactly as saved. |
| `studio-model.json` | Source | — | The RDL Studio model used (dimensions, measures, ratios, date field and mode). |
| `sections/lookup-Bill.sql` | Other | — |  |

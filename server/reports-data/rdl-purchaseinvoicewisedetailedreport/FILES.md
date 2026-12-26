# PurchaseInvoiceWiseDetailedReport — generated files

Converted from `PurchaseInvoiceWiseDetailedReport.rdl` on 2026-12-26 · report id `rdl-purchaseinvoicewisedetailedreport` · opens at `#/rdl-purchaseinvoicewisedetailedreport`
Dataset DataSet1 · dimensions: Branchid, City, Vend_name, EntryDate, InvoiceNo, InvoiceDate, CatName · measures: PurQty, PurValue, PurRetQty, PRetValue, TransferOut, TransferIn, OtherIn, SalesQty, SalesValue, SalesRet, SalesRetValue, OtherOut, BalQty, BalQtyValu, MRP_SPL · drill: City
Parameters: @FromDate (date), @ToDate (date), @VendorList (list), @Branch (list)
Filter bar (as in SSRS): From Date (date) · To Date (date) · Select Supplier (multi) · Select Branch (multi)

How to go on:
0. Rights (DBA, once): run `sql/00_grants_…` on the ERP database so the app's read-only login may call the functions this report uses.
1. Check: run `sections/00_tally_check.sql` in SSMS on the ERP database, then any `sections/*.sql` and compare with SSRS.
2. Speed up (optional, DBA): run `sql/10_…`, then `sql/11_…`, then `sql/12_…` to validate. This page stays live: the report has more than one date column (for example entry date and invoice date), and the micro tables are filed under only one of them. They then serve CLIQinteliQ and the export script.
3. Change dimensions / measures: open RDL Studio, attach the RDL, Model tab, Save as report.

| File | Use | Run on | What it does |
|---|---|---|---|
| `sql/00_grants_PurchaseInvoiceWiseDetailedReport.sql` | Rights (DBA) | ERP database (DBA) | Run first on the ERP database: gives the app's read-only login EXECUTE / SELECT on the functions this report calls. |
| `sections/00_tally_check.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Start here. PASS / CHECK per dimension: every dimension must add up to the headline totals for the same filters. |
| `sections/d-Branchid.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Branchid”: totals by Branchid and the drill split, exactly as the page runs it. |
| `sections/d-CatName.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “CatName”: totals by CatName and the drill split, exactly as the page runs it. |
| `sections/d-City.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “City”: totals by City and the drill split, exactly as the page runs it. |
| `sections/d-EntryDate.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “EntryDate”: totals by EntryDate and the drill split, exactly as the page runs it. |
| `sections/d-InvoiceDate.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “InvoiceDate”: totals by InvoiceDate and the drill split, exactly as the page runs it. |
| `sections/d-InvoiceNo.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “InvoiceNo”: totals by InvoiceNo and the drill split, exactly as the page runs it. |
| `sections/d-Vend_name.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Section “Vend_name”: totals by Vend_name and the drill split, exactly as the page runs it. |
| `sections/kpis.sql` | Check (SSMS) | ERP database (SSMS, read-only login OK) | Headline section: totals of all measures and ratios, exactly as the page runs it. |
| `sql/10_rcq_PurchaseInvoiceWiseDetailedReport_micro.sql` | DBA install | ERP database (DBA) | Creates schema rcq: Fact and Agg tables, report procedure, refresh procedure, instant functions fn_<Report>_By / _BySub, CLIQ view, read grants. Run once as DBA. |
| `sql/11_rcq_PurchaseInvoiceWiseDetailedReport_agent_job.sql` | DBA install | msdb on the ERP server (sysadmin) | SQL Agent job (msdb, sysadmin): refresh the last 2 days every 15 minutes and the last 35 days nightly. Set @db, run after 10. |
| `sql/12_rcq_PurchaseInvoiceWiseDetailedReport_validate.sql` | DBA check | ERP database (DBA, read-only) | Read-only check after the first refresh: micro tables vs the original report query, row counts and every measure, for a closed period. |
| `report.json` | App | App server (read by the app) | What the app runs: parameters, list datasets, dimensions, measures, ratios, dataset SQL. Edit via RDL Studio → Model and save again. |
| `sql/micro-export-PurchaseInvoiceWiseDetailedReport.js` | Tool | Any machine with Node (read-only login) | Node script: exports rcq.<Report>_Agg as one gzip JSON per month, for screens that must open instantly. |
| `FILES.md` | Docs | — | This list. |
| `sql/PurchaseInvoiceWiseDetailedReport_analysis.md` | Docs | — | RDL Studio analysis: datasets, tables read, layout, formulas, security findings. |
| `sql/PurchaseInvoiceWiseDetailedReport_formulas.json` | Docs | — | Every expression of the RDL with its meaning, SQL and JavaScript. |
| `sql/PurchaseInvoiceWiseDetailedReport_README.md` | Docs | — | RDL Studio notes for this pack: order to run, refresh, how to query. |
| `source.rdl` | Source | — | The RDL (or SQL) exactly as saved. |
| `studio-model.json` | Source | — | The RDL Studio model used (dimensions, measures, ratios, date field and mode). |

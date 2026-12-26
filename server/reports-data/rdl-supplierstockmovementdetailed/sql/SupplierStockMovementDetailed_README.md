# SupplierStockMovementDetailed → CLIQinteliQ (micro model)

| # | File | Run on |
|---|---|---|
| 1 | 10_rcq_SupplierStockMovementDetailed_micro.sql | ERP database (DBA) — procedures, micro fact + aggregate, refresh, instant functions |
| 2 | EXEC rcq.usp_SupplierStockMovementDetailed_Refresh @From = 'YYYY-04-01' | ERP database — first load |
| 3 | 12_rcq_SupplierStockMovementDetailed_validate.sql | ERP database — PASS/CHECK: fact = report, aggregate = fact, dates, speed |
| 4 | 11_rcq_SupplierStockMovementDetailed_agent_job.sql | ERP server (sysadmin) — refresh every 15 min, 35 days nightly |
| opt | micro-export-SupplierStockMovementDetailed.js | Node — monthly gzip JSON micro files from the aggregate |

Instant queries: `SELECT * FROM rcq.fn_SupplierStockMovementDetailed_By(N'<dimension>', @From, @To)` · dimensions: PartyName, customeArticle, Branchid, MNID, Refno, _ALL.

## Security findings
- [high] Data source DataSource1 takes the SQL login and password from report parameters. They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- [high] Data source DataSource2 takes the SQL login and password from report parameters. They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- [low] Dataset DataSet1 reads WITH (NOLOCK). Fine for dashboards; totals can move while invoices are being saved. The validation script compares closed periods only.
- [low] Dataset DataSet5 uses IN (@param). Rewritten in the procedure to accept All or a comma list through dbo.fnSplit.
- [high] Dataset DSET_ERP returns SqlPwd, ClientPwd, ProductKey to the report. Secrets travel to every viewer of the report. Select only the columns the report needs.
- [high] Dataset DSET_ERPFIRM returns SqlPwd, ClientPwd, ProductKey to the report. Secrets travel to every viewer of the report. Select only the columns the report needs.

/* CLIQinteliQ — validation for DashBoard. RUN ON: the ERP database after the first refresh. Read-only (temp tables). Set a CLOSED period. */
SET NOCOUNT ON;
DECLARE @From DATE, @To DATE, @f DATETIME, @t DATETIME;
SET @From = '2026-11-30'; SET @To = '2026-11-30'; SET @f = @From; SET @t = @To;   -- the report takes one date: validate one closed day

PRINT '=== 1. Fact = report procedure (row count and every measure) ===';
CREATE TABLE #rpt([SlNo] NVARCHAR(400) NULL, [SiteCode] NVARCHAR(400) NULL, [SiteNumber] NVARCHAR(400) NULL, [SiteName] NVARCHAR(400) NULL, [Rownumber] NVARCHAR(400) NULL, [NoOfBills] DECIMAL(19,4) NULL, [ExchBills] DECIMAL(19,4) NULL, [CancelBills] DECIMAL(19,4) NULL, [ExchAmt] DECIMAL(19,4) NULL, [CancelAmt] DECIMAL(19,4) NULL, [LastBillTime] NVARCHAR(400) NULL, [NetSales] NVARCHAR(400) NULL, [SumNet] DECIMAL(19,4) NULL);
INSERT INTO #rpt EXEC rcq.usp_DashBoard_DataSet1 @FromDate = @f;
SELECT CASE WHEN r.n = f.n AND ABS(ISNULL(r.[SumNet],0) - ISNULL(f.[SumNet],0)) < 1 AND ABS(ISNULL(r.[NoOfBills],0) - ISNULL(f.[NoOfBills],0)) < 1 AND ABS(ISNULL(r.[ExchBills],0) - ISNULL(f.[ExchBills],0)) < 1 AND ABS(ISNULL(r.[CancelBills],0) - ISNULL(f.[CancelBills],0)) < 1 AND ABS(ISNULL(r.[ExchAmt],0) - ISNULL(f.[ExchAmt],0)) < 1 AND ABS(ISNULL(r.[CancelAmt],0) - ISNULL(f.[CancelAmt],0)) < 1 THEN 'PASS' ELSE 'CHECK' END AS result,
       r.n AS report_rows, f.n AS fact_rows, r.[SumNet] AS report_SumNet, f.[SumNet] AS fact_SumNet, r.[NoOfBills] AS report_NoOfBills, f.[NoOfBills] AS fact_NoOfBills, r.[ExchBills] AS report_ExchBills, f.[ExchBills] AS fact_ExchBills, r.[CancelBills] AS report_CancelBills, f.[CancelBills] AS fact_CancelBills, r.[ExchAmt] AS report_ExchAmt, f.[ExchAmt] AS fact_ExchAmt, r.[CancelAmt] AS report_CancelAmt, f.[CancelAmt] AS fact_CancelAmt
  FROM (SELECT COUNT(*) n, SUM([SumNet]) [SumNet], SUM([NoOfBills]) [NoOfBills], SUM([ExchBills]) [ExchBills], SUM([CancelBills]) [CancelBills], SUM([ExchAmt]) [ExchAmt], SUM([CancelAmt]) [CancelAmt] FROM #rpt) r
 CROSS JOIN (SELECT COUNT(*) n, SUM([SumNet]) [SumNet], SUM([NoOfBills]) [NoOfBills], SUM([ExchBills]) [ExchBills], SUM([CancelBills]) [CancelBills], SUM([ExchAmt]) [ExchAmt], SUM([CancelAmt]) [CancelAmt] FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @From AND @To) f;

PRINT '=== 2. Every dimension in Agg adds up to the fact ===';
SELECT a.Dim, CASE WHEN ABS(ISNULL(a.[SumNet],0) - ISNULL(f.[SumNet],0)) < 1 AND ABS(ISNULL(a.[NoOfBills],0) - ISNULL(f.[NoOfBills],0)) < 1 AND ABS(ISNULL(a.[ExchBills],0) - ISNULL(f.[ExchBills],0)) < 1 AND ABS(ISNULL(a.[CancelBills],0) - ISNULL(f.[CancelBills],0)) < 1 AND ABS(ISNULL(a.[ExchAmt],0) - ISNULL(f.[ExchAmt],0)) < 1 AND ABS(ISNULL(a.[CancelAmt],0) - ISNULL(f.[CancelAmt],0)) < 1 AND a.Lines = f.n THEN 'PASS' ELSE 'CHECK' END AS result, a.Lines AS agg_lines, f.n AS fact_lines
  FROM (SELECT Dim, SUM(Lines) Lines, SUM([SumNet]) [SumNet], SUM([NoOfBills]) [NoOfBills], SUM([ExchBills]) [ExchBills], SUM([CancelBills]) [CancelBills], SUM([ExchAmt]) [ExchAmt], SUM([CancelAmt]) [CancelAmt] FROM rcq.DashBoard_Agg WHERE Dt BETWEEN @From AND @To GROUP BY Dim) a
 CROSS JOIN (SELECT COUNT(*) n, SUM([SumNet]) [SumNet], SUM([NoOfBills]) [NoOfBills], SUM([ExchBills]) [ExchBills], SUM([CancelBills]) [CancelBills], SUM([ExchAmt]) [ExchAmt], SUM([CancelAmt]) [CancelAmt] FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @From AND @To) f
 ORDER BY a.Dim;

PRINT '=== 3. Dates converted (no NULL Dt, all inside the period) ===';
SELECT CASE WHEN SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) = 0 THEN 'PASS' ELSE 'CHECK' END AS result, SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) AS null_dates, MIN(Dt) AS first_day, MAX(Dt) AS last_day
  FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @From AND @To OR Dt IS NULL;

PRINT '=== 4. Speed: last refreshes and the instant query ===';
SELECT TOP 5 FromDate, ToDate, FactRows, AggRows, Ms, Status, Message, At FROM rcq.RefreshLog WHERE Report = N'DashBoard' ORDER BY LogId DESC;
DECLARE @q0 DATETIME; SET @q0 = GETDATE();
SELECT * INTO #probe FROM rcq.fn_DashBoard_By(N'SiteName', @From, @To);
SELECT DATEDIFF(MILLISECOND, @q0, GETDATE()) AS instant_query_ms, (SELECT COUNT(*) FROM #probe) AS members;

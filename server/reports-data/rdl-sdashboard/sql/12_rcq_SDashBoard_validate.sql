/* CLIQinteliQ — validation for SDashBoard. RUN ON: the ERP database after the first refresh. Read-only (temp tables). Set a CLOSED period. */
SET NOCOUNT ON;
DECLARE @From DATE, @To DATE, @f DATETIME, @t DATETIME;
SET @From = '2026-11-01'; SET @To = '2026-11-30'; SET @f = @From; SET @t = @To;

PRINT '=== 1. Fact = report procedure (row count and every measure) ===';
CREATE TABLE #rpt([All_Sites] NVARCHAR(400) NULL, [Date] NVARCHAR(40) NULL, [SiteCode] NVARCHAR(400) NULL, [SiteName] NVARCHAR(400) NULL, [Division] NVARCHAR(400) NULL, [Department] NVARCHAR(400) NULL, [CategoryName] NVARCHAR(400) NULL, [SubCatMaster] NVARCHAR(400) NULL, [BrandName] NVARCHAR(400) NULL, [Size] NVARCHAR(400) NULL, [StyleName] NVARCHAR(400) NULL, [Design] NVARCHAR(400) NULL, [Colour] NVARCHAR(400) NULL, [Supplier] NVARCHAR(400) NULL, [Ginvno] NVARCHAR(400) NULL, [ReceivedCash] NVARCHAR(400) NULL, [SMId] NVARCHAR(400) NULL, [SmName] NVARCHAR(400) NULL, [InvTotal] DECIMAL(19,4) NULL, [PurRate] DECIMAL(19,4) NULL, [GrossProfit] DECIMAL(19,4) NULL, [SalesQty] DECIMAL(19,4) NULL, [GstAmt] DECIMAL(19,4) NULL, [SchemeName] NVARCHAR(400) NULL, [SalesTime] NVARCHAR(400) NULL, [LDiscAmt] NVARCHAR(400) NULL, [LDiscType] NVARCHAR(400) NULL);
INSERT INTO #rpt EXEC rcq.usp_SDashBoard_DataSet1 @FromDate = @f, @ToDate = @t;
SELECT CASE WHEN r.n = f.n AND ABS(ISNULL(r.[InvTotal],0) - ISNULL(f.[InvTotal],0)) < 1 AND ABS(ISNULL(r.[SalesQty],0) - ISNULL(f.[SalesQty],0)) < 1 AND ABS(ISNULL(r.[PurRate],0) - ISNULL(f.[PurRate],0)) < 1 AND ABS(ISNULL(r.[GrossProfit],0) - ISNULL(f.[GrossProfit],0)) < 1 AND ABS(ISNULL(r.[GstAmt],0) - ISNULL(f.[GstAmt],0)) < 1 THEN 'PASS' ELSE 'CHECK' END AS result,
       r.n AS report_rows, f.n AS fact_rows, r.[InvTotal] AS report_InvTotal, f.[InvTotal] AS fact_InvTotal, r.[SalesQty] AS report_SalesQty, f.[SalesQty] AS fact_SalesQty, r.[PurRate] AS report_PurRate, f.[PurRate] AS fact_PurRate, r.[GrossProfit] AS report_GrossProfit, f.[GrossProfit] AS fact_GrossProfit, r.[GstAmt] AS report_GstAmt, f.[GstAmt] AS fact_GstAmt
  FROM (SELECT COUNT(*) n, SUM([InvTotal]) [InvTotal], SUM([SalesQty]) [SalesQty], SUM([PurRate]) [PurRate], SUM([GrossProfit]) [GrossProfit], SUM([GstAmt]) [GstAmt] FROM #rpt) r
 CROSS JOIN (SELECT COUNT(*) n, SUM([InvTotal]) [InvTotal], SUM([SalesQty]) [SalesQty], SUM([PurRate]) [PurRate], SUM([GrossProfit]) [GrossProfit], SUM([GstAmt]) [GstAmt] FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @From AND @To) f;

PRINT '=== 2. Every dimension in Agg adds up to the fact ===';
SELECT a.Dim, CASE WHEN ABS(ISNULL(a.[InvTotal],0) - ISNULL(f.[InvTotal],0)) < 1 AND ABS(ISNULL(a.[SalesQty],0) - ISNULL(f.[SalesQty],0)) < 1 AND ABS(ISNULL(a.[PurRate],0) - ISNULL(f.[PurRate],0)) < 1 AND ABS(ISNULL(a.[GrossProfit],0) - ISNULL(f.[GrossProfit],0)) < 1 AND ABS(ISNULL(a.[GstAmt],0) - ISNULL(f.[GstAmt],0)) < 1 AND a.Lines = f.n THEN 'PASS' ELSE 'CHECK' END AS result, a.Lines AS agg_lines, f.n AS fact_lines
  FROM (SELECT Dim, SUM(Lines) Lines, SUM([InvTotal]) [InvTotal], SUM([SalesQty]) [SalesQty], SUM([PurRate]) [PurRate], SUM([GrossProfit]) [GrossProfit], SUM([GstAmt]) [GstAmt] FROM rcq.SDashBoard_Agg WHERE Dt BETWEEN @From AND @To GROUP BY Dim) a
 CROSS JOIN (SELECT COUNT(*) n, SUM([InvTotal]) [InvTotal], SUM([SalesQty]) [SalesQty], SUM([PurRate]) [PurRate], SUM([GrossProfit]) [GrossProfit], SUM([GstAmt]) [GstAmt] FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @From AND @To) f
 ORDER BY a.Dim;

PRINT '=== 3. Dates converted (no NULL Dt, all inside the period) ===';
SELECT CASE WHEN SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) = 0 THEN 'PASS' ELSE 'CHECK' END AS result, SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) AS null_dates, MIN(Dt) AS first_day, MAX(Dt) AS last_day
  FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @From AND @To OR Dt IS NULL;

PRINT '=== 4. Speed: last refreshes and the instant query ===';
SELECT TOP 5 FromDate, ToDate, FactRows, AggRows, Ms, Status, Message, At FROM rcq.RefreshLog WHERE Report = N'SDashBoard' ORDER BY LogId DESC;
DECLARE @q0 DATETIME; SET @q0 = GETDATE();
SELECT * INTO #probe FROM rcq.fn_SDashBoard_By(N'SiteName', @From, @To);
SELECT DATEDIFF(MILLISECOND, @q0, GETDATE()) AS instant_query_ms, (SELECT COUNT(*) FROM #probe) AS members;

PRINT '=== 5. Value the report drops (items missing in ItemProperties) — compare with your sales register ===';
SELECT SUM(fact.v) AS report_value FROM (SELECT SUM([InvTotal]) v FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @From AND @To) fact;

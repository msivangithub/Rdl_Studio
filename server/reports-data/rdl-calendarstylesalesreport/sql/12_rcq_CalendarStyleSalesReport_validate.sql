/* CLIQinteliQ — validation for CalendarStyleSalesReport. RUN ON: the ERP database after the first refresh. Read-only (temp tables). Set a CLOSED period. */
SET NOCOUNT ON;
DECLARE @From DATE, @To DATE, @f DATETIME, @t DATETIME;
SET @From = '2026-11-30'; SET @To = '2026-11-30'; SET @f = @From; SET @t = @To;   -- the report takes one date: validate one closed day

PRINT '=== 1. Fact = report procedure (row count and every measure) ===';
CREATE TABLE #rpt([invdate] NVARCHAR(40) NULL, [RecDate] NVARCHAR(400) NULL, [Year] NVARCHAR(400) NULL, [Month] NVARCHAR(400) NULL, [MonthName] NVARCHAR(400) NULL, [MonthYear] NVARCHAR(400) NULL, [Day] NVARCHAR(400) NULL, [Week] NVARCHAR(400) NULL, [Quarter] NVARCHAR(400) NULL, [Weekday] NVARCHAR(400) NULL, [WeekdayName] NVARCHAR(400) NULL, [Branchid] NVARCHAR(400) NULL, [NoOfBills] NVARCHAR(400) NULL, [NetSales] DECIMAL(19,4) NULL);
INSERT INTO #rpt EXEC rcq.usp_CalendarStyleSalesReport_DataSet1 ;
SELECT CASE WHEN r.n = f.n AND ABS(ISNULL(r.[NetSales],0) - ISNULL(f.[NetSales],0)) < 1 THEN 'PASS' ELSE 'CHECK' END AS result,
       r.n AS report_rows, f.n AS fact_rows, r.[NetSales] AS report_NetSales, f.[NetSales] AS fact_NetSales
  FROM (SELECT COUNT(*) n, SUM([NetSales]) [NetSales] FROM #rpt) r
 CROSS JOIN (SELECT COUNT(*) n, SUM([NetSales]) [NetSales] FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @From AND @To) f;

PRINT '=== 2. Every dimension in Agg adds up to the fact ===';
SELECT a.Dim, CASE WHEN ABS(ISNULL(a.[NetSales],0) - ISNULL(f.[NetSales],0)) < 1 AND a.Lines = f.n THEN 'PASS' ELSE 'CHECK' END AS result, a.Lines AS agg_lines, f.n AS fact_lines
  FROM (SELECT Dim, SUM(Lines) Lines, SUM([NetSales]) [NetSales] FROM rcq.CalendarStyleSalesReport_Agg WHERE Dt BETWEEN @From AND @To GROUP BY Dim) a
 CROSS JOIN (SELECT COUNT(*) n, SUM([NetSales]) [NetSales] FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @From AND @To) f
 ORDER BY a.Dim;

PRINT '=== 3. Dates converted (no NULL Dt, all inside the period) ===';
SELECT CASE WHEN SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) = 0 THEN 'PASS' ELSE 'CHECK' END AS result, SUM(CASE WHEN Dt IS NULL THEN 1 ELSE 0 END) AS null_dates, MIN(Dt) AS first_day, MAX(Dt) AS last_day
  FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @From AND @To OR Dt IS NULL;

PRINT '=== 4. Speed: last refreshes and the instant query ===';
SELECT TOP 5 FromDate, ToDate, FactRows, AggRows, Ms, Status, Message, At FROM rcq.RefreshLog WHERE Report = N'CalendarStyleSalesReport' ORDER BY LogId DESC;
DECLARE @q0 DATETIME; SET @q0 = GETDATE();
SELECT * INTO #probe FROM rcq.fn_CalendarStyleSalesReport_By(N'Branchid', @From, @To);
SELECT DATEDIFF(MILLISECOND, @q0, GETDATE()) AS instant_query_ms, (SELECT COUNT(*) FROM #probe) AS members;

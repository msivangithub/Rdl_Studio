/* =====================================================================
   CLIQinteliQ RDL Studio — CalendarStyleSalesReport.rdl   (generated 2026-12-16)
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     rcq.CalendarStyleSalesReport_Fact   every row of DataSet1, with a real date column Dt         (refreshed by date range)
     rcq.CalendarStyleSalesReport_Agg    day × dimension × member × Week with all measures      (what screens read)
     rcq.fn_CalendarStyleSalesReport_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_CalendarStyleSalesReport_BySub(@Dim, @From, @To)   the same split by Week
     rcq.usp_CalendarStyleSalesReport_DataSet1   the report query unchanged (baseline for validation)
     rcq.usp_CalendarStyleSalesReport_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_CalendarStyleSalesReport_Refresh @Days = 3
   Dimensions: Branchid, Week · measures: NetSales · date: invdate (DATE)
   ===================================================================== */
SET NOCOUNT ON;
GO
IF SCHEMA_ID('rcq') IS NULL EXEC('CREATE SCHEMA rcq');
GO
IF OBJECT_ID('rcq.RefreshLog', 'U') IS NULL
CREATE TABLE rcq.RefreshLog(LogId INT IDENTITY(1,1) PRIMARY KEY, Report NVARCHAR(100) NOT NULL, FromDate DATE NULL, ToDate DATE NULL,
  FactRows INT NULL, AggRows INT NULL, Ms INT NULL, Status NVARCHAR(10) NOT NULL, Message NVARCHAR(400) NULL, At DATETIME NOT NULL DEFAULT(GETDATE()));
GO

/* ---------- report queries as procedures ---------- */
/* ---------- DataSet1: the report query unchanged (fields: invdate, RecDate, Year, Month, MonthName, MonthYear, Day, Week, Quarter, Weekday, WeekdayName, Branchid, NoOfBills, NetSales) ---------- */
IF OBJECT_ID('rcq.usp_CalendarStyleSalesReport_DataSet1', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_CalendarStyleSalesReport_DataSet1;
GO
CREATE PROCEDURE rcq.usp_CalendarStyleSalesReport_DataSet1
    @Month NVARCHAR(MAX) = N'All',
    @Branch NVARCHAR(MAX) = N'All'
AS
BEGIN
SET NOCOUNT ON;
--declare @intFromDate int, @intToDate int
--select @intFromDate = dbo.englishHBS(convert(varchar, @FromDate,105)), @intToDate = dbo.englishHBS(convert(varchar, @ToDate,105))

select m.invdate,Dbo.ConvertHBSDate(m.Invdate) [RecDate],
DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)) [Year],
DATEPART(MONTH, Dbo.ConvertHBSDate(m.Invdate)) [Month],
DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) [MonthName],
(DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate))+' - '+ Convert(varchar,DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) [MonthYear],
DATEPART(DAY, Dbo.ConvertHBSDate(m.Invdate)) [Day],
DATEPART(WK, Dbo.ConvertHBSDate(m.Invdate)) [Week],
DATEPART(QQ, Dbo.ConvertHBSDate(m.Invdate)) [Quarter],
DATEPART(DW, Dbo.ConvertHBSDate(m.Invdate)) [Weekday],
DATENAME(WEEKDAY, Dbo.ConvertHBSDate(m.Invdate)) [WeekdayName],b.Branchid,count(m.ginvno) [NoOfBills],SUM(m.ReceivedCash) [NetSales]
from M_SalesInvoice m with(nolock) inner join Branchmaster b with(nolock) on b.id = m.Branchid where m.invstatus='S' and m.ginvno not like '%H%' and m.ginvno not like '%A%'
and DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) = @Month and (@Branch = N'All' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, ',')))
Group by m.invdate,b.branchid
order by M.InvDate
END
GO

/* ---------- DataSet2: the report query unchanged (fields: SiteCode, SiteName) ---------- */
IF OBJECT_ID('rcq.usp_CalendarStyleSalesReport_DataSet2', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_CalendarStyleSalesReport_DataSet2;
GO
CREATE PROCEDURE rcq.usp_CalendarStyleSalesReport_DataSet2
    
AS
BEGIN
SET NOCOUNT ON;
Select Id [SiteCode],Branchid [SiteName] from Branchmaster where status='S'
order by Id
END
GO

/* ---------- micro fact: every row of DataSet1 ---------- */
IF OBJECT_ID('rcq.CalendarStyleSalesReport_Fact', 'U') IS NULL
CREATE TABLE rcq.CalendarStyleSalesReport_Fact(
  [invdate] NVARCHAR(40) NULL,
  [RecDate] NVARCHAR(400) NULL,
  [Year] NVARCHAR(400) NULL,
  [Month] NVARCHAR(400) NULL,
  [MonthName] NVARCHAR(400) NULL,
  [MonthYear] NVARCHAR(400) NULL,
  [Day] NVARCHAR(400) NULL,
  [Week] NVARCHAR(400) NULL,
  [Quarter] NVARCHAR(400) NULL,
  [Weekday] NVARCHAR(400) NULL,
  [WeekdayName] NVARCHAR(400) NULL,
  [Branchid] NVARCHAR(400) NULL,
  [NoOfBills] NVARCHAR(400) NULL,
  [NetSales] DECIMAL(19,4) NULL,
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_CalendarStyleSalesReport_Fact_Dt' AND object_id = OBJECT_ID('rcq.CalendarStyleSalesReport_Fact'))
  CREATE CLUSTERED INDEX IX_CalendarStyleSalesReport_Fact_Dt ON rcq.CalendarStyleSalesReport_Fact(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('rcq.CalendarStyleSalesReport_Agg', 'U') IS NULL
CREATE TABLE rcq.CalendarStyleSalesReport_Agg(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  [NetSales] DECIMAL(19,4) NULL,
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_CalendarStyleSalesReport_Agg' AND object_id = OBJECT_ID('rcq.CalendarStyleSalesReport_Agg'))
  CREATE CLUSTERED INDEX IX_CalendarStyleSalesReport_Agg ON rcq.CalendarStyleSalesReport_Agg(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_CalendarStyleSalesReport_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_CalendarStyleSalesReport_Refresh;
GO
CREATE PROCEDURE rcq.usp_CalendarStyleSalesReport_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @t0 DATETIME, @d1 DATE, @d2 DATE, @f DATETIME, @t DATETIME, @rows INT, @agg INT, @hbsBase INT;
SET @t0 = GETDATE(); SET @rows = 0; SET @agg = 0;
IF @To IS NULL SET @To = CONVERT(DATE, GETDATE());
IF @From IS NULL SET @From = DATEADD(DAY, -@Days, @To);
SET @hbsBase = 0; -- ERP dates (englishHBS): (year - 1950) * 416 + month * 32 + day, decoded inline above
CREATE TABLE #raw(
  [invdate] NVARCHAR(40) NULL,
  [RecDate] NVARCHAR(400) NULL,
  [Year] NVARCHAR(400) NULL,
  [Month] NVARCHAR(400) NULL,
  [MonthName] NVARCHAR(400) NULL,
  [MonthYear] NVARCHAR(400) NULL,
  [Day] NVARCHAR(400) NULL,
  [Week] NVARCHAR(400) NULL,
  [Quarter] NVARCHAR(400) NULL,
  [Weekday] NVARCHAR(400) NULL,
  [WeekdayName] NVARCHAR(400) NULL,
  [Branchid] NVARCHAR(400) NULL,
  [NoOfBills] NVARCHAR(400) NULL,
  [NetSales] DECIMAL(19,4) NULL);
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = @d1;   -- the report takes one date: one day at a time;
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC rcq.usp_CalendarStyleSalesReport_DataSet1 ;
  BEGIN TRAN;
    DELETE FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.CalendarStyleSalesReport_Fact([invdate], [RecDate], [Year], [Month], [MonthName], [MonthYear], [Day], [Week], [Quarter], [Weekday], [WeekdayName], [Branchid], [NoOfBills], [NetSales], Dt)
    SELECT [invdate], [RecDate], [Year], [Month], [MonthName], [MonthYear], [Day], [Week], [Quarter], [Weekday], [WeekdayName], [Branchid], [NoOfBills], [NetSales], CONVERT(DATE, [invdate]) FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM rcq.CalendarStyleSalesReport_Agg WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.CalendarStyleSalesReport_Agg(Dt, Dim, Member, Sub, [NetSales], Lines)
    SELECT Dt, N'_ALL', ISNULL(CAST(N'All' AS NVARCHAR(400)), N'NA'), N'', SUM([NetSales]), COUNT(*)
      FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt
    UNION ALL
    SELECT Dt, N'Branchid', ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([Week] AS NVARCHAR(400)), N''), SUM([NetSales]), COUNT(*)
      FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Branchid], ISNULL(CAST([Week] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Week', ISNULL(CAST([Week] AS NVARCHAR(400)), N'NA'), N'', SUM([NetSales]), COUNT(*)
      FROM rcq.CalendarStyleSalesReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Week];
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'CalendarStyleSalesReport', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'CalendarStyleSalesReport', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_CalendarStyleSalesReport_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_CalendarStyleSalesReport_By;
GO
CREATE FUNCTION rcq.fn_CalendarStyleSalesReport_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, CAST(SUM([NetSales]) AS DECIMAL(19,4)) AS [NetSales], SUM(Lines) AS Lines
  FROM rcq.CalendarStyleSalesReport_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_CalendarStyleSalesReport_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_CalendarStyleSalesReport_BySub;
GO
CREATE FUNCTION rcq.fn_CalendarStyleSalesReport_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub, CAST(SUM([NetSales]) AS DECIMAL(19,4)) AS [NetSales], SUM(Lines) AS Lines
  FROM rcq.CalendarStyleSalesReport_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO

/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_CalendarStyleSalesReport_Refresh @From = '2026-04-01';
   Examples:  SELECT * FROM rcq.fn_CalendarStyleSalesReport_By(N'Branchid', '2026-10-01', '2026-10-31') ORDER BY [NetSales] DESC;
              SELECT * FROM rcq.fn_CalendarStyleSalesReport_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */

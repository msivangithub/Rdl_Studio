/* PRERUN_ALL.sql — installs the SQL of every converted report on ONE tenant ERP database, so reports open
   instantly. The app does the same automatically when a tenant first logs in (and after a report changes).
   RUN ON: the tenant's ERP database, as a login that may create schema / tables / procedures (db_owner).
   Safe to run again: each report is skipped when rcq.AppSetup shows the same pack already installed.
   Reports: 4 · initial refresh: last 35 days.  Generated 2026-12-26. */
SET NOCOUNT ON;
GO
IF SCHEMA_ID('rcq') IS NULL EXEC('CREATE SCHEMA rcq');
IF OBJECT_ID('rcq.AppSetup', 'U') IS NULL
CREATE TABLE rcq.AppSetup(Report NVARCHAR(100) NOT NULL PRIMARY KEY, PackHash CHAR(40) NOT NULL, Status NVARCHAR(10) NOT NULL,
  Message NVARCHAR(1000) NULL, Ms INT NULL, At DATETIME NOT NULL DEFAULT(GETDATE()));
GO
/* ===================== CalendarStyleSalesReport (rdl-calendarstylesalesreport) ===================== */
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'CalendarStyleSalesReport' AND PackHash = '3751f147d41c054f7f7e74769e58d1802e52dfaf' AND Status = N'OK')
  BEGIN PRINT 'skip CalendarStyleSalesReport: already installed'; SET NOEXEC ON; END
GO
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'CalendarStyleSalesReport' AND PackHash <> '3751f147d41c054f7f7e74769e58d1802e52dfaf')
BEGIN
IF OBJECT_ID('rcq.CalendarStyleSalesReport_Agg', 'U') IS NOT NULL DROP TABLE rcq.CalendarStyleSalesReport_Agg;
IF OBJECT_ID('rcq.CalendarStyleSalesReport_Fact', 'U') IS NOT NULL DROP TABLE rcq.CalendarStyleSalesReport_Fact;
END
GO
MERGE rcq.AppSetup AS t USING (SELECT N'CalendarStyleSalesReport' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '3751f147d41c054f7f7e74769e58d1802e52dfaf', Status = N'RUNNING', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'CalendarStyleSalesReport', '3751f147d41c054f7f7e74769e58d1802e52dfaf', N'RUNNING', NULL);
GO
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
GO
EXEC rcq.usp_CalendarStyleSalesReport_Refresh @Days = 35;
GO
MERGE rcq.AppSetup AS t USING (SELECT N'CalendarStyleSalesReport' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '3751f147d41c054f7f7e74769e58d1802e52dfaf', Status = N'OK', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'CalendarStyleSalesReport', '3751f147d41c054f7f7e74769e58d1802e52dfaf', N'OK', NULL);
GO
SET NOEXEC OFF;
GO
/* ===================== DashBoard (rdl-dashboard) ===================== */
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'DashBoard' AND PackHash = '7364a44580a03444b3294b537b1dee6254e4a605' AND Status = N'OK')
  BEGIN PRINT 'skip DashBoard: already installed'; SET NOEXEC ON; END
GO
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'DashBoard' AND PackHash <> '7364a44580a03444b3294b537b1dee6254e4a605')
BEGIN
IF OBJECT_ID('rcq.DashBoard_Agg', 'U') IS NOT NULL DROP TABLE rcq.DashBoard_Agg;
IF OBJECT_ID('rcq.DashBoard_Fact', 'U') IS NOT NULL DROP TABLE rcq.DashBoard_Fact;
END
GO
MERGE rcq.AppSetup AS t USING (SELECT N'DashBoard' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '7364a44580a03444b3294b537b1dee6254e4a605', Status = N'RUNNING', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'DashBoard', '7364a44580a03444b3294b537b1dee6254e4a605', N'RUNNING', NULL);
GO
/* =====================================================================
   CLIQinteliQ RDL Studio — DashBoard.rdl   (generated 2026-12-16)
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     rcq.DashBoard_Fact   every row of DataSet1, with a real date column Dt         (refreshed by date range)
     rcq.DashBoard_Agg    day × dimension × member with all measures      (what screens read)
     rcq.fn_DashBoard_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_DashBoard_BySub(@Dim, @From, @To)   the same split by (none)
     rcq.usp_DashBoard_DataSet1   the report query unchanged (baseline for validation)
     rcq.usp_DashBoard_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_DashBoard_Refresh @Days = 3
   Dimensions: SiteName · measures: SumNet, NoOfBills, ExchBills, CancelBills, ExchAmt, CancelAmt · date:  (HBS)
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
/* ---------- DataSet1: the report query unchanged (fields: SlNo, SiteCode, SiteNumber, SiteName, Rownumber, NoOfBills, ExchBills, CancelBills, LastBillTime, ExchAmt, CancelAmt, NetSales, SumNet) ---------- */
IF OBJECT_ID('rcq.usp_DashBoard_DataSet1', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_DashBoard_DataSet1;
GO
CREATE PROCEDURE rcq.usp_DashBoard_DataSet1
    @FromDate DATETIME = NULL,
    @Branch NVARCHAR(MAX) = N'All'
AS
BEGIN
SET NOCOUNT ON;
DECLARE @intFromDate int, @intToDate int;

SELECT @intFromDate = dbo.englishHBS(CONVERT(varchar, @FromDate, 105));

SELECT 
    T.SiteCode,
    REPLACE(T.SiteCode, 'BMS', '') AS SiteNumber,
    T.Branchid AS [SiteName],
    (ROW_NUMBER() OVER (ORDER BY T.SiteCode) - 1) / 4 + 1 AS Rownumber,
    SUM(T.NoOfBills) AS NoOfBills,
    SUM(T.ExchBills) AS [ExchBills],
    SUM(T.CanCelBills) AS [CancelBills],
    SUM(ExchAmt) AS ExchAmt,
    SUM(CancelAmt) AS [CancelAmt],
    MAX(T.LastBillTime) AS [LastBillTime],
    dbo.[udf_NumberToCurrency](SUM(T.NetSales), 'IND') AS [NetSales],
    SUM(T.NetSales) AS [SumNet] 
INTO #TempSales
FROM 
(
    -- First query for successful invoices
    SELECT 
        M.GInvNo,
        m.invdate,
        Dbo.ConvertHBSDate(m.Invdate) AS [RecDate],
        DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)) AS [Year],
        DATEPART(MONTH, Dbo.ConvertHBSDate(m.Invdate)) AS [Month],
        DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) AS [MonthName],
        (DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) + ' - ' + CONVERT(varchar, DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) AS [MonthYear],
        DATEPART(DAY, Dbo.ConvertHBSDate(m.Invdate)) AS [Day],
        DATEPART(WK, Dbo.ConvertHBSDate(m.Invdate)) AS [Week],
        DATEPART(QQ, Dbo.ConvertHBSDate(m.Invdate)) AS [Quarter],
        DATEPART(DW, Dbo.ConvertHBSDate(m.Invdate)) AS [Weekday],
        DATENAME(WEEKDAY, Dbo.ConvertHBSDate(m.Invdate)) AS [WeekdayName],
        B.ID AS [SiteCode],
        b.Branchid,
        COUNT(m.ginvno) AS [NoOfBills],
        ISNULL(COUNT(EX.SRId), 0) AS [ExchBills],
        0 AS [CanCelBills],
        SUM(DISTINCT m.ReceivedCash) AS [NetSales],
        ISNULL(SUM(EX.SRTOTAL), 0) AS [ExchAmt],
        0 AS CancelAmt,
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(MAX(CASE WHEN ISDATE(M.invtime) = 1 THEN CAST(M.invtime AS TIME) ELSE NULL END), '00:00:00') AS [LastBillTime]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN Branchmaster B WITH (NOLOCK) ON b.id = m.Branchid 
    LEFT OUTER JOIN M_SalesReturns EX WITH (NOLOCK) ON Ex.Refno = M.Ginvno
    WHERE m.invstatus = 'S' 
        AND m.ginvno NOT LIKE '%H%' 
        AND M.Ginvno NOT LIKE '%A%'
        AND (@Branch = N'All' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, ',')))
        AND M.Invdate = @intFromDate 
    GROUP BY m.invdate, b.branchid, B.ID, M.GInvNo

    UNION ALL

    -- Second query for cancelled invoices
    SELECT 
        M.GInvNo,
        m.invdate,
        Dbo.ConvertHBSDate(m.Invdate) AS [RecDate],
        DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)) AS [Year],
        DATEPART(MONTH, Dbo.ConvertHBSDate(m.Invdate)) AS [Month],
        DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) AS [MonthName],
        (DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) + ' - ' + CONVERT(varchar, DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) AS [MonthYear],
        DATEPART(DAY, Dbo.ConvertHBSDate(m.Invdate)) AS [Day],
        DATEPART(WK, Dbo.ConvertHBSDate(m.Invdate)) AS [Week],
        DATEPART(QQ, Dbo.ConvertHBSDate(m.Invdate)) AS [Quarter],
        DATEPART(DW, Dbo.ConvertHBSDate(m.Invdate)) AS [Weekday],
        DATENAME(WEEKDAY, Dbo.ConvertHBSDate(m.Invdate)) AS [WeekdayName],
        B.ID AS [SiteCode],
        b.Branchid,
        0 AS [NoOfBills],
        0 AS [ExchBills],
        COUNT(M.GInvNo) AS [CancelBills],
        0 AS [NetSales],
        0 AS [ExchAmt],
        SUM(DISTINCT m.receivedcash) AS [CancelAmt],
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(MAX(CASE WHEN ISDATE(M.invtime) = 1 THEN CAST(M.invtime AS TIME) ELSE NULL END), '00:00:00') AS [LastBillTime]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN Branchmaster B WITH (NOLOCK) ON b.id = m.Branchid 
    WHERE m.invstatus = 'D' 
        AND m.ginvno NOT LIKE '%H%' 
        AND M.Ginvno NOT LIKE '%A%'
        AND (@Branch = N'All' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, ',')))
        AND M.Invdate = @intFromDate 
    GROUP BY m.invdate, b.branchid, B.ID, M.GInvNo
) AS T 
INNER JOIN BranchMaster B ON B.ID = T.SiteCode
GROUP BY T.SiteCode, T.Branchid
ORDER BY T.SiteCode;

SELECT 
    ROW_NUMBER() OVER (PARTITION BY Rownumber ORDER BY SiteCode) AS SlNo,
    SiteCode,
    SiteNumber,
    SiteName,
    Rownumber,
    NoOfBills,
    ExchBills,
    CancelBills,
    ExchAmt,
    CancelAmt,
    LastBillTime,
    NetSales + '.00' AS [NetSales],
    SumNet 
FROM #TempSales;

DROP TABLE #TempSales;
END
GO

/* ---------- DataSet2: the report query unchanged (fields: SiteCode, SiteName) ---------- */
IF OBJECT_ID('rcq.usp_DashBoard_DataSet2', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_DashBoard_DataSet2;
GO
CREATE PROCEDURE rcq.usp_DashBoard_DataSet2
    
AS
BEGIN
SET NOCOUNT ON;
Select Id [SiteCode],Branchid [SiteName] from BranchMaster where Status='S'
Order by Id
END
GO

/* ---------- micro fact: every row of DataSet1 ---------- */
IF OBJECT_ID('rcq.DashBoard_Fact', 'U') IS NULL
CREATE TABLE rcq.DashBoard_Fact(
  [SlNo] NVARCHAR(400) NULL,
  [SiteCode] NVARCHAR(400) NULL,
  [SiteNumber] NVARCHAR(400) NULL,
  [SiteName] NVARCHAR(400) NULL,
  [Rownumber] NVARCHAR(400) NULL,
  [NoOfBills] DECIMAL(19,4) NULL,
  [ExchBills] DECIMAL(19,4) NULL,
  [CancelBills] DECIMAL(19,4) NULL,
  [ExchAmt] DECIMAL(19,4) NULL,
  [CancelAmt] DECIMAL(19,4) NULL,
  [LastBillTime] NVARCHAR(400) NULL,
  [NetSales] NVARCHAR(400) NULL,
  [SumNet] DECIMAL(19,4) NULL,
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_DashBoard_Fact_Dt' AND object_id = OBJECT_ID('rcq.DashBoard_Fact'))
  CREATE CLUSTERED INDEX IX_DashBoard_Fact_Dt ON rcq.DashBoard_Fact(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('rcq.DashBoard_Agg', 'U') IS NULL
CREATE TABLE rcq.DashBoard_Agg(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  [SumNet] DECIMAL(19,4) NULL,
  [NoOfBills] DECIMAL(19,4) NULL,
  [ExchBills] DECIMAL(19,4) NULL,
  [CancelBills] DECIMAL(19,4) NULL,
  [ExchAmt] DECIMAL(19,4) NULL,
  [CancelAmt] DECIMAL(19,4) NULL,
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_DashBoard_Agg' AND object_id = OBJECT_ID('rcq.DashBoard_Agg'))
  CREATE CLUSTERED INDEX IX_DashBoard_Agg ON rcq.DashBoard_Agg(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_DashBoard_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_DashBoard_Refresh;
GO
CREATE PROCEDURE rcq.usp_DashBoard_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @t0 DATETIME, @d1 DATE, @d2 DATE, @f DATETIME, @t DATETIME, @rows INT, @agg INT, @hbsBase INT;
SET @t0 = GETDATE(); SET @rows = 0; SET @agg = 0;
IF @To IS NULL SET @To = CONVERT(DATE, GETDATE());
IF @From IS NULL SET @From = DATEADD(DAY, -@Days, @To);
SET @hbsBase = 0; -- ERP dates (englishHBS): (year - 1950) * 416 + month * 32 + day, decoded inline above
CREATE TABLE #raw(
  [SlNo] NVARCHAR(400) NULL,
  [SiteCode] NVARCHAR(400) NULL,
  [SiteNumber] NVARCHAR(400) NULL,
  [SiteName] NVARCHAR(400) NULL,
  [Rownumber] NVARCHAR(400) NULL,
  [NoOfBills] DECIMAL(19,4) NULL,
  [ExchBills] DECIMAL(19,4) NULL,
  [CancelBills] DECIMAL(19,4) NULL,
  [ExchAmt] DECIMAL(19,4) NULL,
  [CancelAmt] DECIMAL(19,4) NULL,
  [LastBillTime] NVARCHAR(400) NULL,
  [NetSales] NVARCHAR(400) NULL,
  [SumNet] DECIMAL(19,4) NULL);
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = @d1;   -- the report takes one date: one day at a time;
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC rcq.usp_DashBoard_DataSet1 @FromDate = @f;
  BEGIN TRAN;
    DELETE FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.DashBoard_Fact([SlNo], [SiteCode], [SiteNumber], [SiteName], [Rownumber], [NoOfBills], [ExchBills], [CancelBills], [ExchAmt], [CancelAmt], [LastBillTime], [NetSales], [SumNet], Dt)
    SELECT [SlNo], [SiteCode], [SiteNumber], [SiteName], [Rownumber], [NoOfBills], [ExchBills], [CancelBills], [ExchAmt], [CancelAmt], [LastBillTime], [NetSales], [SumNet], @d1 FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM rcq.DashBoard_Agg WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.DashBoard_Agg(Dt, Dim, Member, Sub, [SumNet], [NoOfBills], [ExchBills], [CancelBills], [ExchAmt], [CancelAmt], Lines)
    SELECT Dt, N'_ALL', ISNULL(CAST(N'All' AS NVARCHAR(400)), N'NA'), N'', SUM([SumNet]), SUM([NoOfBills]), SUM([ExchBills]), SUM([CancelBills]), SUM([ExchAmt]), SUM([CancelAmt]), COUNT(*)
      FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt
    UNION ALL
    SELECT Dt, N'SiteName', ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'NA'), N'', SUM([SumNet]), SUM([NoOfBills]), SUM([ExchBills]), SUM([CancelBills]), SUM([ExchAmt]), SUM([CancelAmt]), COUNT(*)
      FROM rcq.DashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [SiteName];
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'DashBoard', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'DashBoard', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_DashBoard_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_DashBoard_By;
GO
CREATE FUNCTION rcq.fn_DashBoard_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, CAST(SUM([SumNet]) AS DECIMAL(19,4)) AS [SumNet], CAST(SUM([NoOfBills]) AS DECIMAL(19,4)) AS [NoOfBills], CAST(SUM([ExchBills]) AS DECIMAL(19,4)) AS [ExchBills], CAST(SUM([CancelBills]) AS DECIMAL(19,4)) AS [CancelBills], CAST(SUM([ExchAmt]) AS DECIMAL(19,4)) AS [ExchAmt], CAST(SUM([CancelAmt]) AS DECIMAL(19,4)) AS [CancelAmt], SUM(Lines) AS Lines
  FROM rcq.DashBoard_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_DashBoard_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_DashBoard_BySub;
GO
CREATE FUNCTION rcq.fn_DashBoard_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub, CAST(SUM([SumNet]) AS DECIMAL(19,4)) AS [SumNet], CAST(SUM([NoOfBills]) AS DECIMAL(19,4)) AS [NoOfBills], CAST(SUM([ExchBills]) AS DECIMAL(19,4)) AS [ExchBills], CAST(SUM([CancelBills]) AS DECIMAL(19,4)) AS [CancelBills], CAST(SUM([ExchAmt]) AS DECIMAL(19,4)) AS [ExchAmt], CAST(SUM([CancelAmt]) AS DECIMAL(19,4)) AS [CancelAmt], SUM(Lines) AS Lines
  FROM rcq.DashBoard_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO

/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_DashBoard_Refresh @From = '2026-04-01';
   Examples:  SELECT * FROM rcq.fn_DashBoard_By(N'SiteName', '2026-10-01', '2026-10-31') ORDER BY [SumNet] DESC;
              SELECT * FROM rcq.fn_DashBoard_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */
GO
EXEC rcq.usp_DashBoard_Refresh @Days = 35;
GO
MERGE rcq.AppSetup AS t USING (SELECT N'DashBoard' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '7364a44580a03444b3294b537b1dee6254e4a605', Status = N'OK', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'DashBoard', '7364a44580a03444b3294b537b1dee6254e4a605', N'OK', NULL);
GO
SET NOEXEC OFF;
GO
/* ===================== SDashBoard (rdl-sdashboard) ===================== */
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'SDashBoard' AND PackHash = 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae' AND Status = N'OK')
  BEGIN PRINT 'skip SDashBoard: already installed'; SET NOEXEC ON; END
GO
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'SDashBoard' AND PackHash <> 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae')
BEGIN
IF OBJECT_ID('rcq.SDashBoard_Agg', 'U') IS NOT NULL DROP TABLE rcq.SDashBoard_Agg;
IF OBJECT_ID('rcq.SDashBoard_Fact', 'U') IS NOT NULL DROP TABLE rcq.SDashBoard_Fact;
END
GO
MERGE rcq.AppSetup AS t USING (SELECT N'SDashBoard' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae', Status = N'RUNNING', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'SDashBoard', 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae', N'RUNNING', NULL);
GO
/* =====================================================================
   CLIQinteliQ RDL Studio — SDashBoard.rdl   (generated 2026-12-16)
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     rcq.SDashBoard_Fact   every row of DataSet1, with a real date column Dt         (refreshed by date range)
     rcq.SDashBoard_Agg    day × dimension × member × SiteName with all measures      (what screens read)
     rcq.fn_SDashBoard_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_SDashBoard_BySub(@Dim, @From, @To)   the same split by SiteName
     rcq.usp_SDashBoard_DataSet1   the report query unchanged (baseline for validation)
     rcq.usp_SDashBoard_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_SDashBoard_Refresh @Days = 3
   Dimensions: SiteName, Supplier, Division, Department, CategoryName, BrandName, SmName, SchemeName, SalesTime, LDiscAmt, Design · measures: InvTotal, SalesQty, PurRate, GrossProfit, GstAmt · date: Date (HBS)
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
/* ---------- DataSet1: the report query unchanged (fields: All_Sites, Date, SiteCode, SiteName, Division, Department, CategoryName, SubCatMaster, BrandName, Size, StyleName, Design, Colour, Supplier, Ginvno, ReceivedCash, SMId, InvTotal, SmName, PurRate, GrossProfit, SalesQty, GstAmt, SchemeName, SalesTime, LDiscAmt, LDiscType, ProfitPer) ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_DataSet1', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_DataSet1;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_DataSet1
    @FromDate DATETIME = NULL,
    @ToDate DATETIME = NULL,
    @DivName NVARCHAR(MAX) = N'All',
    @DepName NVARCHAR(MAX) = N'All',
    @Supplier NVARCHAR(MAX) = N'All',
    @Branch NVARCHAR(MAX) = N'All'
AS
BEGIN
SET NOCOUNT ON;
DECLARE @intFromDate int, @intToDate int, @StrDiv Nvarchar(max), @StrDep Nvarchar(max), @StrSup Nvarchar(max);

SELECT @intFromDate = dbo.englishHBS(CONVERT(varchar, @FromDate, 105)), 
       @intToDate = dbo.englishHBS(CONVERT(varchar, @ToDate, 105));

-- Initialize variables
SET @StrDiv = NULL;
SET @StrDep = NULL;
SET @StrSup = NULL;

-- Check for 'All' values
IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@DivName), ',') WHERE Item = 'All')) 
    BEGIN SET @StrDiv = NULL; END  
ELSE 
    BEGIN SET @StrDiv = @DivName; END

IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@DepName), ',') WHERE Item = 'All')) 
    BEGIN SET @StrDep = NULL; END  
ELSE 
    BEGIN SET @StrDep = @DepName; END

IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@Supplier), ',') WHERE Item = 'All')) 
    BEGIN SET @StrSup = NULL; END  
ELSE 
    BEGIN SET @StrSup = @Supplier; END

SELECT 
    'All Sites' AS [All Sites],
    A.Date AS [Date],
    A.Branchid AS [SiteCode],
    B.Branchid AS [SiteName],
    it.DivName AS [Division],
    it.SDMName AS [Department],
    it.CatName AS [CategoryName],
    it.SCMName AS [SubCatMaster],
    it.BrandName AS [BrandName],
    it.SizeOfDress AS [Size],
    it.StyleName AS [StyleName],
    it.DesName AS [Design],
    it.ColorName AS [Colour],
    it.PartyName AS [Supplier],
    Ginvno,
    ReceivedCash,
    ISNULL(S.SMId, '0') AS [SMID],
    ISNULL(S.SRepName, 'NA') AS [SmName],
    SUM(invTotal) AS InvTotal,
    SUM(A.SalesQty * it.drate) AS PurRate,
    (SUM(invTotal) - SUM(A.SalesQty * it.drate)) AS [GrossProfit],
    SUM(SalesQty) AS [SalesQty],
    SUM(GstAmt) AS [GstAmt],
    UPPER(ISNULL(Sch.SchemeName, 'Non Promo')) AS [SchemeName],
    A.SalesTime AS [SalesTime],
    LDiscAmt,
    LDiscType
FROM (
    -- First query for sales
    SELECT 
        M.Branchid,
        M.GInvno,
        M.Invdate AS [Date],
        i.itemcode,
        M.ReceivedCash,
        SUM(Line_Total) AS invtotal,
        SUM(i.qty) AS [SalesQty],
        SUM(Line_tax_Amt) AS [GstAmt],
        I.Refno AS [Sm],
        ISNULL(I.Profit_CostID, '') AS [Profit_CostId],
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(
            LEFT(
                CASE 
                    WHEN M.invtime LIKE '__:__:__' OR M.invtime LIKE '__:__' 
                    THEN CAST(M.invtime AS TIME) 
                    ELSE NULL 
                END, 
                2
            ), 
            '00'
        ) AS [SalesTime],
        I.Line_dis_type AS [LDiscType],
        I.Line_dis_amt AS [LDiscAmt]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON M.GInvno = I.Tranno
    WHERE Transtype IN ('POS', 'SI') 
        AND inv_status = 'S' 
        AND m.invdate BETWEEN @intFromDate AND @intToDate
    GROUP BY M.Ginvno, M.ReceivedCash, M.Branchid, i.itemcode, M.Invdate, 
             I.RefNo, ISNULL(I.Profit_CostID, ''), I.Line_dis_type, I.Line_dis_amt, M.invtime

    UNION ALL

    -- Second query for returns
    SELECT 
        M.Branchid,
        M.GInvno,
        M.Invdate AS [Date],
        i.itemcode,
        M.ReceivedCash,
        -SUM(Line_Total) AS invtotal,
        -SUM(i.qty) AS [SalesQty],
        -SUM(I.Line_tax_Amt) AS [GstAmt],
        I.Refno AS [Sm],
        ISNULL(I.Profit_CostID, '') AS [Profit_CostId],
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(
            LEFT(
                CASE 
                    WHEN M.invtime LIKE '__:__:__' OR M.invtime LIKE '__:__' 
                    THEN CAST(M.invtime AS TIME) 
                    ELSE NULL 
                END, 
                2
            ), 
            '00'
        ) AS [SalesTime],
        I.Line_dis_type AS [LDiscType],
        I.Line_dis_amt AS [LDiscAmt]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN M_SalesReturns R WITH (NOLOCK) ON M.Ginvno = R.RefNo 
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON R.SrId = I.Tranno
    WHERE Transtype = 'SRV' 
        AND R.RefNo <> ''  
        AND inv_status = 'S' 
        AND m.invdate BETWEEN @intFromDate AND @intToDate
    GROUP BY M.Ginvno, M.ReceivedCash, M.Branchid, i.itemcode, M.Invdate, 
             I.RefNo, ISNULL(I.Profit_CostID, ''), I.Line_dis_type, I.Line_dis_amt, M.invtime
) AS A 
INNER JOIN BranchMaster B WITH (NOLOCK) ON B.ID = A.Branchid
INNER JOIN ItemProperties it ON it.Itemcode = A.itemcode 
LEFT OUTER JOIN SalesRepMaster S ON S.srepid = A.Sm 
LEFT OUTER JOIN SchemeMaster Sch ON Sch.SchemId = A.Profit_CostId
WHERE (@Branch = N'All' OR CAST(B.Id AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, ','))) 
    AND (@StrDiv IS NULL OR it.Divuid IN (SELECT Item FROM Dbo.fnSplit((@DivName), ','))) 
    AND (@StrDep IS NULL OR It.SDMUid IN (SELECT Item FROM Dbo.fnSplit((@DepName), ','))) 
    AND (@StrSup IS NULL OR It.partycode IN (SELECT Item FROM Dbo.fnSplit((@Supplier), ',')))
GROUP BY Ginvno, ReceivedCash, A.Branchid, B.Branchid, it.SDMName, A.Date,
         it.DivName, it.CatName, it.SCMName, it.BrandName, it.SizeOfDress, 
         it.DesName, it.StyleName, it.ColorName, it.PartyName, S.SMId, 
         S.SRepName, sch.SchemeName, A.SalesTime, LDiscAmt, LDiscType
ORDER BY GInvNo;
END
GO

/* ---------- DataSet2: the report query unchanged (fields: SiteCode, SiteName) ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_DataSet2', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_DataSet2;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_DataSet2
    
AS
BEGIN
SET NOCOUNT ON;
Select Id [SiteCode],Branchid [SiteName] from Branchmaster where Status='S'
order by Id
END
GO

/* ---------- DataSet3: the report query unchanged (fields: sl, Divuid, Division) ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_DataSet3', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_DataSet3;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_DataSet3
    
AS
BEGIN
SET NOCOUNT ON;
Select '1' [sl],'All' Divuid,'1All' [Division]
union all
Select Row_number () over (order by Divuid) [Sl], Divuid,DivName [Division] from DivisionMaster where Status='S'
order by Division
END
GO

/* ---------- DataSet4: the report query unchanged (fields: sl, Sdmuid, Department) ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_DataSet4', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_DataSet4;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_DataSet4
    
AS
BEGIN
SET NOCOUNT ON;
Select '1' [sl],'All' Sdmuid,'1All' [Department]
union all
Select Row_number () over (order by Sdmuid) [Sl], Sdmuid,Sdmname [Department] From Sec_Depmaster where Status='S'
Order By Department
END
GO

/* ---------- DataSet5: the report query unchanged (fields: sl, Partycode, Supplier) ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_DataSet5', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_DataSet5;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_DataSet5
    
AS
BEGIN
SET NOCOUNT ON;
Select '1' [sl],'All' Partycode,'All' [Supplier]
union all
Select '2' [Sl], Vend_uid [Partycode],Vend_Name [Supplier] 
from vendormaster where Status_id='S'
Order By sl,supplier
END
GO

/* ---------- micro fact: every row of DataSet1 ---------- */
IF OBJECT_ID('rcq.SDashBoard_Fact', 'U') IS NULL
CREATE TABLE rcq.SDashBoard_Fact(
  [All_Sites] NVARCHAR(400) NULL,
  [Date] NVARCHAR(40) NULL,
  [SiteCode] NVARCHAR(400) NULL,
  [SiteName] NVARCHAR(400) NULL,
  [Division] NVARCHAR(400) NULL,
  [Department] NVARCHAR(400) NULL,
  [CategoryName] NVARCHAR(400) NULL,
  [SubCatMaster] NVARCHAR(400) NULL,
  [BrandName] NVARCHAR(400) NULL,
  [Size] NVARCHAR(400) NULL,
  [StyleName] NVARCHAR(400) NULL,
  [Design] NVARCHAR(400) NULL,
  [Colour] NVARCHAR(400) NULL,
  [Supplier] NVARCHAR(400) NULL,
  [Ginvno] NVARCHAR(400) NULL,
  [ReceivedCash] NVARCHAR(400) NULL,
  [SMId] NVARCHAR(400) NULL,
  [SmName] NVARCHAR(400) NULL,
  [InvTotal] DECIMAL(19,4) NULL,
  [PurRate] DECIMAL(19,4) NULL,
  [GrossProfit] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [GstAmt] DECIMAL(19,4) NULL,
  [SchemeName] NVARCHAR(400) NULL,
  [SalesTime] NVARCHAR(400) NULL,
  [LDiscAmt] NVARCHAR(400) NULL,
  [LDiscType] NVARCHAR(400) NULL,
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_SDashBoard_Fact_Dt' AND object_id = OBJECT_ID('rcq.SDashBoard_Fact'))
  CREATE CLUSTERED INDEX IX_SDashBoard_Fact_Dt ON rcq.SDashBoard_Fact(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('rcq.SDashBoard_Agg', 'U') IS NULL
CREATE TABLE rcq.SDashBoard_Agg(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  [InvTotal] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [PurRate] DECIMAL(19,4) NULL,
  [GrossProfit] DECIMAL(19,4) NULL,
  [GstAmt] DECIMAL(19,4) NULL,
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_SDashBoard_Agg' AND object_id = OBJECT_ID('rcq.SDashBoard_Agg'))
  CREATE CLUSTERED INDEX IX_SDashBoard_Agg ON rcq.SDashBoard_Agg(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_SDashBoard_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SDashBoard_Refresh;
GO
CREATE PROCEDURE rcq.usp_SDashBoard_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @t0 DATETIME, @d1 DATE, @d2 DATE, @f DATETIME, @t DATETIME, @rows INT, @agg INT, @hbsBase INT;
SET @t0 = GETDATE(); SET @rows = 0; SET @agg = 0;
IF @To IS NULL SET @To = CONVERT(DATE, GETDATE());
IF @From IS NULL SET @From = DATEADD(DAY, -@Days, @To);
SET @hbsBase = 0; -- ERP dates (englishHBS): (year - 1950) * 416 + month * 32 + day, decoded inline above
CREATE TABLE #raw(
  [All_Sites] NVARCHAR(400) NULL,
  [Date] NVARCHAR(40) NULL,
  [SiteCode] NVARCHAR(400) NULL,
  [SiteName] NVARCHAR(400) NULL,
  [Division] NVARCHAR(400) NULL,
  [Department] NVARCHAR(400) NULL,
  [CategoryName] NVARCHAR(400) NULL,
  [SubCatMaster] NVARCHAR(400) NULL,
  [BrandName] NVARCHAR(400) NULL,
  [Size] NVARCHAR(400) NULL,
  [StyleName] NVARCHAR(400) NULL,
  [Design] NVARCHAR(400) NULL,
  [Colour] NVARCHAR(400) NULL,
  [Supplier] NVARCHAR(400) NULL,
  [Ginvno] NVARCHAR(400) NULL,
  [ReceivedCash] NVARCHAR(400) NULL,
  [SMId] NVARCHAR(400) NULL,
  [SmName] NVARCHAR(400) NULL,
  [InvTotal] DECIMAL(19,4) NULL,
  [PurRate] DECIMAL(19,4) NULL,
  [GrossProfit] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [GstAmt] DECIMAL(19,4) NULL,
  [SchemeName] NVARCHAR(400) NULL,
  [SalesTime] NVARCHAR(400) NULL,
  [LDiscAmt] NVARCHAR(400) NULL,
  [LDiscType] NVARCHAR(400) NULL);
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = DATEADD(DAY, -1, DATEADD(MONTH, 1, DATEADD(DAY, 1 - DAY(@d1), @d1)));
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC rcq.usp_SDashBoard_DataSet1 @FromDate = @f, @ToDate = @t;
  BEGIN TRAN;
    DELETE FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.SDashBoard_Fact([All_Sites], [Date], [SiteCode], [SiteName], [Division], [Department], [CategoryName], [SubCatMaster], [BrandName], [Size], [StyleName], [Design], [Colour], [Supplier], [Ginvno], [ReceivedCash], [SMId], [SmName], [InvTotal], [PurRate], [GrossProfit], [SalesQty], [GstAmt], [SchemeName], [SalesTime], [LDiscAmt], [LDiscType], Dt)
    SELECT [All_Sites], [Date], [SiteCode], [SiteName], [Division], [Department], [CategoryName], [SubCatMaster], [BrandName], [Size], [StyleName], [Design], [Colour], [Supplier], [Ginvno], [ReceivedCash], [SMId], [SmName], [InvTotal], [PurRate], [GrossProfit], [SalesQty], [GstAmt], [SchemeName], [SalesTime], [LDiscAmt], [LDiscType], CASE WHEN ISNUMERIC([Date]) = 1 AND LEN([Date]) = 8 AND LEFT([Date], 2) IN ('19', '20') THEN CONVERT(DATE, [Date], 112) WHEN ISNUMERIC([Date]) = 1 AND ISDATE(CAST((CAST([Date] AS INT) / 416 + 1950) * 10000 + ((CAST([Date] AS INT) % 416) / 32) * 100 + CAST([Date] AS INT) % 32 AS CHAR(8))) = 1 THEN CONVERT(DATE, CAST((CAST([Date] AS INT) / 416 + 1950) * 10000 + ((CAST([Date] AS INT) % 416) / 32) * 100 + CAST([Date] AS INT) % 32 AS CHAR(8)), 112) WHEN ISNUMERIC([Date]) = 1 THEN NULL ELSE CONVERT(DATE, [Date]) END FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM rcq.SDashBoard_Agg WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.SDashBoard_Agg(Dt, Dim, Member, Sub, [InvTotal], [SalesQty], [PurRate], [GrossProfit], [GstAmt], Lines)
    SELECT Dt, N'_ALL', ISNULL(CAST(N'All' AS NVARCHAR(400)), N'NA'), N'', SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt
    UNION ALL
    SELECT Dt, N'SiteName', ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'NA'), N'', SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [SiteName]
    UNION ALL
    SELECT Dt, N'Supplier', ISNULL(CAST([Supplier] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Supplier], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Division', ISNULL(CAST([Division] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Division], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Department', ISNULL(CAST([Department] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Department], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'CategoryName', ISNULL(CAST([CategoryName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [CategoryName], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'BrandName', ISNULL(CAST([BrandName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [BrandName], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'SmName', ISNULL(CAST([SmName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [SmName], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'SchemeName', ISNULL(CAST([SchemeName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [SchemeName], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'SalesTime', ISNULL(CAST([SalesTime] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [SalesTime], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'LDiscAmt', ISNULL(CAST([LDiscAmt] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [LDiscAmt], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Design', ISNULL(CAST([Design] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([SiteName] AS NVARCHAR(400)), N''), SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*)
      FROM rcq.SDashBoard_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Design], ISNULL(CAST([SiteName] AS NVARCHAR(400)), N'');
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'SDashBoard', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'SDashBoard', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_SDashBoard_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_SDashBoard_By;
GO
CREATE FUNCTION rcq.fn_SDashBoard_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, CAST(SUM([InvTotal]) AS DECIMAL(19,4)) AS [InvTotal], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([PurRate]) AS DECIMAL(19,4)) AS [PurRate], CAST(SUM([GrossProfit]) AS DECIMAL(19,4)) AS [GrossProfit], CAST(SUM([GstAmt]) AS DECIMAL(19,4)) AS [GstAmt], SUM(Lines) AS Lines,
       SUM([GrossProfit]) / NULLIF(SUM([PurRate]), 0) AS [MU],
       SUM([GrossProfit]) / NULLIF(SUM([InvTotal]), 0) AS [MD],
       (SUM([InvTotal]) - SUM([GstAmt])) AS [SalesExGst],
       (SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate]) AS [TrueGP],
       ((SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate])) / NULLIF((SUM([InvTotal]) - SUM([GstAmt])), 0) AS [TrueGM_pct],
       ((SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate])) / NULLIF(SUM([PurRate]), 0) AS [TrueMarkup_pct]
  FROM rcq.SDashBoard_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_SDashBoard_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_SDashBoard_BySub;
GO
CREATE FUNCTION rcq.fn_SDashBoard_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub, CAST(SUM([InvTotal]) AS DECIMAL(19,4)) AS [InvTotal], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([PurRate]) AS DECIMAL(19,4)) AS [PurRate], CAST(SUM([GrossProfit]) AS DECIMAL(19,4)) AS [GrossProfit], CAST(SUM([GstAmt]) AS DECIMAL(19,4)) AS [GstAmt], SUM(Lines) AS Lines,
       SUM([GrossProfit]) / NULLIF(SUM([PurRate]), 0) AS [MU],
       SUM([GrossProfit]) / NULLIF(SUM([InvTotal]), 0) AS [MD],
       (SUM([InvTotal]) - SUM([GstAmt])) AS [SalesExGst],
       (SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate]) AS [TrueGP],
       ((SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate])) / NULLIF((SUM([InvTotal]) - SUM([GstAmt])), 0) AS [TrueGM_pct],
       ((SUM([InvTotal]) - SUM([GstAmt])) - SUM([PurRate])) / NULLIF(SUM([PurRate]), 0) AS [TrueMarkup_pct]
  FROM rcq.SDashBoard_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO
/* ---------- CLIQinteliQ dataset "sales" from the micro fact (column names are the contract) ---------- */
IF OBJECT_ID('rcq.vw_cliq_sales_SDashBoard', 'V') IS NOT NULL DROP VIEW rcq.vw_cliq_sales_SDashBoard;
GO
CREATE VIEW rcq.vw_cliq_sales_SDashBoard AS
SELECT [SiteCode] AS [store],
       [Department] AS [cat],
       CONVERT(CHAR(7), Dt, 126) AS [month],
       SUM([InvTotal] - [GstAmt]) AS [sales],
       SUM([PurRate]) AS [cogs],
       SUM(CASE WHEN [LDiscType] = 'P' AND CAST([LDiscAmt] AS DECIMAL(19,4)) > 0 AND CAST([LDiscAmt] AS DECIMAL(19,4)) < 99.5 THEN ABS([InvTotal]) / (1 - CAST([LDiscAmt] AS DECIMAL(19,4)) / 100.0) - ABS([InvTotal]) WHEN [LDiscType] = 'A' THEN CAST([LDiscAmt] AS DECIMAL(19,4)) ELSE 0 END * SIGN([InvTotal])) AS [md],
       0 AS [sh]
  FROM rcq.SDashBoard_Fact
 GROUP BY [SiteCode], [Department], CONVERT(CHAR(7), Dt, 126);
GO

/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_SDashBoard_Refresh @From = '2026-04-01';
   Examples:  SELECT * FROM rcq.fn_SDashBoard_By(N'SiteName', '2026-10-01', '2026-10-31') ORDER BY [InvTotal] DESC;
              SELECT * FROM rcq.fn_SDashBoard_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */
GO
EXEC rcq.usp_SDashBoard_Refresh @Days = 35;
GO
MERGE rcq.AppSetup AS t USING (SELECT N'SDashBoard' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae', Status = N'OK', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'SDashBoard', 'ff6d7b3765a3ef8a76b63b11e4788352342d8cae', N'OK', NULL);
GO
SET NOEXEC OFF;
GO
/* ===================== SupplierStockMovementDetailed (rdl-supplierstockmovementdetailed) ===================== */
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'SupplierStockMovementDetailed' AND PackHash = '5dd91ce7fb95c160f01106aaafdfc72943e5fee6' AND Status = N'OK')
  BEGIN PRINT 'skip SupplierStockMovementDetailed: already installed'; SET NOEXEC ON; END
GO
IF EXISTS (SELECT 1 FROM rcq.AppSetup WHERE Report = N'SupplierStockMovementDetailed' AND PackHash <> '5dd91ce7fb95c160f01106aaafdfc72943e5fee6')
BEGIN
IF OBJECT_ID('rcq.SupplierStockMovementDetailed_Agg', 'U') IS NOT NULL DROP TABLE rcq.SupplierStockMovementDetailed_Agg;
IF OBJECT_ID('rcq.SupplierStockMovementDetailed_Fact', 'U') IS NOT NULL DROP TABLE rcq.SupplierStockMovementDetailed_Fact;
END
GO
MERGE rcq.AppSetup AS t USING (SELECT N'SupplierStockMovementDetailed' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '5dd91ce7fb95c160f01106aaafdfc72943e5fee6', Status = N'RUNNING', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'SupplierStockMovementDetailed', '5dd91ce7fb95c160f01106aaafdfc72943e5fee6', N'RUNNING', NULL);
GO
/* =====================================================================
   CLIQinteliQ RDL Studio — SupplierStockMovementDetailed.rdl   (generated 2026-12-16)
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     rcq.SupplierStockMovementDetailed_Fact   every row of DataSet1, with a real date column Dt         (refreshed by date range)
     rcq.SupplierStockMovementDetailed_Agg    day × dimension × member × Branchid with all measures      (what screens read)
     rcq.fn_SupplierStockMovementDetailed_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_SupplierStockMovementDetailed_BySub(@Dim, @From, @To)   the same split by Branchid
     rcq.usp_SupplierStockMovementDetailed_DataSet1   the report query unchanged (baseline for validation)
     rcq.usp_SupplierStockMovementDetailed_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_SupplierStockMovementDetailed_Refresh @Days = 3
   Dimensions: PartyName, customeArticle, Branchid, MNID, Refno · measures: OPQTY, OPVALUE, OPMRPVALUE, RECQTY, RECVALUE, RECMRPVALUE, EXPQTY, EXPVALUE, EXPMRPVALUE, RETURNQTY, RETURNVALUE, RETURNMRPVALUE, BRANCHRETQTY, BRANCHRETVALUE, BRANCHRETMRPVALUE, POSQTY, POSVALUE, POSMRPVALUE, POSRETQTY, POSRETVALUE, POSRETMRPVALUE, EXCESSQTY, EXCESSVALUE, EXCESSMRPVALUE, SHORTQTY, SHORTVALUE, SHORTMRPVALUE, BALQTY, BALVALUE, BALMRPVALUE · date: EntryDate (HBS)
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
/* ---------- DataSet1: the report query unchanged (fields: Branchid, itemcode, PartyName, Type, MNID, OPQTY, RECQTY, RECVALUE, OPVALUE, RECMRPVALUE, OPMRPVALUE, EXPQTY, RETURNQTY, EXPVALUE, RETURNVALUE, EXPMRPVALUE, RETURNMRPVALUE, BRANCHRETQTY, BRANCHRETVALUE, BRANCHRETMRPVALUE, POSQTY, POSVALUE, POSMRPVALUE, POSRETQTY, POSRETVALUE, POSRETMRPVALUE, EXCESSQTY, EXCESSVALUE, EXCESSMRPVALUE, SHORTQTY, SHORTVALUE, SHORTMRPVALUE, BALQTY, BALVALUE, BALMRPVALUE, customeArticle, Refno, EntryDate, Age) ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_DataSet1', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet1;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet1
    @Groupwise NVARCHAR(MAX) = N'All',
    @Supplier NVARCHAR(MAX) = N'All',
    @Bill NVARCHAR(MAX) = N'All',
    @Branch NVARCHAR(MAX) = N'All',
    @FromDate DATETIME = NULL,
    @ToDate DATETIME = NULL
AS
BEGIN
SET NOCOUNT ON;
-- First, materialize split results into temp tables
-- CHANGE: Use NVARCHAR(MAX) to match fnSplit return type
DECLARE @GroupwiseItems TABLE (Item NVARCHAR(MAX));
DECLARE @SupplierItems TABLE (Item NVARCHAR(MAX));
DECLARE @BillItems TABLE (Item NVARCHAR(MAX));
DECLARE @BranchItems TABLE (Item NVARCHAR(MAX));
DECLARE @StrSup NVARCHAR(MAX), @StrBill NVARCHAR(MAX);

-- Use temp tables for splits (avoids repeated function calls)
INSERT INTO @GroupwiseItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Groupwise, N',');  -- Note: N',' for NVARCHAR delimiter

INSERT INTO @SupplierItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Supplier, N',');

INSERT INTO @BillItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Bill, N',');

INSERT INTO @BranchItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Branch, N',');

-- Set supplier/bill filters
IF EXISTS(SELECT 1 FROM @SupplierItems WHERE Item = 'All') 
    SET @StrSup = NULL 
ELSE 
    SET @StrSup = @Supplier;
    
IF EXISTS(SELECT 1 FROM @BillItems WHERE Item = 'All') 
    SET @StrBill = NULL 
ELSE 
    SET @StrBill = @Bill;

-- Date conversion
DECLARE @intFromDate INT, @intToDate INT;
SELECT @intFromDate = dbo.englishHBS(CONVERT(VARCHAR, @FromDate, 105));
SELECT @intToDate = dbo.englishHBS(CONVERT(VARCHAR, @ToDate, 105));

-- Step 1: Get filtered items
SELECT 
    ID.ItemCode,
    ID.PartyName,
    ID.MNID,
    ID.S_MRP,
    ID.PartyCode,
    ID.DivName,
    ID.SDMName,
    ID.CatName,
    ID.SCMName,
    ID.BrandName,
    ID.StyleName,
    ID.SizeOfDress,
    ID.ColorName,
    ID.DesName,
    ID.Verticle1
INTO #FilteredItems
FROM Mya_ItemDetails ID WITH(NOLOCK)
WHERE 
    (@StrSup IS NULL OR ID.PartyCode IN (SELECT Item FROM @SupplierItems))
    AND (@StrBill IS NULL OR ID.MNID IN (SELECT Item FROM @BillItems));

CREATE INDEX IX_Temp_FilteredItems ON #FilteredItems(ItemCode);

-- Step 2: Get stock summary
-- First part: Transaction summaries
SELECT 
    CS.Branchid,
    CS.Itemcode,
    0 AS OPQTY,
    SUM(CASE WHEN CS.Transtype IN ('PI','OP','MR') THEN CS.CURQTY ELSE 0 END) AS RECQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN ('BT') THEN CS.CURQTY ELSE 0 END)) AS EXPQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN ('PIR','AGRC') THEN CS.CURQTY ELSE 0 END)) AS RETURNQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN ('BR','BSRV') THEN CS.CURQTY ELSE 0 END)) AS BRANCHRETQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN ('POS','SI') THEN CS.CURQTY ELSE 0 END)) AS POSQTY,
    SUM(CASE WHEN CS.Transtype IN ('SRV','SRV') THEN CS.CURQTY ELSE 0 END) AS POSRETQTY,
    SUM(CASE WHEN CS.Transtype IN ('EST') THEN CS.CURQTY ELSE 0 END) AS EXCESSQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN ('STS') THEN CS.CURQTY ELSE 0 END)) AS SHORTQTY,
    0 AS BALQTY
INTO #TransactionSummary
FROM Mya_ClosingStock CS WITH(NOLOCK)
WHERE CS.Branchid IN (SELECT Item FROM @BranchItems)
    AND CS.Itemcode IN (SELECT ItemCode FROM #FilteredItems)
    -- Uncomment if you need date filter:
    -- AND CS.TransDate BETWEEN @intFromDate AND @intToDate
GROUP BY CS.Branchid, CS.Itemcode;

-- Second part: Balance quantities
INSERT INTO #TransactionSummary
SELECT 
    CS.Branchid,
    CS.Itemcode,
    0 AS OPQTY,
    0 AS RECQTY,
    0 AS EXPQTY,
    0 AS RETURNQTY,
    0 AS BRANCHRETQTY,
    0 AS POSQTY,
    0 AS POSRETQTY,
    0 AS EXCESSQTY,
    0 AS SHORTQTY,
    SUM(CS.CURQTY) AS BALQTY
FROM Mya_ClosingStock CS WITH(NOLOCK)
WHERE CS.Branchid IN (SELECT Item FROM @BranchItems)
    AND CS.Itemcode IN (SELECT ItemCode FROM #FilteredItems)
    -- Uncomment if you need date filter:
    -- AND CS.TransDate <= @intToDate
GROUP BY CS.Branchid, CS.Itemcode
HAVING SUM(CS.CURQTY) <> 0;

CREATE INDEX IX_Temp_TransactionSummary ON #TransactionSummary(Branchid, Itemcode);

-- Step 3: Main query
SELECT 
    BM.Branchid,
    TS.Itemcode,
    FI.PartyName,
    FI.MNID,
    CASE WHEN BM.Unit = 'Warehouse' THEN '1' ELSE '0' END AS Type,
    
    SUM(TS.OPQTY) AS [OPQTY],
    SUM(TS.OPQTY * PL.NetRate) AS [OPVALUE],
    SUM(TS.OPQTY * FI.S_MRP) AS [OPMRPVALUE],
    
    SUM(TS.RECQTY) AS [RECQTY],
    SUM(TS.RECQTY * PL.NetRate) AS [RECVALUE],
    SUM(TS.RECQTY * FI.S_MRP) AS [RECMRPVALUE],
    
    SUM(TS.EXPQTY) AS [EXPQTY],
    SUM(TS.EXPQTY * PL.NetRate) AS [EXPVALUE],
    SUM(TS.EXPQTY * FI.S_MRP) AS [EXPMRPVALUE],
    
    SUM(TS.RETURNQTY) AS [RETURNQTY],
    SUM(TS.RETURNQTY * PL.NetRate) AS [RETURNVALUE],
    SUM(TS.RETURNQTY * FI.S_MRP) AS [RETURNMRPVALUE],
    
    SUM(TS.BRANCHRETQTY) AS [BRANCHRETQTY],
    SUM(TS.BRANCHRETQTY * PL.NetRate) AS [BRANCHRETVALUE],
    SUM(TS.BRANCHRETQTY * FI.S_MRP) AS [BRANCHRETMRPVALUE],
    
    SUM(TS.POSQTY) AS [POSQTY],
    SUM(TS.POSQTY * PL.NetRate) AS [POSVALUE],
    SUM(TS.POSQTY * FI.S_MRP) AS [POSMRPVALUE],
    
    SUM(TS.POSRETQTY) AS [POSRETQTY],
    SUM(TS.POSRETQTY * PL.NetRate) AS [POSRETVALUE],
    SUM(TS.POSRETQTY * FI.S_MRP) AS [POSRETMRPVALUE],
    
    SUM(TS.EXCESSQTY) AS [EXCESSQTY],
    SUM(TS.EXCESSQTY * PL.NetRate) AS [EXCESSVALUE],
    SUM(TS.EXCESSQTY * FI.S_MRP) AS [EXCESSMRPVALUE],
    
    SUM(TS.SHORTQTY) AS [SHORTQTY],
    SUM(TS.SHORTQTY * PL.NetRate) AS [SHORTVALUE],
    SUM(TS.SHORTQTY * FI.S_MRP) AS [SHORTMRPVALUE],
    
    SUM(TS.BALQTY) AS [BALQTY],
    SUM(TS.BALQTY * PL.NetRate) AS [BALVALUE],
    SUM(TS.BALQTY * FI.S_MRP) AS [BALMRPVALUE],
    
    -- Build custom article string
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'Itemcode') THEN TS.Itemcode + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'Branchid') THEN BM.Branchid + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'PartyName') THEN FI.PartyName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'DivName') THEN FI.DivName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'SDMName') THEN FI.SDMName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'CatName') THEN FI.CatName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'SCMName') THEN FI.SCMName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'BrandName') THEN FI.BrandName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'StyleName') THEN FI.StyleName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'SizeOfDress') THEN FI.SizeOfDress + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'ColorName') THEN FI.ColorName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'DesName') THEN FI.DesName + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'CRef') THEN FI.Verticle1 + ' ~ ' ELSE '' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = 'S_MRP') THEN CONVERT(NVARCHAR(50), CONVERT(MONEY, FI.S_MRP)) ELSE '' END AS [customeArticle],
    
    Inv.Refno,
    dbo.converthbsdate(Inv.Transdate) AS [EntryDate],
    DATEDIFF(DAY, CAST(dbo.converthbsdate(Inv.Transdate) AS DATETIME), GETDATE()) AS Age
    
FROM #TransactionSummary TS
INNER JOIN Mya_ItemPriceList PL WITH(NOLOCK) 
    ON PL.Itemcode = TS.Itemcode 
    AND PL.Branchid = TS.Branchid
INNER JOIN #FilteredItems FI 
    ON FI.ItemCode = TS.Itemcode
INNER JOIN BRANCHMASTER BM 
    ON BM.ID = TS.Branchid
INNER JOIN Mya_Globalinv Inv WITH(NOLOCK) 
    ON Inv.Itemcode = FI.Itemcode 
    AND FI.mnid = inv.tranno
    
GROUP BY 
    BM.Branchid, 
    BM.Unit,
    TS.Itemcode,
    FI.PartyName,
    FI.MNID,
    FI.DivName,
    FI.SDMName,
    FI.CatName,
    FI.SCMName,
    FI.BrandName,
    FI.StyleName,
    FI.SizeOfDress,
    FI.ColorName,
    FI.DesName,
    FI.Verticle1,
    FI.S_MRP,
    Inv.Refno,
    Inv.Transdate;
    
-- Clean up temp tables
IF OBJECT_ID('tempdb..#FilteredItems') IS NOT NULL DROP TABLE #FilteredItems;
IF OBJECT_ID('tempdb..#TransactionSummary') IS NOT NULL DROP TABLE #TransactionSummary;
END
GO

/* ---------- DataSet2: the report query unchanged (fields: SiteCode, SiteName) ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_DataSet2', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet2;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet2
    
AS
BEGIN
SET NOCOUNT ON;
Select Id [SiteCode],(Case When Branchid='' Then Name else Branchid End) [SiteName] from Branchmaster where status='s'
END
GO

/* ---------- DataSet3: the report query unchanged (fields: ID, ColumnName) ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_DataSet3', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet3;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet3
    
AS
BEGIN
SET NOCOUNT ON;
SELECT 1 ID, 'OP_QTY' AS ColumnName UNION
SELECT 2 ID, 'OP_VALUE' AS ColumnName UNION 
SELECT 3 ID, 'OP_MRP' AS ColumnName UNION
SELECT 4 ID, 'REC_QTY' AS ColumnName UNION
SELECT 5 ID, 'REC_VALUE' AS ColumnName UNION
SELECT 6 ID, 'REC_MRP' AS ColumnName UNION
SELECT 7 ID, 'EXP_QTY' AS ColumnName UNION
SELECT 8 ID, 'EXP_VALUE' AS ColumnName UNION
SELECT 9 ID, 'EXP_MRP' AS ColumnName UNION
SELECT 10 ID, 'RET_QTY' AS ColumnName UNION
SELECT 11 ID, 'RET_VALUE' AS ColumnName UNION
SELECT 12 ID, 'RET_MRP' AS ColumnName UNION
SELECT 13 ID,'BR_QTY' AS ColumnName UNION
SELECT 14 ID,'BR_VALUE' AS ColumnName UNION
SELECT 15 ID,'BR_MRP' AS ColumnName UNION
SELECT 16 ID,'POS_QTY' AS ColumnName UNION
SELECT 17 ID,'POS_VALUE' AS ColumnName UNION
SELECT 18 ID,'POS_MRP' AS ColumnName UNION
SELECT 19 ID,'POS_RT_QTY' AS ColumnName UNION
SELECT 20 ID,'POS_RT_VALUE' AS ColumnName UNION
SELECT 21 ID,'POS_RT_MRP' AS ColumnName UNION
SELECT 22 ID,'EST_QTY' AS ColumnName UNION
SELECT 23 ID,'EST_VALUE' AS ColumnName UNION
SELECT 24 ID,'EST_MRP' AS ColumnName UNION
SELECT 25 ID,'STS_QTY' AS ColumnName UNION
SELECT 26 ID,'STS_VALUE' AS ColumnName UNION
SELECT 27 ID,'STS_MRP' AS ColumnName UNION
SELECT 28 ID,'BAL_QTY' AS ColumnName UNION
SELECT 29 ID,'BAL_VALUE' AS ColumnName UNION
SELECT 30 ID,'BAL_MRP' AS ColumnName
END
GO

/* ---------- DataSet4: the report query unchanged (fields: Sl, PartyCode, PartyName) ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_DataSet4', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet4;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet4
    
AS
BEGIN
SET NOCOUNT ON;
Select '1' Sl, 'All' [PartyCode],'All' [PartyName]
Union All
Select '2' sl, Vend_uid [PartyCode],Vend_Name [PartyName]
From Vendormaster where Status_id='S'
order by  sl,PartyName
END
GO

/* ---------- DataSet5: the report query unchanged (fields: ID, REF, LABEL) ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_DataSet5', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet5;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_DataSet5
    @Supplier NVARCHAR(MAX) = N'All'
AS
BEGIN
SET NOCOUNT ON;
SELECT ID,REF,LABEL FROM 
(
SELECT 'ALL' ID , 'ALL' REF, 'ALL' LABEL
UNION ALL
select PIID ID ,REFNO,Ven_CashID from M_PurchaseInvoice WHERE PISTATUS='S'
UNION ALL
select MRID,REFNO,Ven_CashID From M_Materialreceipt WHERE MRSTATUS='S'
) AS A WHERE (@Supplier = N'All' OR CAST(a.LABEL AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Supplier, ',')))
END
GO

/* ---------- micro fact: every row of DataSet1 ---------- */
IF OBJECT_ID('rcq.SupplierStockMovementDetailed_Fact', 'U') IS NULL
CREATE TABLE rcq.SupplierStockMovementDetailed_Fact(
  [Branchid] NVARCHAR(400) NULL,
  [itemcode] NVARCHAR(400) NULL,
  [PartyName] NVARCHAR(400) NULL,
  [MNID] NVARCHAR(400) NULL,
  [Type] NVARCHAR(400) NULL,
  [OPQTY] DECIMAL(19,4) NULL,
  [OPVALUE] DECIMAL(19,4) NULL,
  [OPMRPVALUE] DECIMAL(19,4) NULL,
  [RECQTY] DECIMAL(19,4) NULL,
  [RECVALUE] DECIMAL(19,4) NULL,
  [RECMRPVALUE] DECIMAL(19,4) NULL,
  [EXPQTY] DECIMAL(19,4) NULL,
  [EXPVALUE] DECIMAL(19,4) NULL,
  [EXPMRPVALUE] DECIMAL(19,4) NULL,
  [RETURNQTY] DECIMAL(19,4) NULL,
  [RETURNVALUE] DECIMAL(19,4) NULL,
  [RETURNMRPVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETQTY] DECIMAL(19,4) NULL,
  [BRANCHRETVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETMRPVALUE] DECIMAL(19,4) NULL,
  [POSQTY] DECIMAL(19,4) NULL,
  [POSVALUE] DECIMAL(19,4) NULL,
  [POSMRPVALUE] DECIMAL(19,4) NULL,
  [POSRETQTY] DECIMAL(19,4) NULL,
  [POSRETVALUE] DECIMAL(19,4) NULL,
  [POSRETMRPVALUE] DECIMAL(19,4) NULL,
  [EXCESSQTY] DECIMAL(19,4) NULL,
  [EXCESSVALUE] DECIMAL(19,4) NULL,
  [EXCESSMRPVALUE] DECIMAL(19,4) NULL,
  [SHORTQTY] DECIMAL(19,4) NULL,
  [SHORTVALUE] DECIMAL(19,4) NULL,
  [SHORTMRPVALUE] DECIMAL(19,4) NULL,
  [BALQTY] DECIMAL(19,4) NULL,
  [BALVALUE] DECIMAL(19,4) NULL,
  [BALMRPVALUE] DECIMAL(19,4) NULL,
  [customeArticle] NVARCHAR(400) NULL,
  [Refno] NVARCHAR(400) NULL,
  [EntryDate] NVARCHAR(40) NULL,
  [Age] NVARCHAR(400) NULL,
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_SupplierStockMovementDetailed_Fact_Dt' AND object_id = OBJECT_ID('rcq.SupplierStockMovementDetailed_Fact'))
  CREATE CLUSTERED INDEX IX_SupplierStockMovementDetailed_Fact_Dt ON rcq.SupplierStockMovementDetailed_Fact(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('rcq.SupplierStockMovementDetailed_Agg', 'U') IS NULL
CREATE TABLE rcq.SupplierStockMovementDetailed_Agg(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  [OPQTY] DECIMAL(19,4) NULL,
  [OPVALUE] DECIMAL(19,4) NULL,
  [OPMRPVALUE] DECIMAL(19,4) NULL,
  [RECQTY] DECIMAL(19,4) NULL,
  [RECVALUE] DECIMAL(19,4) NULL,
  [RECMRPVALUE] DECIMAL(19,4) NULL,
  [EXPQTY] DECIMAL(19,4) NULL,
  [EXPVALUE] DECIMAL(19,4) NULL,
  [EXPMRPVALUE] DECIMAL(19,4) NULL,
  [RETURNQTY] DECIMAL(19,4) NULL,
  [RETURNVALUE] DECIMAL(19,4) NULL,
  [RETURNMRPVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETQTY] DECIMAL(19,4) NULL,
  [BRANCHRETVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETMRPVALUE] DECIMAL(19,4) NULL,
  [POSQTY] DECIMAL(19,4) NULL,
  [POSVALUE] DECIMAL(19,4) NULL,
  [POSMRPVALUE] DECIMAL(19,4) NULL,
  [POSRETQTY] DECIMAL(19,4) NULL,
  [POSRETVALUE] DECIMAL(19,4) NULL,
  [POSRETMRPVALUE] DECIMAL(19,4) NULL,
  [EXCESSQTY] DECIMAL(19,4) NULL,
  [EXCESSVALUE] DECIMAL(19,4) NULL,
  [EXCESSMRPVALUE] DECIMAL(19,4) NULL,
  [SHORTQTY] DECIMAL(19,4) NULL,
  [SHORTVALUE] DECIMAL(19,4) NULL,
  [SHORTMRPVALUE] DECIMAL(19,4) NULL,
  [BALQTY] DECIMAL(19,4) NULL,
  [BALVALUE] DECIMAL(19,4) NULL,
  [BALMRPVALUE] DECIMAL(19,4) NULL,
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_SupplierStockMovementDetailed_Agg' AND object_id = OBJECT_ID('rcq.SupplierStockMovementDetailed_Agg'))
  CREATE CLUSTERED INDEX IX_SupplierStockMovementDetailed_Agg ON rcq.SupplierStockMovementDetailed_Agg(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_SupplierStockMovementDetailed_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_SupplierStockMovementDetailed_Refresh;
GO
CREATE PROCEDURE rcq.usp_SupplierStockMovementDetailed_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
AS
BEGIN
SET NOCOUNT ON; SET XACT_ABORT ON;
DECLARE @t0 DATETIME, @d1 DATE, @d2 DATE, @f DATETIME, @t DATETIME, @rows INT, @agg INT, @hbsBase INT;
SET @t0 = GETDATE(); SET @rows = 0; SET @agg = 0;
IF @To IS NULL SET @To = CONVERT(DATE, GETDATE());
IF @From IS NULL SET @From = DATEADD(DAY, -@Days, @To);
SET @hbsBase = 0; -- ERP dates (englishHBS): (year - 1950) * 416 + month * 32 + day, decoded inline above
CREATE TABLE #raw(
  [Branchid] NVARCHAR(400) NULL,
  [itemcode] NVARCHAR(400) NULL,
  [PartyName] NVARCHAR(400) NULL,
  [MNID] NVARCHAR(400) NULL,
  [Type] NVARCHAR(400) NULL,
  [OPQTY] DECIMAL(19,4) NULL,
  [OPVALUE] DECIMAL(19,4) NULL,
  [OPMRPVALUE] DECIMAL(19,4) NULL,
  [RECQTY] DECIMAL(19,4) NULL,
  [RECVALUE] DECIMAL(19,4) NULL,
  [RECMRPVALUE] DECIMAL(19,4) NULL,
  [EXPQTY] DECIMAL(19,4) NULL,
  [EXPVALUE] DECIMAL(19,4) NULL,
  [EXPMRPVALUE] DECIMAL(19,4) NULL,
  [RETURNQTY] DECIMAL(19,4) NULL,
  [RETURNVALUE] DECIMAL(19,4) NULL,
  [RETURNMRPVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETQTY] DECIMAL(19,4) NULL,
  [BRANCHRETVALUE] DECIMAL(19,4) NULL,
  [BRANCHRETMRPVALUE] DECIMAL(19,4) NULL,
  [POSQTY] DECIMAL(19,4) NULL,
  [POSVALUE] DECIMAL(19,4) NULL,
  [POSMRPVALUE] DECIMAL(19,4) NULL,
  [POSRETQTY] DECIMAL(19,4) NULL,
  [POSRETVALUE] DECIMAL(19,4) NULL,
  [POSRETMRPVALUE] DECIMAL(19,4) NULL,
  [EXCESSQTY] DECIMAL(19,4) NULL,
  [EXCESSVALUE] DECIMAL(19,4) NULL,
  [EXCESSMRPVALUE] DECIMAL(19,4) NULL,
  [SHORTQTY] DECIMAL(19,4) NULL,
  [SHORTVALUE] DECIMAL(19,4) NULL,
  [SHORTMRPVALUE] DECIMAL(19,4) NULL,
  [BALQTY] DECIMAL(19,4) NULL,
  [BALVALUE] DECIMAL(19,4) NULL,
  [BALMRPVALUE] DECIMAL(19,4) NULL,
  [customeArticle] NVARCHAR(400) NULL,
  [Refno] NVARCHAR(400) NULL,
  [EntryDate] NVARCHAR(40) NULL,
  [Age] NVARCHAR(400) NULL);
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = DATEADD(DAY, -1, DATEADD(MONTH, 1, DATEADD(DAY, 1 - DAY(@d1), @d1)));
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC rcq.usp_SupplierStockMovementDetailed_DataSet1 @FromDate = @f, @ToDate = @t;
  BEGIN TRAN;
    DELETE FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.SupplierStockMovementDetailed_Fact([Branchid], [itemcode], [PartyName], [MNID], [Type], [OPQTY], [OPVALUE], [OPMRPVALUE], [RECQTY], [RECVALUE], [RECMRPVALUE], [EXPQTY], [EXPVALUE], [EXPMRPVALUE], [RETURNQTY], [RETURNVALUE], [RETURNMRPVALUE], [BRANCHRETQTY], [BRANCHRETVALUE], [BRANCHRETMRPVALUE], [POSQTY], [POSVALUE], [POSMRPVALUE], [POSRETQTY], [POSRETVALUE], [POSRETMRPVALUE], [EXCESSQTY], [EXCESSVALUE], [EXCESSMRPVALUE], [SHORTQTY], [SHORTVALUE], [SHORTMRPVALUE], [BALQTY], [BALVALUE], [BALMRPVALUE], [customeArticle], [Refno], [EntryDate], [Age], Dt)
    SELECT [Branchid], [itemcode], [PartyName], [MNID], [Type], [OPQTY], [OPVALUE], [OPMRPVALUE], [RECQTY], [RECVALUE], [RECMRPVALUE], [EXPQTY], [EXPVALUE], [EXPMRPVALUE], [RETURNQTY], [RETURNVALUE], [RETURNMRPVALUE], [BRANCHRETQTY], [BRANCHRETVALUE], [BRANCHRETMRPVALUE], [POSQTY], [POSVALUE], [POSMRPVALUE], [POSRETQTY], [POSRETVALUE], [POSRETMRPVALUE], [EXCESSQTY], [EXCESSVALUE], [EXCESSMRPVALUE], [SHORTQTY], [SHORTVALUE], [SHORTMRPVALUE], [BALQTY], [BALVALUE], [BALMRPVALUE], [customeArticle], [Refno], [EntryDate], [Age], CASE WHEN ISNUMERIC([EntryDate]) = 1 AND LEN([EntryDate]) = 8 AND LEFT([EntryDate], 2) IN ('19', '20') THEN CONVERT(DATE, [EntryDate], 112) WHEN ISNUMERIC([EntryDate]) = 1 AND ISDATE(CAST((CAST([EntryDate] AS INT) / 416 + 1950) * 10000 + ((CAST([EntryDate] AS INT) % 416) / 32) * 100 + CAST([EntryDate] AS INT) % 32 AS CHAR(8))) = 1 THEN CONVERT(DATE, CAST((CAST([EntryDate] AS INT) / 416 + 1950) * 10000 + ((CAST([EntryDate] AS INT) % 416) / 32) * 100 + CAST([EntryDate] AS INT) % 32 AS CHAR(8)), 112) WHEN ISNUMERIC([EntryDate]) = 1 THEN NULL ELSE CONVERT(DATE, [EntryDate]) END FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM rcq.SupplierStockMovementDetailed_Agg WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.SupplierStockMovementDetailed_Agg(Dt, Dim, Member, Sub, [OPQTY], [OPVALUE], [OPMRPVALUE], [RECQTY], [RECVALUE], [RECMRPVALUE], [EXPQTY], [EXPVALUE], [EXPMRPVALUE], [RETURNQTY], [RETURNVALUE], [RETURNMRPVALUE], [BRANCHRETQTY], [BRANCHRETVALUE], [BRANCHRETMRPVALUE], [POSQTY], [POSVALUE], [POSMRPVALUE], [POSRETQTY], [POSRETVALUE], [POSRETMRPVALUE], [EXCESSQTY], [EXCESSVALUE], [EXCESSMRPVALUE], [SHORTQTY], [SHORTVALUE], [SHORTMRPVALUE], [BALQTY], [BALVALUE], [BALMRPVALUE], Lines)
    SELECT Dt, N'_ALL', ISNULL(CAST(N'All' AS NVARCHAR(400)), N'NA'), N'', SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt
    UNION ALL
    SELECT Dt, N'PartyName', ISNULL(CAST([PartyName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([Branchid] AS NVARCHAR(400)), N''), SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [PartyName], ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'customeArticle', ISNULL(CAST([customeArticle] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([Branchid] AS NVARCHAR(400)), N''), SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [customeArticle], ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Branchid', ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'NA'), N'', SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Branchid]
    UNION ALL
    SELECT Dt, N'MNID', ISNULL(CAST([MNID] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([Branchid] AS NVARCHAR(400)), N''), SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [MNID], ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'Refno', ISNULL(CAST([Refno] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([Branchid] AS NVARCHAR(400)), N''), SUM([OPQTY]), SUM([OPVALUE]), SUM([OPMRPVALUE]), SUM([RECQTY]), SUM([RECVALUE]), SUM([RECMRPVALUE]), SUM([EXPQTY]), SUM([EXPVALUE]), SUM([EXPMRPVALUE]), SUM([RETURNQTY]), SUM([RETURNVALUE]), SUM([RETURNMRPVALUE]), SUM([BRANCHRETQTY]), SUM([BRANCHRETVALUE]), SUM([BRANCHRETMRPVALUE]), SUM([POSQTY]), SUM([POSVALUE]), SUM([POSMRPVALUE]), SUM([POSRETQTY]), SUM([POSRETVALUE]), SUM([POSRETMRPVALUE]), SUM([EXCESSQTY]), SUM([EXCESSVALUE]), SUM([EXCESSMRPVALUE]), SUM([SHORTQTY]), SUM([SHORTVALUE]), SUM([SHORTMRPVALUE]), SUM([BALQTY]), SUM([BALVALUE]), SUM([BALMRPVALUE]), COUNT(*)
      FROM rcq.SupplierStockMovementDetailed_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Refno], ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'');
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'SupplierStockMovementDetailed', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'SupplierStockMovementDetailed', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_SupplierStockMovementDetailed_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_SupplierStockMovementDetailed_By;
GO
CREATE FUNCTION rcq.fn_SupplierStockMovementDetailed_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, CAST(SUM([OPQTY]) AS DECIMAL(19,4)) AS [OPQTY], CAST(SUM([OPVALUE]) AS DECIMAL(19,4)) AS [OPVALUE], CAST(SUM([OPMRPVALUE]) AS DECIMAL(19,4)) AS [OPMRPVALUE], CAST(SUM([RECQTY]) AS DECIMAL(19,4)) AS [RECQTY], CAST(SUM([RECVALUE]) AS DECIMAL(19,4)) AS [RECVALUE], CAST(SUM([RECMRPVALUE]) AS DECIMAL(19,4)) AS [RECMRPVALUE], CAST(SUM([EXPQTY]) AS DECIMAL(19,4)) AS [EXPQTY], CAST(SUM([EXPVALUE]) AS DECIMAL(19,4)) AS [EXPVALUE], CAST(SUM([EXPMRPVALUE]) AS DECIMAL(19,4)) AS [EXPMRPVALUE], CAST(SUM([RETURNQTY]) AS DECIMAL(19,4)) AS [RETURNQTY], CAST(SUM([RETURNVALUE]) AS DECIMAL(19,4)) AS [RETURNVALUE], CAST(SUM([RETURNMRPVALUE]) AS DECIMAL(19,4)) AS [RETURNMRPVALUE], CAST(SUM([BRANCHRETQTY]) AS DECIMAL(19,4)) AS [BRANCHRETQTY], CAST(SUM([BRANCHRETVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETVALUE], CAST(SUM([BRANCHRETMRPVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETMRPVALUE], CAST(SUM([POSQTY]) AS DECIMAL(19,4)) AS [POSQTY], CAST(SUM([POSVALUE]) AS DECIMAL(19,4)) AS [POSVALUE], CAST(SUM([POSMRPVALUE]) AS DECIMAL(19,4)) AS [POSMRPVALUE], CAST(SUM([POSRETQTY]) AS DECIMAL(19,4)) AS [POSRETQTY], CAST(SUM([POSRETVALUE]) AS DECIMAL(19,4)) AS [POSRETVALUE], CAST(SUM([POSRETMRPVALUE]) AS DECIMAL(19,4)) AS [POSRETMRPVALUE], CAST(SUM([EXCESSQTY]) AS DECIMAL(19,4)) AS [EXCESSQTY], CAST(SUM([EXCESSVALUE]) AS DECIMAL(19,4)) AS [EXCESSVALUE], CAST(SUM([EXCESSMRPVALUE]) AS DECIMAL(19,4)) AS [EXCESSMRPVALUE], CAST(SUM([SHORTQTY]) AS DECIMAL(19,4)) AS [SHORTQTY], CAST(SUM([SHORTVALUE]) AS DECIMAL(19,4)) AS [SHORTVALUE], CAST(SUM([SHORTMRPVALUE]) AS DECIMAL(19,4)) AS [SHORTMRPVALUE], CAST(SUM([BALQTY]) AS DECIMAL(19,4)) AS [BALQTY], CAST(SUM([BALVALUE]) AS DECIMAL(19,4)) AS [BALVALUE], CAST(SUM([BALMRPVALUE]) AS DECIMAL(19,4)) AS [BALMRPVALUE], SUM(Lines) AS Lines
  FROM rcq.SupplierStockMovementDetailed_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_SupplierStockMovementDetailed_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_SupplierStockMovementDetailed_BySub;
GO
CREATE FUNCTION rcq.fn_SupplierStockMovementDetailed_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub, CAST(SUM([OPQTY]) AS DECIMAL(19,4)) AS [OPQTY], CAST(SUM([OPVALUE]) AS DECIMAL(19,4)) AS [OPVALUE], CAST(SUM([OPMRPVALUE]) AS DECIMAL(19,4)) AS [OPMRPVALUE], CAST(SUM([RECQTY]) AS DECIMAL(19,4)) AS [RECQTY], CAST(SUM([RECVALUE]) AS DECIMAL(19,4)) AS [RECVALUE], CAST(SUM([RECMRPVALUE]) AS DECIMAL(19,4)) AS [RECMRPVALUE], CAST(SUM([EXPQTY]) AS DECIMAL(19,4)) AS [EXPQTY], CAST(SUM([EXPVALUE]) AS DECIMAL(19,4)) AS [EXPVALUE], CAST(SUM([EXPMRPVALUE]) AS DECIMAL(19,4)) AS [EXPMRPVALUE], CAST(SUM([RETURNQTY]) AS DECIMAL(19,4)) AS [RETURNQTY], CAST(SUM([RETURNVALUE]) AS DECIMAL(19,4)) AS [RETURNVALUE], CAST(SUM([RETURNMRPVALUE]) AS DECIMAL(19,4)) AS [RETURNMRPVALUE], CAST(SUM([BRANCHRETQTY]) AS DECIMAL(19,4)) AS [BRANCHRETQTY], CAST(SUM([BRANCHRETVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETVALUE], CAST(SUM([BRANCHRETMRPVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETMRPVALUE], CAST(SUM([POSQTY]) AS DECIMAL(19,4)) AS [POSQTY], CAST(SUM([POSVALUE]) AS DECIMAL(19,4)) AS [POSVALUE], CAST(SUM([POSMRPVALUE]) AS DECIMAL(19,4)) AS [POSMRPVALUE], CAST(SUM([POSRETQTY]) AS DECIMAL(19,4)) AS [POSRETQTY], CAST(SUM([POSRETVALUE]) AS DECIMAL(19,4)) AS [POSRETVALUE], CAST(SUM([POSRETMRPVALUE]) AS DECIMAL(19,4)) AS [POSRETMRPVALUE], CAST(SUM([EXCESSQTY]) AS DECIMAL(19,4)) AS [EXCESSQTY], CAST(SUM([EXCESSVALUE]) AS DECIMAL(19,4)) AS [EXCESSVALUE], CAST(SUM([EXCESSMRPVALUE]) AS DECIMAL(19,4)) AS [EXCESSMRPVALUE], CAST(SUM([SHORTQTY]) AS DECIMAL(19,4)) AS [SHORTQTY], CAST(SUM([SHORTVALUE]) AS DECIMAL(19,4)) AS [SHORTVALUE], CAST(SUM([SHORTMRPVALUE]) AS DECIMAL(19,4)) AS [SHORTMRPVALUE], CAST(SUM([BALQTY]) AS DECIMAL(19,4)) AS [BALQTY], CAST(SUM([BALVALUE]) AS DECIMAL(19,4)) AS [BALVALUE], CAST(SUM([BALMRPVALUE]) AS DECIMAL(19,4)) AS [BALMRPVALUE], SUM(Lines) AS Lines
  FROM rcq.SupplierStockMovementDetailed_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO

/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_SupplierStockMovementDetailed_Refresh @From = '2026-04-01';
   Examples:  SELECT * FROM rcq.fn_SupplierStockMovementDetailed_By(N'PartyName', '2026-10-01', '2026-10-31') ORDER BY [OPQTY] DESC;
              SELECT * FROM rcq.fn_SupplierStockMovementDetailed_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */
GO
EXEC rcq.usp_SupplierStockMovementDetailed_Refresh @Days = 35;
GO
MERGE rcq.AppSetup AS t USING (SELECT N'SupplierStockMovementDetailed' AS Report) AS s ON t.Report = s.Report
WHEN MATCHED THEN UPDATE SET PackHash = '5dd91ce7fb95c160f01106aaafdfc72943e5fee6', Status = N'OK', Message = NULL, At = GETDATE()
WHEN NOT MATCHED THEN INSERT (Report, PackHash, Status, Message) VALUES (N'SupplierStockMovementDetailed', '5dd91ce7fb95c160f01106aaafdfc72943e5fee6', N'OK', NULL);
GO
SET NOEXEC OFF;
GO
SELECT Report, Status, Message, At FROM rcq.AppSetup ORDER BY Report;
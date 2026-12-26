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

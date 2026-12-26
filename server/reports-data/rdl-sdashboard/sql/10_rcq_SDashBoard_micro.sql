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

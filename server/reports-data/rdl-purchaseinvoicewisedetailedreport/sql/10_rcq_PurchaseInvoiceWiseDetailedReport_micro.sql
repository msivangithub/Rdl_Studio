/* =====================================================================
   CLIQinteliQ RDL Studio — PurchaseInvoiceWiseDetailedReport.rdl   (generated 2026-12-26)
   RUN ON: the ERP database, as a DBA. SQL Server 2008 or later. Only schema rcq is touched.
   Micro model for no-wait dashboards:
     rcq.PurchaseInvoiceWiseDetailedReport_Fact   every row of DataSet1, with a real date column Dt         (refreshed by date range)
     rcq.PurchaseInvoiceWiseDetailedReport_Agg    day × dimension × member × City with all measures      (what screens read)
     rcq.fn_PurchaseInvoiceWiseDetailedReport_By(@Dim, @From, @To)      instant totals + report ratios for any dimension
     rcq.fn_PurchaseInvoiceWiseDetailedReport_BySub(@Dim, @From, @To)   the same split by City
     rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet1   the report query unchanged (baseline for validation)
     rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh   loads Fact + Agg month by month: EXEC rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh @Days = 3
   Dimensions: Branchid, City, Vend_name, EntryDate, InvoiceNo, InvoiceDate, CatName · measures: PurQty, PurValue, PurRetQty, PRetValue, TransferOut, TransferIn, OtherIn, SalesQty, SalesValue, SalesRet, SalesRetValue, OtherOut, BalQty, BalQtyValu, MRP_SPL · date: EntryDate (HBS)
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
/* ---------- DataSet1: the report query unchanged (fields: Branchid, Piid, InvoiceNo, EntryDate, InvoiceDate, vend_uid, Vend_name, City, Itemcode, CatName, Department, Size, PurQty, PurValue, PurRetQty, PRetValue, TransferOut, TransferIn, OtherIn, OtherOut, SalesQty, SalesValue, SalesRet, SalesRetValue, BalQty, BalQtyValu, s_mrp, DRate, MRP_SPL, Age, Rate, Proft) ---------- */
IF OBJECT_ID('rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet1', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet1;
GO
CREATE PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet1
    @FromDate DATETIME = NULL,
    @ToDate DATETIME = NULL,
    @VendorList NVARCHAR(MAX) = N'All',
    @Branch NVARCHAR(MAX) = N'All'
AS
BEGIN
SET NOCOUNT ON;
DECLARE @intFromDate INT, @intToDate INT, @StrVend NVARCHAR(MAX)

SELECT @intFromDate = dbo.englishHBS(CONVERT(VARCHAR, @FromDate, 105)), 
       @intToDate = dbo.englishHBS(CONVERT(VARCHAR, @ToDate, 105))

IF EXISTS(SELECT 1 FROM Dbo.fnSplit((@VendorList), ',') WHERE Item = 'All') 
    SET @StrVend = NULL
ELSE 
    SET @StrVend = @VendorList

-- Get database collation
DECLARE @collation NVARCHAR(100) = CAST(DATABASEPROPERTYEX(DB_NAME(), 'Collation') AS NVARCHAR(100))

-- Create temp tables with explicit collation
CREATE TABLE #Vendors (
    VendorID NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY
)

IF @StrVend IS NOT NULL
BEGIN
    INSERT INTO #Vendors (VendorID)
    SELECT Item  
    FROM Dbo.fnSplit((@VendorList), ',')
END

CREATE TABLE #FilteredPurchases (
    PIID NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    InvoiceNo NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    EntryDate INT,
    InvDate INT,
    VendorID NVARCHAR(100),
    BranchID NVARCHAR(100),
    PRIMARY KEY (PIID, BranchID)
)

INSERT INTO #FilteredPurchases (PIID, InvoiceNo, EntryDate, InvDate, VendorID, BranchID)
SELECT 
    PIID,
    InvoiceNo,
    EntryDate,
    InvDate,
    Vendor,
    BranchID
FROM Mya_PurchaseInvDetails WITH(NOLOCK)
WHERE 1=1
AND InvDate BETWEEN @intFromDate AND @intToDate
  AND (@Branch = N'All' OR CAST(BranchID AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, ',')))
  AND (@StrVend IS NULL OR Vendor IN (SELECT VendorID FROM #Vendors))

CREATE INDEX IX_FilteredPurchases_Vendor ON #FilteredPurchases(VendorID)
CREATE INDEX IX_FilteredPurchases_Branch ON #FilteredPurchases(BranchID)

-- 2. Create purchase data temp table with collation
CREATE TABLE #PurchaseData (
    tranno NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    Qty DECIMAL(18, 4),
	Rate DECIMAL(18, 2),
    Value DECIMAL(18, 2),
    PRIMARY KEY (tranno, itemcode)
)

INSERT INTO #PurchaseData (tranno, itemcode, Qty, Rate, Value)
SELECT 
    tranno COLLATE DATABASE_DEFAULT,
    itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty,
	MAX(Rate) As Rate,
    ROUND(SUM(Line_Total), 2) AS Value
FROM (
    SELECT tranno, itemcode, qty,Line_Total/Qty [Rate], Line_Total
    FROM Mya_GlobalInv WITH(NOLOCK)
    WHERE tranno <> '' 
      AND Inv_Status = 'S' 
      AND Transtype IN ('PI', 'MR', 'IAPO')
    
    UNION ALL
    
    SELECT tranno, itemcode, qty, Line_Total/Qty [Rate] , Line_Total
    FROM BR_InvTransaction WITH(NOLOCK)
    WHERE tranno <> '' 
      AND Inv_Status = 'S' 
      AND (tranno LIKE 'PI%' OR tranno LIKE 'MR%' OR Tranno LIKE 'IAPO%')
) AS CombinedPurchase
GROUP BY tranno, itemcode


CREATE TABLE #ClosingData (
    itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    Qty DECIMAL(18, 4),
	Rate DECIMAL(18, 2),
    Value DECIMAL(18, 2),
    PRIMARY KEY (itemcode)
)

INSERT INTO #ClosingData (itemcode, Qty, Rate, Value)
select cs.itemcode,sum(cs.curqty),P.Rate , (sum(cs.curqty)* P.Rate)
from Mya_ClosingStock Cs with(nolock) INNER JOIN #PurchaseData P WITH(NOLOCK) ON P.ITEMCODE  = CS.ITEMCODE
GROUP BY CS.ITEMCODE , P.RATE

-- 3. Purchase Return Data with collation
CREATE TABLE #PRetData (
    itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4),
    Value DECIMAL(18, 2)
)

INSERT INTO #PRetData (itemcode, Qty, Value)
SELECT 
    itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty,
    ROUND(SUM(Line_Total), 2) AS Value
FROM Mya_Globalinvtransaction WITH(NOLOCK)
WHERE tranno <> '' 
  AND Inv_Status = 'S' 
  AND Transtype IN ('PIR', 'AGRC')
GROUP BY itemcode

-- 4. Branch Stock Data
CREATE TABLE #BranchStockData (
    Itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4)
)

INSERT INTO #BranchStockData (Itemcode, Qty)
SELECT 
    Itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty
FROM BranchStock WITH(NOLOCK)
WHERE Status IN ('S', 'T')
GROUP BY ItemCode

-- 5. Transfer Data
CREATE TABLE #TransferData (
    Itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4)
)

INSERT INTO #TransferData (Itemcode, Qty)
SELECT 
    Itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty
FROM T_BranchStkTransfer WITH(NOLOCK)
WHERE Status = 'S'
GROUP BY ItemCode

-- 6. Excess Stock Data
CREATE TABLE #ExcessStockData (
    Itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4)
)

INSERT INTO #ExcessStockData (Itemcode, Qty)
SELECT 
    ItemCode COLLATE DATABASE_DEFAULT,
    SUM(QTY) AS Qty
FROM T_ExcessStock WITH(NOLOCK)
WHERE docStatus = 'S'
GROUP BY itemcode

-- 7. Shortage Stock Data
CREATE TABLE #ShortageStockData (
    Itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4)
)

INSERT INTO #ShortageStockData (Itemcode, Qty)
SELECT 
    Itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty
FROM T_ShortageStock WITH(NOLOCK)
WHERE docStatus = 'S'
GROUP BY itemcode

-- 8. POS Data
CREATE TABLE #POSData (
    itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4),
    Value DECIMAL(18, 2)
)

INSERT INTO #POSData (itemcode, Qty, Value)
SELECT 
    itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty,
    ROUND(SUM(Line_Total), 2) AS Value
FROM Mya_GlobalinvTransaction WITH(NOLOCK)
WHERE tranno <> '' 
  AND Inv_Status = 'S' 
  AND Transtype IN ('POS', 'SI')
GROUP BY itemcode

-- 9. SRV Data
CREATE TABLE #SRVData (
    itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY,
    Qty DECIMAL(18, 4),
    Value DECIMAL(18, 2)
)

INSERT INTO #SRVData (itemcode, Qty, Value)
SELECT 
    itemcode COLLATE DATABASE_DEFAULT,
    SUM(qty) AS Qty,
    ROUND(SUM(Line_Total), 2) AS Value
FROM Mya_GlobalinvTransaction WITH(NOLOCK)
WHERE tranno <> '' 
  AND Inv_Status = 'S' 
  AND Transtype IN ('WSRV', 'SRV')
GROUP BY itemcode

-- 10. Create combined base data temp table
CREATE TABLE #BaseData (
    BranchID NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    PIID NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    InvoiceNo NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    EntryDate INT,
    InvDate INT,
    Vend_uid NVARCHAR(200) COLLATE DATABASE_DEFAULT ,
    Vend_name NVARCHAR(200) COLLATE DATABASE_DEFAULT,
    CityName NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    Itemcode NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    CatName NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    Department NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    Size NVARCHAR(100) COLLATE DATABASE_DEFAULT,
    S_MRP DECIMAL(18, 2),
    DRate DECIMAL(18, 2),
    PurQty DECIMAL(18, 4),
    PurValue DECIMAL(18, 2),
    PRIMARY KEY (PIID, Itemcode)
)

INSERT INTO #BaseData (BranchID, PIID, InvoiceNo, EntryDate, InvDate, 
                      Vend_uid, Vend_name, CityName, Itemcode, CatName, Department, Size, 
                      S_MRP, DRate, PurQty, PurValue)
SELECT 
    Bm.Branchid,
    M.PIID,
    M.InvoiceNo,
    M.EntryDate,
    M.InvDate,
    v.vend_uid,
    v.Vend_name,
    UPPER(c.Name) AS CityName,
    G.itemcode,
    IP.CatName,
    IP.SDMName AS Department,
    IP.SizeOfDress AS Size,
    ip.s_mrp,
    ip.DRate,
    SUM(G.Qty) AS PurQty,
    SUM(G.Value) AS PurValue
FROM #FilteredPurchases M
INNER JOIN #PurchaseData G ON G.tranno COLLATE DATABASE_DEFAULT = M.PIID 
INNER JOIN Mya_ItemDetails IP WITH(NOLOCK) ON IP.Itemcode COLLATE DATABASE_DEFAULT = G.itemcode 
INNER JOIN VendorMaster v WITH(NOLOCK) ON v.vend_uid COLLATE DATABASE_DEFAULT = M.VendorID
INNER JOIN GlobalAddressBook Gb WITH(NOLOCK) ON gb.Addtitid COLLATE DATABASE_DEFAULT = v.vend_uid
INNER JOIN city c WITH(NOLOCK) ON c.ID  = gb.Add_City
INNER JOIN BranchMaster Bm WITH(NOLOCK) ON Bm.Id COLLATE DATABASE_DEFAULT = M.BranchID
GROUP BY 
    Bm.Branchid, M.PIID, M.InvoiceNo, M.EntryDate, M.InvDate,
    v.vend_uid, v.Vend_name, c.Name, G.itemcode, IP.CatName, IP.SDMName, IP.SizeOfDress,
    ip.s_mrp, ip.DRate

CREATE INDEX IX_BaseData_Itemcode ON #BaseData(Itemcode)
CREATE INDEX IX_BaseData_PIID ON #BaseData(PIID)

-- Final query with collation in JOINs
SELECT 
    B.BranchID,
    B.PIID,
    B.InvoiceNo,
    CAST(dbo.converthbsdate(B.EntryDate) AS DATETIME) AS [EntryDate],
    CAST(dbo.converthbsdate(B.InvDate) AS DATETIME) AS [InvoiceDate],
    B.Vend_uid,
    B.Vend_name,
    B.CityName AS [City],
    B.Itemcode,
    B.CatName,
    B.Department,
    B.Size,
    B.PurQty,
    B.PurValue,
    ISNULL(SUM(PR.Qty), 0) AS [PurRetQty],
    ISNULL(SUM(PR.Value), 0) AS [PRetValue],
    ISNULL(SUM(BS.Qty), 0) AS TransferOut,
    ISNULL(SUM(TD.Qty), 0) AS TransferIn,
    ISNULL(SUM(ES.Qty), 0) AS OtherIn,
    ISNULL(SUM(SS.Qty), 0) AS [OtherOut],
    ISNULL(SUM(POS.Qty), 0) AS SalesQty,
    ISNULL(SUM(POS.Value), 0) AS [SalesValue],
    ISNULL(SUM(SRV.Qty), 0) AS [SalesRet],
    ISNULL(SUM(SRV.Value), 0) AS [SalesRetValue],
    ((B.PurQty - ISNULL(SUM(PR.Qty), 0) - ISNULL(SUM(BS.Qty), 0)) 
     + (ISNULL(SUM(BS.Qty), 0) + ISNULL(SUM(ES.Qty), 0) 
        - ISNULL(SUM(SS.Qty), 0) - ISNULL(SUM(POS.Qty), 0) 
        + ISNULL(SUM(SRV.Qty), 0))) AS [BalQty],
		SUM(CS.VALUE) AS [BalQtyValu],
    B.S_MRP,
    B.DRate,
    (B.PurQty * B.S_MRP) AS [MRP/SPL],
    DATEDIFF(DAY, CAST(dbo.converthbsdate(B.EntryDate) AS DATETIME), GETDATE()) AS [Age]
FROM #BaseData B
LEFT JOIN #PRetData PR ON PR.itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #BranchStockData BS ON BS.Itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #TransferData TD ON TD.Itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #ExcessStockData ES ON ES.itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #ShortageStockData SS ON SS.itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #POSData POS ON POS.itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
LEFT JOIN #SRVData SRV ON SRV.itemcode = B.Itemcode COLLATE DATABASE_DEFAULT
INNER JOIN #ClosingData CS ON CS.ITEMCODE = B.ITEMCODE COLLATE DATABASE_DEFAULT
GROUP BY 
    B.BranchID, B.PIID, B.InvoiceNo, B.EntryDate, B.InvDate,
    B.Vend_uid, B.Vend_name, B.CityName, B.Itemcode, B.CatName, B.Department, B.Size,
    B.PurQty, B.PurValue, B.S_MRP, B.DRate
ORDER BY B.PIID, B.Itemcode

-- Clean up
DROP TABLE #Vendors
DROP TABLE #FilteredPurchases
DROP TABLE #PurchaseData
DROP TABLE #ClosingData
DROP TABLE #PRetData
DROP TABLE #BranchStockData
DROP TABLE #TransferData
DROP TABLE #ExcessStockData
DROP TABLE #ShortageStockData
DROP TABLE #POSData
DROP TABLE #SRVData
DROP TABLE #BaseData
END
GO

/* ---------- DataSet2: the report query unchanged (fields: Sl, vend_uid, Vend_Name) ---------- */
IF OBJECT_ID('rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet2', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet2;
GO
CREATE PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet2
    
AS
BEGIN
SET NOCOUNT ON;
select '1' Sl,'All' [vend_uid],'1All' [Vend_Name]
Union all
select Row_number() over (Order by Vend_uid) Sl,  vend_uid,Vend_Name
from Vendormaster where Status_Id='s' 
order by vend_name
END
GO

/* ---------- DataSet4: the report query unchanged (fields: Id, Branchid) ---------- */
IF OBJECT_ID('rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet4', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet4;
GO
CREATE PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet4
    
AS
BEGIN
SET NOCOUNT ON;
Select Id , Branchid
From BranchMaster Where Status='S'
END
GO

/* ---------- micro fact: every row of DataSet1 ---------- */
IF OBJECT_ID('rcq.PurchaseInvoiceWiseDetailedReport_Fact', 'U') IS NULL
CREATE TABLE rcq.PurchaseInvoiceWiseDetailedReport_Fact(
  [Branchid] NVARCHAR(400) NULL,
  [Piid] NVARCHAR(400) NULL,
  [InvoiceNo] NVARCHAR(400) NULL,
  [EntryDate] NVARCHAR(40) NULL,
  [InvoiceDate] NVARCHAR(400) NULL,
  [vend_uid] NVARCHAR(400) NULL,
  [Vend_name] NVARCHAR(400) NULL,
  [City] NVARCHAR(400) NULL,
  [Itemcode] NVARCHAR(400) NULL,
  [CatName] NVARCHAR(400) NULL,
  [Department] NVARCHAR(400) NULL,
  [Size] NVARCHAR(400) NULL,
  [PurQty] DECIMAL(19,4) NULL,
  [PurValue] DECIMAL(19,4) NULL,
  [PurRetQty] DECIMAL(19,4) NULL,
  [PRetValue] DECIMAL(19,4) NULL,
  [TransferOut] DECIMAL(19,4) NULL,
  [TransferIn] DECIMAL(19,4) NULL,
  [OtherIn] DECIMAL(19,4) NULL,
  [OtherOut] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [SalesValue] DECIMAL(19,4) NULL,
  [SalesRet] DECIMAL(19,4) NULL,
  [SalesRetValue] DECIMAL(19,4) NULL,
  [BalQty] DECIMAL(19,4) NULL,
  [BalQtyValu] DECIMAL(19,4) NULL,
  [s_mrp] NVARCHAR(400) NULL,
  [DRate] NVARCHAR(400) NULL,
  [MRP_SPL] DECIMAL(19,4) NULL,
  [Age] NVARCHAR(400) NULL,
  Dt DATE NULL,
  LoadedAt DATETIME NOT NULL DEFAULT(GETDATE()));
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseInvoiceWiseDetailedReport_Fact_Dt' AND object_id = OBJECT_ID('rcq.PurchaseInvoiceWiseDetailedReport_Fact'))
  CREATE CLUSTERED INDEX IX_PurchaseInvoiceWiseDetailedReport_Fact_Dt ON rcq.PurchaseInvoiceWiseDetailedReport_Fact(Dt);
GO

/* ---------- micro aggregate: day × dimension × member ---------- */
IF OBJECT_ID('rcq.PurchaseInvoiceWiseDetailedReport_Agg', 'U') IS NULL
CREATE TABLE rcq.PurchaseInvoiceWiseDetailedReport_Agg(
  Dt DATE NOT NULL, Dim NVARCHAR(40) NOT NULL, Member NVARCHAR(400) NOT NULL, Sub NVARCHAR(400) NOT NULL,
  [PurQty] DECIMAL(19,4) NULL,
  [PurValue] DECIMAL(19,4) NULL,
  [PurRetQty] DECIMAL(19,4) NULL,
  [PRetValue] DECIMAL(19,4) NULL,
  [TransferOut] DECIMAL(19,4) NULL,
  [TransferIn] DECIMAL(19,4) NULL,
  [OtherIn] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [SalesValue] DECIMAL(19,4) NULL,
  [SalesRet] DECIMAL(19,4) NULL,
  [SalesRetValue] DECIMAL(19,4) NULL,
  [OtherOut] DECIMAL(19,4) NULL,
  [BalQty] DECIMAL(19,4) NULL,
  [BalQtyValu] DECIMAL(19,4) NULL,
  [MRP_SPL] DECIMAL(19,4) NULL,
  Lines INT NOT NULL);
GO
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseInvoiceWiseDetailedReport_Agg' AND object_id = OBJECT_ID('rcq.PurchaseInvoiceWiseDetailedReport_Agg'))
  CREATE CLUSTERED INDEX IX_PurchaseInvoiceWiseDetailedReport_Agg ON rcq.PurchaseInvoiceWiseDetailedReport_Agg(Dim, Dt, Member);
GO

/* ---------- refresh: month by month, delete + insert, one transaction per month ---------- */
IF OBJECT_ID('rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh', 'P') IS NOT NULL DROP PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh;
GO
CREATE PROCEDURE rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh @From DATE = NULL, @To DATE = NULL, @Days INT = 3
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
  [Piid] NVARCHAR(400) NULL,
  [InvoiceNo] NVARCHAR(400) NULL,
  [EntryDate] NVARCHAR(40) NULL,
  [InvoiceDate] NVARCHAR(400) NULL,
  [vend_uid] NVARCHAR(400) NULL,
  [Vend_name] NVARCHAR(400) NULL,
  [City] NVARCHAR(400) NULL,
  [Itemcode] NVARCHAR(400) NULL,
  [CatName] NVARCHAR(400) NULL,
  [Department] NVARCHAR(400) NULL,
  [Size] NVARCHAR(400) NULL,
  [PurQty] DECIMAL(19,4) NULL,
  [PurValue] DECIMAL(19,4) NULL,
  [PurRetQty] DECIMAL(19,4) NULL,
  [PRetValue] DECIMAL(19,4) NULL,
  [TransferOut] DECIMAL(19,4) NULL,
  [TransferIn] DECIMAL(19,4) NULL,
  [OtherIn] DECIMAL(19,4) NULL,
  [OtherOut] DECIMAL(19,4) NULL,
  [SalesQty] DECIMAL(19,4) NULL,
  [SalesValue] DECIMAL(19,4) NULL,
  [SalesRet] DECIMAL(19,4) NULL,
  [SalesRetValue] DECIMAL(19,4) NULL,
  [BalQty] DECIMAL(19,4) NULL,
  [BalQtyValu] DECIMAL(19,4) NULL,
  [s_mrp] NVARCHAR(400) NULL,
  [DRate] NVARCHAR(400) NULL,
  [MRP_SPL] DECIMAL(19,4) NULL,
  [Age] NVARCHAR(400) NULL);
SET @d1 = @From;
BEGIN TRY
WHILE @d1 <= @To
BEGIN
  SET @d2 = DATEADD(DAY, -1, DATEADD(MONTH, 1, DATEADD(DAY, 1 - DAY(@d1), @d1)));
  IF @d2 > @To SET @d2 = @To;
  SET @f = @d1; SET @t = @d2;
  TRUNCATE TABLE #raw;
  INSERT INTO #raw EXEC rcq.usp_PurchaseInvoiceWiseDetailedReport_DataSet1 @FromDate = @f, @ToDate = @t;
  BEGIN TRAN;
    DELETE FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.PurchaseInvoiceWiseDetailedReport_Fact([Branchid], [Piid], [InvoiceNo], [EntryDate], [InvoiceDate], [vend_uid], [Vend_name], [City], [Itemcode], [CatName], [Department], [Size], [PurQty], [PurValue], [PurRetQty], [PRetValue], [TransferOut], [TransferIn], [OtherIn], [OtherOut], [SalesQty], [SalesValue], [SalesRet], [SalesRetValue], [BalQty], [BalQtyValu], [s_mrp], [DRate], [MRP_SPL], [Age], Dt)
    SELECT [Branchid], [Piid], [InvoiceNo], [EntryDate], [InvoiceDate], [vend_uid], [Vend_name], [City], [Itemcode], [CatName], [Department], [Size], [PurQty], [PurValue], [PurRetQty], [PRetValue], [TransferOut], [TransferIn], [OtherIn], [OtherOut], [SalesQty], [SalesValue], [SalesRet], [SalesRetValue], [BalQty], [BalQtyValu], [s_mrp], [DRate], [MRP_SPL], [Age], CASE WHEN ISNUMERIC([EntryDate]) = 1 AND LEN([EntryDate]) = 8 AND LEFT([EntryDate], 2) IN ('19', '20') THEN CONVERT(DATE, [EntryDate], 112) WHEN ISNUMERIC([EntryDate]) = 1 AND ISDATE(CAST((CAST([EntryDate] AS INT) / 416 + 1950) * 10000 + ((CAST([EntryDate] AS INT) % 416) / 32) * 100 + CAST([EntryDate] AS INT) % 32 AS CHAR(8))) = 1 THEN CONVERT(DATE, CAST((CAST([EntryDate] AS INT) / 416 + 1950) * 10000 + ((CAST([EntryDate] AS INT) % 416) / 32) * 100 + CAST([EntryDate] AS INT) % 32 AS CHAR(8)), 112) WHEN ISNUMERIC([EntryDate]) = 1 THEN NULL ELSE CONVERT(DATE, [EntryDate]) END FROM #raw;
    SET @rows = @rows + @@ROWCOUNT;
    DELETE FROM rcq.PurchaseInvoiceWiseDetailedReport_Agg WHERE Dt BETWEEN @d1 AND @d2;
    INSERT INTO rcq.PurchaseInvoiceWiseDetailedReport_Agg(Dt, Dim, Member, Sub, [PurQty], [PurValue], [PurRetQty], [PRetValue], [TransferOut], [TransferIn], [OtherIn], [SalesQty], [SalesValue], [SalesRet], [SalesRetValue], [OtherOut], [BalQty], [BalQtyValu], [MRP_SPL], Lines)
    SELECT Dt, N'_ALL', ISNULL(CAST(N'All' AS NVARCHAR(400)), N'NA'), N'', SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt
    UNION ALL
    SELECT Dt, N'Branchid', ISNULL(CAST([Branchid] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Branchid], ISNULL(CAST([City] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'City', ISNULL(CAST([City] AS NVARCHAR(400)), N'NA'), N'', SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [City]
    UNION ALL
    SELECT Dt, N'Vend_name', ISNULL(CAST([Vend_name] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [Vend_name], ISNULL(CAST([City] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'EntryDate', ISNULL(CAST([EntryDate] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [EntryDate], ISNULL(CAST([City] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'InvoiceNo', ISNULL(CAST([InvoiceNo] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [InvoiceNo], ISNULL(CAST([City] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'InvoiceDate', ISNULL(CAST([InvoiceDate] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [InvoiceDate], ISNULL(CAST([City] AS NVARCHAR(400)), N'')
    UNION ALL
    SELECT Dt, N'CatName', ISNULL(CAST([CatName] AS NVARCHAR(400)), N'NA'), ISNULL(CAST([City] AS NVARCHAR(400)), N''), SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*)
      FROM rcq.PurchaseInvoiceWiseDetailedReport_Fact WHERE Dt BETWEEN @d1 AND @d2 GROUP BY Dt, [CatName], ISNULL(CAST([City] AS NVARCHAR(400)), N'');
    SET @agg = @agg + @@ROWCOUNT;
  COMMIT;
  SET @d1 = DATEADD(DAY, 1, @d2);
END
INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status) VALUES(N'PurchaseInvoiceWiseDetailedReport', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'OK');
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT INTO rcq.RefreshLog(Report, FromDate, ToDate, FactRows, AggRows, Ms, Status, Message) VALUES(N'PurchaseInvoiceWiseDetailedReport', @From, @To, @rows, @agg, DATEDIFF(MILLISECOND, @t0, GETDATE()), N'FAILED', LEFT(ERROR_MESSAGE(), 400));
  DECLARE @msg NVARCHAR(400); SET @msg = ERROR_MESSAGE(); RAISERROR(@msg, 16, 1);
END CATCH
END
GO

/* ---------- instant results: totals + the report's own ratios for any dimension ---------- */
IF OBJECT_ID('rcq.fn_PurchaseInvoiceWiseDetailedReport_By', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_PurchaseInvoiceWiseDetailedReport_By;
GO
CREATE FUNCTION rcq.fn_PurchaseInvoiceWiseDetailedReport_By(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, CAST(SUM([PurQty]) AS DECIMAL(19,4)) AS [PurQty], CAST(SUM([PurValue]) AS DECIMAL(19,4)) AS [PurValue], CAST(SUM([PurRetQty]) AS DECIMAL(19,4)) AS [PurRetQty], CAST(SUM([PRetValue]) AS DECIMAL(19,4)) AS [PRetValue], CAST(SUM([TransferOut]) AS DECIMAL(19,4)) AS [TransferOut], CAST(SUM([TransferIn]) AS DECIMAL(19,4)) AS [TransferIn], CAST(SUM([OtherIn]) AS DECIMAL(19,4)) AS [OtherIn], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([SalesValue]) AS DECIMAL(19,4)) AS [SalesValue], CAST(SUM([SalesRet]) AS DECIMAL(19,4)) AS [SalesRet], CAST(SUM([SalesRetValue]) AS DECIMAL(19,4)) AS [SalesRetValue], CAST(SUM([OtherOut]) AS DECIMAL(19,4)) AS [OtherOut], CAST(SUM([BalQty]) AS DECIMAL(19,4)) AS [BalQty], CAST(SUM([BalQtyValu]) AS DECIMAL(19,4)) AS [BalQtyValu], CAST(SUM([MRP_SPL]) AS DECIMAL(19,4)) AS [MRP_SPL], SUM(Lines) AS Lines,
       SUM([PurValue])/ NULLIF(SUM([PurQty]), 0) AS [Ratio1]
  FROM rcq.PurchaseInvoiceWiseDetailedReport_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member;
GO
IF OBJECT_ID('rcq.fn_PurchaseInvoiceWiseDetailedReport_BySub', 'IF') IS NOT NULL DROP FUNCTION rcq.fn_PurchaseInvoiceWiseDetailedReport_BySub;
GO
CREATE FUNCTION rcq.fn_PurchaseInvoiceWiseDetailedReport_BySub(@Dim NVARCHAR(40), @From DATE, @To DATE) RETURNS TABLE AS RETURN
SELECT Member, Sub, CAST(SUM([PurQty]) AS DECIMAL(19,4)) AS [PurQty], CAST(SUM([PurValue]) AS DECIMAL(19,4)) AS [PurValue], CAST(SUM([PurRetQty]) AS DECIMAL(19,4)) AS [PurRetQty], CAST(SUM([PRetValue]) AS DECIMAL(19,4)) AS [PRetValue], CAST(SUM([TransferOut]) AS DECIMAL(19,4)) AS [TransferOut], CAST(SUM([TransferIn]) AS DECIMAL(19,4)) AS [TransferIn], CAST(SUM([OtherIn]) AS DECIMAL(19,4)) AS [OtherIn], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([SalesValue]) AS DECIMAL(19,4)) AS [SalesValue], CAST(SUM([SalesRet]) AS DECIMAL(19,4)) AS [SalesRet], CAST(SUM([SalesRetValue]) AS DECIMAL(19,4)) AS [SalesRetValue], CAST(SUM([OtherOut]) AS DECIMAL(19,4)) AS [OtherOut], CAST(SUM([BalQty]) AS DECIMAL(19,4)) AS [BalQty], CAST(SUM([BalQtyValu]) AS DECIMAL(19,4)) AS [BalQtyValu], CAST(SUM([MRP_SPL]) AS DECIMAL(19,4)) AS [MRP_SPL], SUM(Lines) AS Lines,
       SUM([PurValue])/ NULLIF(SUM([PurQty]), 0) AS [Ratio1]
  FROM rcq.PurchaseInvoiceWiseDetailedReport_Agg WHERE Dim = @Dim AND Dt BETWEEN @From AND @To GROUP BY Member, Sub;
GO

/* ---------- read access for the dashboard login ---------- */
IF DATABASE_PRINCIPAL_ID('cliq_reader') IS NOT NULL
BEGIN
  GRANT SELECT ON SCHEMA::rcq TO cliq_reader;
  GRANT EXECUTE ON SCHEMA::rcq TO cliq_reader;
END
GO
/* First load (example: this financial year), then the job keeps it current:
   EXEC rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh @From = '2026-04-01';
   Examples:  SELECT * FROM rcq.fn_PurchaseInvoiceWiseDetailedReport_By(N'Branchid', '2026-10-01', '2026-10-31') ORDER BY [PurQty] DESC;
              SELECT * FROM rcq.fn_PurchaseInvoiceWiseDetailedReport_By(N'_ALL', '2026-10-01', '2026-10-31');   -- headline totals */

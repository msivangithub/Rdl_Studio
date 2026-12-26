/* PurchaseInvoiceWiseDetailedReport — section "d-InvoiceDate" exactly as the app runs it (live mode).
   Change the values below, run in SSMS on the ERP database, and compare with the screen / SSRS. */
SET NOCOUNT ON;
DECLARE @FromDate DATETIME = '2026-11-26';   -- From Date
DECLARE @ToDate DATETIME = '2026-12-25';   -- To Date
DECLARE @VendorList NVARCHAR(MAX) = N'All';   -- Select Supplier
DECLARE @Branch NVARCHAR(MAX) = N'All';   -- Select Branch
DECLARE @__cmd NVARCHAR(MAX) = N'DECLARE @intFromDate INT, @intToDate INT, @StrVend NVARCHAR(MAX)

SELECT @intFromDate = dbo.englishHBS(CONVERT(VARCHAR, @FromDate, 105)), 
       @intToDate = dbo.englishHBS(CONVERT(VARCHAR, @ToDate, 105))

IF EXISTS(SELECT 1 FROM Dbo.fnSplit((@VendorList), '','') WHERE Item = ''All'') 
    SET @StrVend = NULL
ELSE 
    SET @StrVend = @VendorList

-- Get database collation
DECLARE @collation NVARCHAR(100) = CAST(DATABASEPROPERTYEX(DB_NAME(), ''Collation'') AS NVARCHAR(100))

-- Create temp tables with explicit collation
CREATE TABLE #Vendors (
    VendorID NVARCHAR(100) COLLATE DATABASE_DEFAULT PRIMARY KEY
)

IF @StrVend IS NOT NULL
BEGIN
    INSERT INTO #Vendors (VendorID)
    SELECT Item  
    FROM Dbo.fnSplit((@VendorList), '','')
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
  AND (@Branch = N''All'' OR CAST(BranchID AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, '','')))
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
    WHERE tranno <> '''' 
      AND Inv_Status = ''S'' 
      AND Transtype IN (''PI'', ''MR'', ''IAPO'')
    
    UNION ALL
    
    SELECT tranno, itemcode, qty, Line_Total/Qty [Rate] , Line_Total
    FROM BR_InvTransaction WITH(NOLOCK)
    WHERE tranno <> '''' 
      AND Inv_Status = ''S'' 
      AND (tranno LIKE ''PI%'' OR tranno LIKE ''MR%'' OR Tranno LIKE ''IAPO%'')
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
WHERE tranno <> '''' 
  AND Inv_Status = ''S'' 
  AND Transtype IN (''PIR'', ''AGRC'')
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
WHERE Status IN (''S'', ''T'')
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
WHERE Status = ''S''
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
WHERE docStatus = ''S''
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
WHERE docStatus = ''S''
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
WHERE tranno <> '''' 
  AND Inv_Status = ''S'' 
  AND Transtype IN (''POS'', ''SI'')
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
WHERE tranno <> '''' 
  AND Inv_Status = ''S'' 
  AND Transtype IN (''WSRV'', ''SRV'')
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
DROP TABLE #BaseData';
CREATE TABLE #raw ([Branchid] NVARCHAR(4000) NULL, [Piid] NVARCHAR(4000) NULL, [InvoiceNo] NVARCHAR(4000) NULL, [EntryDate] NVARCHAR(4000) NULL, [InvoiceDate] NVARCHAR(4000) NULL, [vend_uid] NVARCHAR(4000) NULL, [Vend_name] NVARCHAR(4000) NULL, [City] NVARCHAR(4000) NULL, [Itemcode] NVARCHAR(4000) NULL, [CatName] NVARCHAR(4000) NULL, [Department] NVARCHAR(4000) NULL, [Size] NVARCHAR(4000) NULL, [PurQty] DECIMAL(19,4) NULL, [PurValue] DECIMAL(19,4) NULL, [PurRetQty] DECIMAL(19,4) NULL, [PRetValue] DECIMAL(19,4) NULL, [TransferOut] DECIMAL(19,4) NULL, [TransferIn] DECIMAL(19,4) NULL, [OtherIn] DECIMAL(19,4) NULL, [OtherOut] DECIMAL(19,4) NULL, [SalesQty] DECIMAL(19,4) NULL, [SalesValue] DECIMAL(19,4) NULL, [SalesRet] DECIMAL(19,4) NULL, [SalesRetValue] DECIMAL(19,4) NULL, [BalQty] DECIMAL(19,4) NULL, [BalQtyValu] DECIMAL(19,4) NULL, [s_mrp] NVARCHAR(4000) NULL, [DRate] NVARCHAR(4000) NULL, [MRP_SPL] DECIMAL(19,4) NULL, [Age] NVARCHAR(4000) NULL);
INSERT INTO #raw EXEC sp_executesql @__cmd, N'@FromDate DATETIME, @ToDate DATETIME, @VendorList NVARCHAR(MAX), @Branch NVARCHAR(MAX)', @FromDate = @FromDate, @ToDate = @ToDate, @VendorList = @VendorList, @Branch = @Branch;
SELECT ISNULL(CAST([InvoiceDate] AS NVARCHAR(4000)), N'NA') AS Member, CAST(SUM([PurQty]) AS DECIMAL(19,4)) AS [PurQty], CAST(SUM([PurValue]) AS DECIMAL(19,4)) AS [PurValue], CAST(SUM([PurRetQty]) AS DECIMAL(19,4)) AS [PurRetQty], CAST(SUM([PRetValue]) AS DECIMAL(19,4)) AS [PRetValue], CAST(SUM([TransferOut]) AS DECIMAL(19,4)) AS [TransferOut], CAST(SUM([TransferIn]) AS DECIMAL(19,4)) AS [TransferIn], CAST(SUM([OtherIn]) AS DECIMAL(19,4)) AS [OtherIn], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([SalesValue]) AS DECIMAL(19,4)) AS [SalesValue], CAST(SUM([SalesRet]) AS DECIMAL(19,4)) AS [SalesRet], CAST(SUM([SalesRetValue]) AS DECIMAL(19,4)) AS [SalesRetValue], CAST(SUM([OtherOut]) AS DECIMAL(19,4)) AS [OtherOut], CAST(SUM([BalQty]) AS DECIMAL(19,4)) AS [BalQty], CAST(SUM([BalQtyValu]) AS DECIMAL(19,4)) AS [BalQtyValu], CAST(SUM([MRP_SPL]) AS DECIMAL(19,4)) AS [MRP_SPL], COUNT(*) AS Lines, SUM([PurValue])/ NULLIF(SUM([PurQty]), 0) AS [Ratio1] FROM #raw GROUP BY [InvoiceDate];
SELECT ISNULL(CAST([InvoiceDate] AS NVARCHAR(4000)), N'NA') AS Member, ISNULL(CAST([City] AS NVARCHAR(4000)), N'NA') AS Sub, CAST(SUM([PurQty]) AS DECIMAL(19,4)) AS [PurQty], CAST(SUM([PurValue]) AS DECIMAL(19,4)) AS [PurValue], CAST(SUM([PurRetQty]) AS DECIMAL(19,4)) AS [PurRetQty], CAST(SUM([PRetValue]) AS DECIMAL(19,4)) AS [PRetValue], CAST(SUM([TransferOut]) AS DECIMAL(19,4)) AS [TransferOut], CAST(SUM([TransferIn]) AS DECIMAL(19,4)) AS [TransferIn], CAST(SUM([OtherIn]) AS DECIMAL(19,4)) AS [OtherIn], CAST(SUM([SalesQty]) AS DECIMAL(19,4)) AS [SalesQty], CAST(SUM([SalesValue]) AS DECIMAL(19,4)) AS [SalesValue], CAST(SUM([SalesRet]) AS DECIMAL(19,4)) AS [SalesRet], CAST(SUM([SalesRetValue]) AS DECIMAL(19,4)) AS [SalesRetValue], CAST(SUM([OtherOut]) AS DECIMAL(19,4)) AS [OtherOut], CAST(SUM([BalQty]) AS DECIMAL(19,4)) AS [BalQty], CAST(SUM([BalQtyValu]) AS DECIMAL(19,4)) AS [BalQtyValu], CAST(SUM([MRP_SPL]) AS DECIMAL(19,4)) AS [MRP_SPL], COUNT(*) AS Lines, SUM([PurValue])/ NULLIF(SUM([PurQty]), 0) AS [Ratio1] FROM #raw GROUP BY [InvoiceDate], [City];
DROP TABLE #raw;

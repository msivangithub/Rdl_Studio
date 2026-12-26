/* PurchaseInvoiceWiseDetailedReport — every dimension must add up to the headline totals (same filters). PASS / CHECK per dimension. */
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
DECLARE @tot TABLE ([PurQty] DECIMAL(19,4), [PurValue] DECIMAL(19,4), [PurRetQty] DECIMAL(19,4), [PRetValue] DECIMAL(19,4), [TransferOut] DECIMAL(19,4), [TransferIn] DECIMAL(19,4), [OtherIn] DECIMAL(19,4), [SalesQty] DECIMAL(19,4), [SalesValue] DECIMAL(19,4), [SalesRet] DECIMAL(19,4), [SalesRetValue] DECIMAL(19,4), [OtherOut] DECIMAL(19,4), [BalQty] DECIMAL(19,4), [BalQtyValu] DECIMAL(19,4), [MRP_SPL] DECIMAL(19,4), Lines INT);
INSERT INTO @tot SELECT SUM([PurQty]), SUM([PurValue]), SUM([PurRetQty]), SUM([PRetValue]), SUM([TransferOut]), SUM([TransferIn]), SUM([OtherIn]), SUM([SalesQty]), SUM([SalesValue]), SUM([SalesRet]), SUM([SalesRetValue]), SUM([OtherOut]), SUM([BalQty]), SUM([BalQtyValu]), SUM([MRP_SPL]), COUNT(*) FROM #raw;
SELECT N'Branchid' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [Branchid]) x) g CROSS JOIN @tot t;
SELECT N'City' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [City]) x) g CROSS JOIN @tot t;
SELECT N'Vend_name' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [Vend_name]) x) g CROSS JOIN @tot t;
SELECT N'EntryDate' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [EntryDate]) x) g CROSS JOIN @tot t;
SELECT N'InvoiceNo' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [InvoiceNo]) x) g CROSS JOIN @tot t;
SELECT N'InvoiceDate' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [InvoiceDate]) x) g CROSS JOIN @tot t;
SELECT N'CatName' AS Dimension, CASE WHEN ABS(ISNULL(g.[PurQty],0) - ISNULL(t.[PurQty],0)) < 0.01 AND ABS(ISNULL(g.[PurValue],0) - ISNULL(t.[PurValue],0)) < 0.01 AND ABS(ISNULL(g.[PurRetQty],0) - ISNULL(t.[PurRetQty],0)) < 0.01 AND ABS(ISNULL(g.[PRetValue],0) - ISNULL(t.[PRetValue],0)) < 0.01 AND ABS(ISNULL(g.[TransferOut],0) - ISNULL(t.[TransferOut],0)) < 0.01 AND ABS(ISNULL(g.[TransferIn],0) - ISNULL(t.[TransferIn],0)) < 0.01 AND ABS(ISNULL(g.[OtherIn],0) - ISNULL(t.[OtherIn],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[SalesValue],0) - ISNULL(t.[SalesValue],0)) < 0.01 AND ABS(ISNULL(g.[SalesRet],0) - ISNULL(t.[SalesRet],0)) < 0.01 AND ABS(ISNULL(g.[SalesRetValue],0) - ISNULL(t.[SalesRetValue],0)) < 0.01 AND ABS(ISNULL(g.[OtherOut],0) - ISNULL(t.[OtherOut],0)) < 0.01 AND ABS(ISNULL(g.[BalQty],0) - ISNULL(t.[BalQty],0)) < 0.01 AND ABS(ISNULL(g.[BalQtyValu],0) - ISNULL(t.[BalQtyValu],0)) < 0.01 AND ABS(ISNULL(g.[MRP_SPL],0) - ISNULL(t.[MRP_SPL],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[PurQty] AS [sum_PurQty], t.[PurQty] AS [total_PurQty], g.[PurValue] AS [sum_PurValue], t.[PurValue] AS [total_PurValue], g.[PurRetQty] AS [sum_PurRetQty], t.[PurRetQty] AS [total_PurRetQty], g.[PRetValue] AS [sum_PRetValue], t.[PRetValue] AS [total_PRetValue], g.[TransferOut] AS [sum_TransferOut], t.[TransferOut] AS [total_TransferOut], g.[TransferIn] AS [sum_TransferIn], t.[TransferIn] AS [total_TransferIn], g.[OtherIn] AS [sum_OtherIn], t.[OtherIn] AS [total_OtherIn], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[SalesValue] AS [sum_SalesValue], t.[SalesValue] AS [total_SalesValue], g.[SalesRet] AS [sum_SalesRet], t.[SalesRet] AS [total_SalesRet], g.[SalesRetValue] AS [sum_SalesRetValue], t.[SalesRetValue] AS [total_SalesRetValue], g.[OtherOut] AS [sum_OtherOut], t.[OtherOut] AS [total_OtherOut], g.[BalQty] AS [sum_BalQty], t.[BalQty] AS [total_BalQty], g.[BalQtyValu] AS [sum_BalQtyValu], t.[BalQtyValu] AS [total_BalQtyValu], g.[MRP_SPL] AS [sum_MRP_SPL], t.[MRP_SPL] AS [total_MRP_SPL], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], SUM(Lines) AS Lines FROM (SELECT SUM([PurQty]) AS [PurQty], SUM([PurValue]) AS [PurValue], SUM([PurRetQty]) AS [PurRetQty], SUM([PRetValue]) AS [PRetValue], SUM([TransferOut]) AS [TransferOut], SUM([TransferIn]) AS [TransferIn], SUM([OtherIn]) AS [OtherIn], SUM([SalesQty]) AS [SalesQty], SUM([SalesValue]) AS [SalesValue], SUM([SalesRet]) AS [SalesRet], SUM([SalesRetValue]) AS [SalesRetValue], SUM([OtherOut]) AS [OtherOut], SUM([BalQty]) AS [BalQty], SUM([BalQtyValu]) AS [BalQtyValu], SUM([MRP_SPL]) AS [MRP_SPL], COUNT(*) AS Lines FROM #raw GROUP BY [CatName]) x) g CROSS JOIN @tot t;
DROP TABLE #raw;

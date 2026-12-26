# PurchaseInvoiceWiseDetailedReport.rdl — analysis (CLIQinteliQ RDL Studio)

Datasets 6 · parameters 10 · tables/matrices 1 · charts 0 · expressions 43

## Security findings
- **[high] Data source DataSource1 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[high] Data source DataSource2 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[low] Dataset DataSet1 reads WITH (NOLOCK)** — Fine for dashboards; totals can move while invoices are being saved. The validation script compares closed periods only.
- **[low] Dataset DataSet1 uses IN (@param)** — Rewritten in the procedure to accept All or a comma list through dbo.fnSplit.
- **[high] Dataset DSET_ERP returns SqlPwd, ClientPwd, ProductKey to the report** — Secrets travel to every viewer of the report. Select only the columns the report needs.
- **[high] Dataset DSET_ERPFIRM returns SqlPwd, ClientPwd, ProductKey to the report** — Secrets travel to every viewer of the report. Select only the columns the report needs.

## Data sources (passwords masked)
- DataSource1: `="Data Source=" & Parameters!Host.Value & ";User Id=" & Parameters!SqlU.Value & ";Password=***" & Parameters!SqlP.Value`
- DS_ERP: `Data Source=120.138.9.33,58842;Initial Catalog=ERP`
- DataSource2: `="Data Source=" & Parameters!Host.Value & ";Initial Catalog=" & Parameters!SqlDb.Value & ";User Id=" & Parameters!SqlU.Value & ";Password=***" & Parameters!SqlP.Value`

## Parameters
| Name | Type | Multi | Visibility | Blank / null | Default | List from |
|---|---|---|---|---|---|---|
| UserLogin | String |  | hidden |  | =User!UserID |  |
| TradeName | String |  | hidden |  | all/first of DSET_ERP.TradeName | DSET_ERP |
| Host | String |  | hidden |  | all/first of DSET_ERPFIRM.Servername | DSET_ERPFIRM |
| SqlU | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlUser | DSET_ERPFIRM |
| SqlP | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlPwd | DSET_ERPFIRM |
| SqlDb | String |  | hidden |  | all/first of DSET_ERPFIRM.Db | DSET_ERPFIRM |
| FromDate | DateTime |  | visible |  |  |  |
| ToDate | DateTime |  | visible |  |  |  |
| VendorList | String | yes | visible |  | All | DataSet2 |
| Branch | String | yes | visible |  | all/first of DataSet4.Id | DataSet4 |

## Datasets
### DataSet1
Source DataSource2 · tables BR_InvTransaction, BranchMaster, BranchStock, GlobalAddressBook, Mya_ClosingStock, Mya_GlobalInv, Mya_GlobalinvTransaction, Mya_Globalinvtransaction, Mya_ItemDetails, Mya_PurchaseInvDetails, T_BranchStkTransfer, T_ExcessStock, T_ShortageStock, VendorMaster, city · functions Dbo.fnSplit, dbo.converthbsdate, dbo.englishHBS · parameters FromDate, ToDate, VendorList, Branch
Fields: Branchid, Piid, InvoiceNo, EntryDate, InvoiceDate, vend_uid, Vend_name, City, Itemcode, CatName, Department, Size, PurQty, PurValue, PurRetQty, PRetValue, TransferOut, TransferIn, OtherIn, OtherOut, SalesQty, SalesValue, SalesRet, SalesRetValue, BalQty, BalQtyValu, s_mrp, DRate, MRP_SPL, Age, Rate, Proft
```sql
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
  AND BranchID IN (@Branch)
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
```

### DataSet2
Source DataSource2 · tables Vendormaster · functions — · parameters —
Fields: Sl, vend_uid, Vend_Name
```sql
select '1' Sl,'All' [vend_uid],'1All' [Vend_Name]
Union all
select Row_number() over (Order by Vend_uid) Sl,  vend_uid,Vend_Name
from Vendormaster where Status_Id='s' 
order by vend_name
```

### DataSet3 (infrastructure — not converted)
Source DataSource1 · tables master_files · functions — · parameters —
Fields: DATABASE_NAME
```sql
select DATABASE_NAME = db_name(s_mf.database_id)
from sys.master_files s_mf
where
    s_mf.state = 0 -- ONLINE
    and has_dbaccess(db_name(s_mf.database_id)) = 1
    and db_name(s_mf.database_id) NOT IN ('master', 'tempdb', 'model', 'msdb')
    and db_name(s_mf.database_id) not like 'ReportServer%'
group by s_mf.database_id
order by 1;
```

### DSET_ERP (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin
```

### DataSet4
Source DataSource2 · tables BranchMaster · functions — · parameters —
Fields: Id, Branchid
```sql
Select Id , Branchid
From BranchMaster Where Status='S'
```

### DSET_ERPFIRM (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin, TradeName
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin  And  TradeName = @TradeName
```

## Layout
- Tablix1 (DataSet1): groups =Fields!Branchid.Value › =Fields!City.Value › =Fields!Vend_name.Value › =Fields!EntryDate.Value › =Fields!InvoiceNo.Value › =Fields!InvoiceDate.Value › =Fields!CatName.Value

## Formulas
| Uses | Name | Expression | SQL |
|---|---|---|---|
| 4 |  | `=Fields!City.Value` | `[City]` |
| 3 |  | `=Fields!Vend_name.Value` | `[Vend_name]` |
| 3 |  | `=Fields!CatName.Value` | `[CatName]` |
| 3 |  | `=Sum(Fields!PurQty.Value)` | `SUM([PurQty])` |
| 3 |  | `=Sum(Fields!PurValue.Value)` | `SUM([PurValue])` |
| 3 |  | `=Sum(Fields!PurRetQty.Value)` | `SUM([PurRetQty])` |
| 3 |  | `=Sum(Fields!PRetValue.Value)` | `SUM([PRetValue])` |
| 3 |  | `=Sum(Fields!PurQty.Value)-Sum(Fields!PurRetQty.Value)` | `SUM([PurQty])-SUM([PurRetQty])` |
| 3 |  | `=Sum(Fields!PurValue.Value)-Sum(Fields!PRetValue.Value)` | `SUM([PurValue])-SUM([PRetValue])` |
| 3 |  | `=Sum(Fields!TransferOut.Value)` | `SUM([TransferOut])` |
| 3 |  | `=Sum(Fields!TransferIn.Value)` | `SUM([TransferIn])` |
| 3 |  | `=Sum(Fields!OtherIn.Value)` | `SUM([OtherIn])` |
| 3 |  | `=Sum(Fields!SalesQty.Value)` | `SUM([SalesQty])` |
| 3 |  | `=Sum(Fields!SalesValue.Value)` | `SUM([SalesValue])` |
| 3 |  | `=Sum(Fields!SalesRet.Value)` | `SUM([SalesRet])` |
| 3 |  | `=Sum(Fields!SalesRetValue.Value)` | `SUM([SalesRetValue])` |
| 3 |  | `=Sum(Fields!OtherOut.Value)` | `SUM([OtherOut])` |
| 3 |  | `=Sum(Fields!BalQty.Value)` | `SUM([BalQty])` |
| 3 |  | `=Sum(Fields!BalQtyValu.Value)` | `SUM([BalQtyValu])` |
| 3 |  | `=Sum(Fields!Proft.Value)` | `SUM([Proft])` |
| 3 |  | `=Fields!Branchid.Value` | `[Branchid]` |
| 3 |  | `=Fields!EntryDate.Value` | `[EntryDate]` |
| 3 |  | `=Fields!InvoiceNo.Value` | `[InvoiceNo]` |
| 2 |  | `=Parameters!UserLogin.Value` | `—` |
| 2 |  | `=Fields!InvoiceDate.Value` | `[InvoiceDate]` |
| 1 |  | `=Parameters!FromDate.Value` | `—` |
| 1 |  | `=Parameters!ToDate.Value` | `—` |
| 1 |  | `=Parameters!VendorList.Value` | `—` |
| 1 |  | `=Parameters!Branch.Value` | `—` |
| 1 |  | `=(Fields!PurValue.Value)/(Fields!PurQty.Value)` | `([PurValue])/([PurQty])` |
| 1 |  | `=((Fields!SalesValue.Value-Fields!SalesRetValue.Value) - (Fields!SalesQty.Value*Fields!DRate.Value))` | `(([SalesValue]-[SalesRetValue]) - ([SalesQty]*[DRate]))` |
| 1 |  | `=Parameters!TradeName.Value` | `—` |
| 1 |  | `=Fields!Piid.Value` | `[Piid]` |
| 1 |  | `=Fields!Size.Value` | `[Size]` |
| 1 |  | `=Max(Fields!Age.Value)` | `MAX([Age])` |
| 1 |  | `=Fields!Department.Value` | `[Department]` |
| 1 |  | `=Sum(Fields!PurValue.Value)/Sum(Fields!PurQty.Value)` | `SUM([PurValue])/ NULLIF(SUM([PurQty]), 0)` |
| 1 |  | `=Sum(Fields!MRP_SPL.Value)` | `SUM([MRP_SPL])` |
| 1 |  | `=(Sum(Fields!SalesQty.Value)-Sum(Fields!SalesRet.Value))/(Sum(Fields!PurQty.Value)-Sum(Fields!PurRetQty.Value))` | `(SUM([SalesQty])-SUM([SalesRet]))/(SUM([PurQty])-SUM([PurRetQty]))` |
| 1 |  | `=Format(Fields!InvoiceDate.Value,"dd-MM-yyyy")` | `—` |
| 1 |  | `=Parameters!TradeName.Value+" PurchaseInvoiceReport From "+format(Parameters!FromDate.Value,"dd-MM-yyyy")+" ToDate "+format(Parameters!ToDate.Value,"dd-MM-yyyy")` | `—` |
| 1 |  | `=Globals!ExecutionTime` | `—` |
| 1 |  | `=User!UserID` | `—` |
# SupplierStockMovementDetailed.rdl — analysis (CLIQinteliQ RDL Studio)

Datasets 7 · parameters 13 · tables/matrices 1 · charts 0 · expressions 49

## Security findings
- **[high] Data source DataSource1 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[high] Data source DataSource2 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[low] Dataset DataSet1 reads WITH (NOLOCK)** — Fine for dashboards; totals can move while invoices are being saved. The validation script compares closed periods only.
- **[low] Dataset DataSet5 uses IN (@param)** — Rewritten in the procedure to accept All or a comma list through dbo.fnSplit.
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
| TradeName | String |  | visible |  | all/first of DSET_ERP.TradeName | DSET_ERP |
| Host | String |  | hidden |  | all/first of DSET_ERPFIRM.Servername | DSET_ERPFIRM |
| SqlU | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlUser | DSET_ERPFIRM |
| SqlP | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlPwd | DSET_ERPFIRM |
| SqlDb | String |  | hidden |  | all/first of DSET_ERPFIRM.Db | DSET_ERPFIRM |
| FromDate | DateTime |  | hidden |  | =Today() |  |
| ToDate | DateTime |  | hidden |  | =Today() |  |
| Supplier | String | yes | visible |  | All | DataSet4 |
| Groupwise | String | yes | visible |  |  | static |
| Bill | String | yes | visible |  | all/first of DataSet5.ID | DataSet5 |
| Branch | String | yes | visible |  | all/first of DataSet2.SiteCode | DataSet2 |
| ColList | String | yes | visible |  | OP_QTY, REC_QTY, EXP_QTY, RET_QTY, BR_QTY, POS_QTY, POS_RT_QTY, EST_QTY, STS_QTY, BAL_QTY | DataSet3 |

## Datasets
### DataSet1
Source DataSource2 · tables BRANCHMASTER, Mya_ClosingStock, Mya_Globalinv, Mya_ItemDetails, Mya_ItemPriceList · functions dbo.converthbsdate, dbo.englishHBS, dbo.fnSplit · parameters Groupwise, Supplier, Bill, Branch, FromDate, ToDate
Fields: Branchid, itemcode, PartyName, Type, MNID, OPQTY, RECQTY, RECVALUE, OPVALUE, RECMRPVALUE, OPMRPVALUE, EXPQTY, RETURNQTY, EXPVALUE, RETURNVALUE, EXPMRPVALUE, RETURNMRPVALUE, BRANCHRETQTY, BRANCHRETVALUE, BRANCHRETMRPVALUE, POSQTY, POSVALUE, POSMRPVALUE, POSRETQTY, POSRETVALUE, POSRETMRPVALUE, EXCESSQTY, EXCESSVALUE, EXCESSMRPVALUE, SHORTQTY, SHORTVALUE, SHORTMRPVALUE, BALQTY, BALVALUE, BALMRPVALUE, customeArticle, Refno, EntryDate, Age
```sql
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
```

### DataSet2
Source DataSource2 · tables Branchmaster · functions — · parameters —
Fields: SiteCode, SiteName
```sql
Select Id [SiteCode],(Case When Branchid='' Then Name else Branchid End) [SiteName] from Branchmaster where status='s'
```

### DataSet3
Source DataSource1 · tables  · functions — · parameters —
Fields: ID, ColumnName
```sql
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
```

### DataSet4
Source DataSource2 · tables Vendormaster · functions — · parameters —
Fields: Sl, PartyCode, PartyName
```sql
Select '1' Sl, 'All' [PartyCode],'All' [PartyName]
Union All
Select '2' sl, Vend_uid [PartyCode],Vend_Name [PartyName]
From Vendormaster where Status_id='S'
order by  sl,PartyName
```

### DataSet5
Source DataSource2 · tables M_Materialreceipt, M_PurchaseInvoice · functions — · parameters Supplier
Fields: ID, REF, LABEL
```sql
SELECT ID,REF,LABEL FROM 
(
SELECT 'ALL' ID , 'ALL' REF, 'ALL' LABEL
UNION ALL
select PIID ID ,REFNO,Ven_CashID from M_PurchaseInvoice WHERE PISTATUS='S'
UNION ALL
select MRID,REFNO,Ven_CashID From M_Materialreceipt WHERE MRSTATUS='S'
) AS A WHERE a.LABEL IN (@Supplier)
```

### DSET_ERP (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin
```

### DSET_ERPFIRM (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin, TradeName
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin  And  TradeName = @TradeName
```

## Layout
- Tablix1 (DataSet1): groups =Fields!PartyName.Value › =Fields!MNID.Value › =Fields!customeArticle.Value

## Formulas
| Uses | Name | Expression | SQL |
|---|---|---|---|
| 6 |  | `=Sum(Fields!BALQTY.Value)` | `SUM([BALQTY])` |
| 6 |  | `=Sum(Fields!BALMRPVALUE.Value)` | `SUM([BALMRPVALUE])` |
| 3 |  | `=Sum(Fields!OPQTY.Value)` | `SUM([OPQTY])` |
| 3 |  | `=Sum(Fields!OPVALUE.Value)` | `SUM([OPVALUE])` |
| 3 |  | `=Sum(Fields!OPMRPVALUE.Value)` | `SUM([OPMRPVALUE])` |
| 3 |  | `=Sum(Fields!RECQTY.Value)` | `SUM([RECQTY])` |
| 3 |  | `=Sum(Fields!RECVALUE.Value)` | `SUM([RECVALUE])` |
| 3 |  | `=Sum(Fields!RECMRPVALUE.Value)` | `SUM([RECMRPVALUE])` |
| 3 |  | `=Sum(Fields!EXPQTY.Value)` | `SUM([EXPQTY])` |
| 3 |  | `=Sum(Fields!EXPVALUE.Value)` | `SUM([EXPVALUE])` |
| 3 |  | `=Sum(Fields!EXPMRPVALUE.Value)` | `SUM([EXPMRPVALUE])` |
| 3 |  | `=Sum(Fields!RETURNQTY.Value)` | `SUM([RETURNQTY])` |
| 3 |  | `=Sum(Fields!RETURNVALUE.Value)` | `SUM([RETURNVALUE])` |
| 3 |  | `=Sum(Fields!RETURNMRPVALUE.Value)` | `SUM([RETURNMRPVALUE])` |
| 3 |  | `=Sum(Fields!BRANCHRETQTY.Value)` | `SUM([BRANCHRETQTY])` |
| 3 |  | `=Sum(Fields!BRANCHRETVALUE.Value)` | `SUM([BRANCHRETVALUE])` |
| 3 |  | `=Sum(Fields!BRANCHRETMRPVALUE.Value)` | `SUM([BRANCHRETMRPVALUE])` |
| 3 |  | `=Sum(Fields!POSQTY.Value)` | `SUM([POSQTY])` |
| 3 |  | `=Sum(Fields!POSVALUE.Value)` | `SUM([POSVALUE])` |
| 3 |  | `=Sum(Fields!POSMRPVALUE.Value)` | `SUM([POSMRPVALUE])` |
| 3 |  | `=Sum(Fields!POSRETQTY.Value)` | `SUM([POSRETQTY])` |
| 3 |  | `=Sum(Fields!POSRETVALUE.Value)` | `SUM([POSRETVALUE])` |
| 3 |  | `=Sum(Fields!POSRETMRPVALUE.Value)` | `SUM([POSRETMRPVALUE])` |
| 3 |  | `=Sum(Fields!EXCESSQTY.Value)` | `SUM([EXCESSQTY])` |
| 3 |  | `=Sum(Fields!EXCESSVALUE.Value)` | `SUM([EXCESSVALUE])` |
| 3 |  | `=Sum(Fields!EXCESSMRPVALUE.Value)` | `SUM([EXCESSMRPVALUE])` |
| 3 |  | `=Sum(Fields!SHORTQTY.Value)` | `SUM([SHORTQTY])` |
| 3 |  | `=Sum(Fields!SHORTVALUE.Value)` | `SUM([SHORTVALUE])` |
| 3 |  | `=Sum(Fields!SHORTMRPVALUE.Value)` | `SUM([SHORTMRPVALUE])` |
| 3 |  | `=Fields!Branchid.Value` | `[Branchid]` |
| 3 |  | `=Fields!PartyName.Value` | `[PartyName]` |
| 3 |  | `=Fields!MNID.Value` | `[MNID]` |
| 3 |  | `=Fields!customeArticle.Value` | `[customeArticle]` |
| 2 |  | `=Parameters!UserLogin.Value` | `—` |
| 2 |  | `=Today()` | `—` |
| 1 |  | `=Parameters!FromDate.Value` | `—` |
| 1 |  | `=Parameters!ToDate.Value` | `—` |
| 1 |  | `=JOIN(Parameters!Supplier.Value,",")` | `—` |
| 1 |  | `=JOIN(Parameters!Groupwise.Value,",")` | `—` |
| 1 |  | `=JOIN(Parameters!Branch.Value,",")` | `—` |
| 1 |  | `=JOIN(Parameters!Bill.Value,",")` | `—` |
| 1 |  | `=Parameters!Supplier.Value` | `—` |
| 1 |  | `=Parameters!TradeName.Value` | `—` |
| 1 |  | `=JOIN(Parameters!Groupwise.Label,", ")` | `—` |
| 1 |  | `=Fields!EntryDate.Value` | `[EntryDate]` |
| 1 |  | `=Max(Fields!Age.Value)` | `MAX([Age])` |
| 1 |  | `=Fields!Refno.Value` | `[Refno]` |
| 1 |  | `=Globals!ExecutionTime` | `—` |
| 1 |  | `=User!UserID` | `—` |
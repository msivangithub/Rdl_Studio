# SDashBoard.rdl — analysis (CLIQinteliQ RDL Studio)

Datasets 8 · parameters 12 · tables/matrices 11 · charts 2 · expressions 36

## Security findings
- **[high] Data source DataSource1 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[high] Data source DataSource2 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[med] Dataset DataSet1 INNER JOINs ItemProperties** — Sales of items missing in the item master are silently dropped. The generated fact keeps them via the reconciliation check.
- **[low] Dataset DataSet1 reads WITH (NOLOCK)** — Fine for dashboards; totals can move while invoices are being saved. The validation script compares closed periods only.
- **[low] Dataset DataSet1 uses IN (@param)** — Rewritten in the procedure to accept All or a comma list through dbo.fnSplit.
- **[high] Dataset DSET_ERP returns SqlPwd, ClientPwd, ProductKey to the report** — Secrets travel to every viewer of the report. Select only the columns the report needs.
- **[high] Dataset DSET_ERPFIRM returns SqlPwd, ClientPwd, ProductKey to the report** — Secrets travel to every viewer of the report. Select only the columns the report needs.

## Data sources (passwords masked)
- DataSource1: `="Data Source=" & Parameters!Host.Value & ";User Id=" & Parameters!SqlU.Value & ";Password=***" & Parameters!SqlP.Value`
- DS_ERP: `Data Source=MYACCOUN58349\SQL2017;Initial Catalog=ERP`
- DataSource2: `="Data Source=" & Parameters!Host.Value & ";Initial Catalog=" & Parameters!SqlDb.Value & ";User Id=" & Parameters!SqlU.Value & ";Password=***" & Parameters!SqlP.Value`

## Parameters
| Name | Type | Multi | Visibility | Blank / null | Default | List from |
|---|---|---|---|---|---|---|
| UserLogin | String |  | hidden |  | =User!UserID |  |
| TradeName | String |  | visible |  | all/first of DSET_ERP.TradeName | DSET_ERP |
| Host | String |  | hidden |  | all/first of DSET_ERPFIRM.Servername | DSET_ERPFIRM |
| SqlU | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlUser | DSET_ERPFIRM |
| SqlP | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlPwd | DSET_ERPFIRM |
| SqlDb | String |  | visible |  | all/first of Databases.DATABASE_NAME | Databases |
| FromDate | DateTime |  | visible |  | =Today() |  |
| ToDate | DateTime |  | visible |  | =Today() |  |
| DivName | String | yes | visible |  | All | DataSet3 |
| DepName | String | yes | visible |  | All | DataSet4 |
| Supplier | String | yes | visible |  | All | DataSet5 |
| Branch | String | yes | visible |  |  | DataSet2 |

## Datasets
### DataSet1
Source DataSource2 · tables BranchMaster, GlobalInvtransaction, ItemProperties, M_SalesInvoice, M_SalesReturns, SalesRepMaster, SchemeMaster · functions Dbo.fnSplit, dbo.englishHBS · parameters FromDate, ToDate, DivName, DepName, Supplier, Branch
Fields: All_Sites, Date, SiteCode, SiteName, Division, Department, CategoryName, SubCatMaster, BrandName, Size, StyleName, Design, Colour, Supplier, Ginvno, ReceivedCash, SMId, InvTotal, SmName, PurRate, GrossProfit, SalesQty, GstAmt, SchemeName, SalesTime, LDiscAmt, LDiscType, ProfitPer
```sql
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
WHERE B.Id IN (@Branch) 
    AND (@StrDiv IS NULL OR it.Divuid IN (SELECT Item FROM Dbo.fnSplit((@DivName), ','))) 
    AND (@StrDep IS NULL OR It.SDMUid IN (SELECT Item FROM Dbo.fnSplit((@DepName), ','))) 
    AND (@StrSup IS NULL OR It.partycode IN (SELECT Item FROM Dbo.fnSplit((@Supplier), ',')))
GROUP BY Ginvno, ReceivedCash, A.Branchid, B.Branchid, it.SDMName, A.Date,
         it.DivName, it.CatName, it.SCMName, it.BrandName, it.SizeOfDress, 
         it.DesName, it.StyleName, it.ColorName, it.PartyName, S.SMId, 
         S.SRepName, sch.SchemeName, A.SalesTime, LDiscAmt, LDiscType
ORDER BY GInvNo;
```

### DataSet2
Source DataSource2 · tables Branchmaster · functions — · parameters —
Fields: SiteCode, SiteName
```sql
Select Id [SiteCode],Branchid [SiteName] from Branchmaster where Status='S'
order by Id
```

### DataSet3
Source DataSource2 · tables DivisionMaster · functions — · parameters —
Fields: sl, Divuid, Division
```sql
Select '1' [sl],'All' Divuid,'1All' [Division]
union all
Select Row_number () over (order by Divuid) [Sl], Divuid,DivName [Division] from DivisionMaster where Status='S'
order by Division
```

### DataSet4
Source DataSource2 · tables Sec_Depmaster · functions — · parameters —
Fields: sl, Sdmuid, Department
```sql
Select '1' [sl],'All' Sdmuid,'1All' [Department]
union all
Select Row_number () over (order by Sdmuid) [Sl], Sdmuid,Sdmname [Department] From Sec_Depmaster where Status='S'
Order By Department
```

### DataSet5
Source DataSource2 · tables vendormaster · functions — · parameters —
Fields: sl, Partycode, Supplier
```sql
Select '1' [sl],'All' Partycode,'All' [Supplier]
union all
Select '2' [Sl], Vend_uid [Partycode],Vend_Name [Supplier] 
from vendormaster where Status_id='S'
Order By sl,supplier
```

### DSET_ERP (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin
```

### Databases (infrastructure — not converted)
Source DataSource1 · tables dbo, master_files · functions — · parameters UserLogin
Fields: DATABASE_NAME
```sql
DECLARE @User NVARCHAR(100) = @UserLogin;
DECLARE @SQL NVARCHAR(MAX);

IF DB_ID('ERP') IS NOT NULL
BEGIN
    SET @SQL = N'
    IF EXISTS
    (
        SELECT 1
        FROM ERP.dbo.sysobjects
        WHERE xtype = ''U''
          AND name = ''Hostdetails''
    )
    BEGIN
        IF EXISTS
        (
            SELECT 1
            FROM ERP.dbo.Hostdetails
            WHERE CLIENTLOGIN = @User
              AND IsCloud = 1
        )
        BEGIN
            SELECT Db AS DATABASE_NAME
            FROM ERP.dbo.Hostdetails
            WHERE CLIENTLOGIN = @User
              AND IsCloud = 1;
        END
        ELSE
        BEGIN
            SELECT DB_NAME(database_id) AS DATABASE_NAME
            FROM sys.master_files
            WHERE state = 0
              AND HAS_DBACCESS(DB_NAME(database_id)) = 1
              AND DB_NAME(database_id) NOT IN (''master'',''model'',''msdb'',''tempdb'')
            GROUP BY database_id;
        END
    END
    ELSE
    BEGIN
        SELECT DB_NAME(database_id) AS DATABASE_NAME
        FROM sys.master_files
        WHERE state = 0
          AND HAS_DBACCESS(DB_NAME(database_id)) = 1
          AND DB_NAME(database_id) NOT IN (''master'',''model'',''msdb'',''tempdb'')
        GROUP BY database_id;
    END';

    EXEC sp_executesql
        @SQL,
        N'@User NVARCHAR(100)',
        @User;
END
ELSE
BEGIN
    SELECT DB_NAME(database_id) AS DATABASE_NAME
    FROM sys.master_files
    WHERE state = 0
      AND HAS_DBACCESS(DB_NAME(database_id)) = 1
      AND DB_NAME(database_id) NOT IN ('master','model','msdb','tempdb')
    GROUP BY database_id;
END
```

### DSET_ERPFIRM (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin, TradeName
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin  And  TradeName = @TradeName
```

## Layout
- Tablix3 (DataSet1): groups =Fields!All_Sites.Value › =Fields!SiteName.Value
- Tablix2 (DataSet1): groups =Fields!All_Sites.Value › =Fields!Supplier.Value › =Fields!SiteName.Value
- Tablix4 (DataSet1): groups =Fields!All_Sites.Value › =Fields!Division.Value › =Fields!SiteName.Value
- Tablix5 (DataSet1): groups =Fields!All_Sites.Value › =Fields!Department.Value › =Fields!SiteName.Value
- Tablix6 (DataSet1): groups =Fields!All_Sites.Value › =Fields!CategoryName.Value › =Fields!SiteName.Value
- Tablix7 (DataSet1): groups =Fields!All_Sites.Value › =Fields!BrandName.Value › =Fields!SiteName.Value
- Tablix8 (DataSet1): groups =Fields!All_Sites.Value › =Fields!SmName.Value › =Fields!SiteName.Value
- Tablix9 (DataSet1): groups =Fields!All_Sites.Value › =Fields!SchemeName.Value › =Fields!SiteName.Value
- Tablix10 (DataSet1): groups =Fields!All_Sites.Value › =Fields!SalesTime.Value › =Fields!SiteName.Value
- Tablix11 (DataSet1): groups =Fields!All_Sites.Value › =Fields!LDiscAmt.Value › =Fields!SiteName.Value
- Tablix12 (DataSet1): groups =Fields!All_Sites.Value › =Fields!Design.Value › =Fields!SiteName.Value
- chart Chart1 (DataSet1): by =Fields!SiteName.Value; values =Sum(Fields!InvTotal.Value)/100000, =Sum(Fields!GrossProfit.Value)/100000
- chart Chart3 (DataSet1): by =Fields!SalesTime.Value; values =Sum(Fields!InvTotal.Value)/100000

## Formulas
| Uses | Name | Expression | SQL |
|---|---|---|---|
| 51 | NetSales | `=Sum(Fields!InvTotal.Value)` | `SUM([InvTotal])` |
| 32 | Sales Qty | `=Sum(Fields!SalesQty.Value)` | `SUM([SalesQty])` |
| 32 | CostValue | `=Sum(Fields!PurRate.Value)` | `SUM([PurRate])` |
| 32 | Gross Profit | `=Sum(Fields!GrossProfit.Value)` | `SUM([GrossProfit])` |
| 32 | Gst Amt | `=Sum(Fields!GstAmt.Value)` | `SUM([GstAmt])` |
| 29 | MU(%) | `=Sum(Fields!GrossProfit.Value)/Sum(Fields!PurRate.Value)` | `SUM([GrossProfit])/ NULLIF(SUM([PurRate]), 0)` |
| 29 | MD(%) | `=Sum(Fields!GrossProfit.Value)/Sum(Fields!InvTotal.Value)` | `SUM([GrossProfit])/ NULLIF(SUM([InvTotal]), 0)` |
| 23 | SiteName | `=Fields!SiteName.Value` | `[SiteName]` |
| 22 |  | `=Fields!All_Sites.Value` | `[All_Sites]` |
| 5 |  | `=Fields!SalesTime.Value` | `[SalesTime]` |
| 3 |  | `=Parameters!UserLogin.Value` | `—` |
| 3 |  | `=Fields!LDiscAmt.Value` | `[LDiscAmt]` |
| 3 | MU(%) | `=Sum(Fields!GrossProfit.Value) / Sum(Fields!PurRate.Value)` | `SUM([GrossProfit]) / NULLIF(SUM([PurRate]), 0)` |
| 3 | MD(%) | `=Sum(Fields!GrossProfit.Value) / Sum(Fields!InvTotal.Value)` | `SUM([GrossProfit]) / NULLIF(SUM([InvTotal]), 0)` |
| 2 |  | `=Fields!Supplier.Value` | `[Supplier]` |
| 2 |  | `=Fields!Division.Value` | `[Division]` |
| 2 |  | `=Fields!Department.Value` | `[Department]` |
| 2 |  | `=Fields!CategoryName.Value` | `[CategoryName]` |
| 2 |  | `=Fields!BrandName.Value` | `[BrandName]` |
| 2 |  | `=Fields!SmName.Value` | `[SmName]` |
| 2 |  | `=Fields!SchemeName.Value` | `[SchemeName]` |
| 2 |  | `=Fields!Design.Value` | `[Design]` |
| 2 |  | `=Today()` | `—` |
| 1 |  | `=Parameters!FromDate.Value` | `—` |
| 1 |  | `=Parameters!ToDate.Value` | `—` |
| 1 |  | `=JOIN(Parameters!DivName.Value,",")` | `—` |
| 1 |  | `=Parameters!Branch.Value` | `—` |
| 1 |  | `=JOIN(Parameters!DepName.Value,",")` | `—` |
| 1 |  | `=JOIN(Parameters!Supplier.Value,",")` | `—` |
| 1 |  | `=(Fields!GrossProfit.Value/Fields!InvTotal.Value)*100` | `([GrossProfit]/ NULLIF([InvTotal], 0))*100` |
| 1 |  | `=Parameters!TradeName.Value` | `—` |
| 1 |  | `="From : "+Format(Parameters!FromDate.Value,"dd-MM-yyyy")+"- Sales Dashboard -"+ " To : "+format(Parameters!ToDate.Value,"dd-MM-yyyy")` | `—` |
| 1 |  | `=Fields!SiteCode.Value` | `[SiteCode]` |
| 1 |  | `=Fields!LDiscType.Value` | `[LDiscType]` |
| 1 |  | `=Globals!ExecutionTime` | `—` |
| 1 |  | `=User!UserID` | `—` |
# DashBoard.rdl — analysis (CLIQinteliQ RDL Studio)

Datasets 5 · parameters 8 · tables/matrices 2 · charts 0 · expressions 20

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
| TradeName | String |  | visible |  | all/first of DSET_ERP.TradeName | DSET_ERP |
| Host | String |  | hidden |  | all/first of DSET_ERPFIRM.Servername | DSET_ERPFIRM |
| SqlU | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlUser | DSET_ERPFIRM |
| SqlP | String |  | hidden |  | all/first of DSET_ERPFIRM.SqlPwd | DSET_ERPFIRM |
| SqlDb | String |  | visible |  | all/first of Databases.DATABASE_NAME | Databases |
| FromDate | DateTime |  | visible |  | =Today() |  |
| Branch | String | yes | visible |  | all/first of DataSet2.SiteCode | DataSet2 |

## Datasets
### DataSet1
Source DataSource2 · tables BranchMaster, Branchmaster, M_SalesInvoice, M_SalesReturns · functions Dbo.ConvertHBSDate, dbo.englishHBS · parameters FromDate, Branch
Fields: SlNo, SiteCode, SiteNumber, SiteName, Rownumber, NoOfBills, ExchBills, CancelBills, LastBillTime, ExchAmt, CancelAmt, NetSales, SumNet
```sql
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
        AND M.Branchid IN (@Branch)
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
        AND M.Branchid IN (@Branch)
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
```

### DataSet2
Source DataSource2 · tables BranchMaster · functions — · parameters —
Fields: SiteCode, SiteName
```sql
Select Id [SiteCode],Branchid [SiteName] from BranchMaster where Status='S'
Order by Id
```

### DSET_ERP (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin
```

### Databases (infrastructure — not converted)
Source DataSource1 · tables dbo, master_files · functions — · parameters —
Fields: DATABASE_NAME
```sql
DECLARE @UserLogin NVARCHAR(100) = @UserLogin;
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
            WHERE CLIENTLOGIN = @UserLogin
              AND IsCloud = 1
        )
        BEGIN
            SELECT Db AS DATABASE_NAME
            FROM ERP.dbo.Hostdetails
            WHERE CLIENTLOGIN = @UserLogin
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
        N'@UserLogin NVARCHAR(100)',
        @UserLogin;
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
- Tablix1 (DataSet1): groups =Fields!Rownumber.Value
- Tablix4 (DataSet1): groups —

## Formulas
| Uses | Name | Expression | SQL |
|---|---|---|---|
| 3 |  | `=Parameters!UserLogin.Value` | `—` |
| 2 |  | `=Fields!SlNo.Value` | `[SlNo]` |
| 2 |  | `=Fields!Rownumber.Value` | `[Rownumber]` |
| 1 |  | `=Parameters!FromDate.Value` | `—` |
| 1 |  | `=Parameters!Branch.Value` | `—` |
| 1 |  | `=Parameters!TradeName.Value` | `—` |
| 1 |  | `=Fields!SiteName.Value` | `[SiteName]` |
| 1 |  | `=Fields!LastBillTime.Value` | `[LastBillTime]` |
| 1 |  | `=Fields!NoOfBills.Value` | `[NoOfBills]` |
| 1 |  | `=Fields!NetSales.Value/Fields!NoOfBills.Value` | `[NetSales]/ NULLIF([NoOfBills], 0)` |
| 1 |  | `=Fields!ExchBills.Value` | `[ExchBills]` |
| 1 |  | `=Fields!ExchAmt.Value` | `[ExchAmt]` |
| 1 |  | `=Fields!CancelBills.Value` | `[CancelBills]` |
| 1 |  | `=Fields!CancelAmt.Value` | `[CancelAmt]` |
| 1 |  | `=Fields!NetSales.Value` | `[NetSales]` |
| 1 |  | `=Sum(Fields!SumNet.Value)` | `SUM([SumNet])` |
| 1 |  | `="Report Date On : "+FORMAT(Parameters!FromDate.Value,"dd-MM-yyyy")` | `—` |
| 1 |  | `=Globals!ExecutionTime` | `—` |
| 1 |  | `=User!UserID` | `—` |
| 1 |  | `=Today()` | `—` |
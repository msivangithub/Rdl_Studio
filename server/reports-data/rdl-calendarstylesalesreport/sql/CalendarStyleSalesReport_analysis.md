# CalendarStyleSalesReport.rdl — analysis (CLIQinteliQ RDL Studio)

Datasets 5 · parameters 8 · tables/matrices 1 · charts 0 · expressions 16

## Security findings
- **[high] Data source DataSource1 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
- **[high] Data source DataSource2 takes the SQL login and password from report parameters** — They can appear in report URLs, subscriptions, history and the execution log. Use a shared data source with stored credentials.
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
| SqlDb | String |  | hidden |  | all/first of DSET_ERPFIRM.Db | DSET_ERPFIRM |
| Month | String |  | visible |  | April | static |
| Branch | String | yes | visible |  | all/first of DataSet2.SiteCode | DataSet2 |

## Datasets
### DataSet1
Source DataSource2 · tables Branchmaster, M_SalesInvoice · functions Dbo.ConvertHBSDate · parameters Month, Branch
Fields: invdate, RecDate, Year, Month, MonthName, MonthYear, Day, Week, Quarter, Weekday, WeekdayName, Branchid, NoOfBills, NetSales
```sql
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
and DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) = @Month and M.Branchid In (@Branch)
Group by m.invdate,b.branchid
order by M.InvDate
```

### DataSet2
Source DataSource2 · tables Branchmaster · functions — · parameters —
Fields: SiteCode, SiteName
```sql
Select Id [SiteCode],Branchid [SiteName] from Branchmaster where status='S'
order by Id
```

### DSET_ERP (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin
```

### Databases (infrastructure — not converted)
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

### DSET_ERPFIRM (infrastructure — not converted)
Source DS_ERP · tables MYA_HOSTDETAILS · functions dbo.englishhbs · parameters UserLogin, TradeName
Fields: Slno, Servername, SqlUser, SqlPwd, Db, ClientLogin, ClientPwd, StartDate, InstalledDate, EndDate, Status, ProductKey, TradeName, Phone, GSTIN, DateDiff, AccStatus, ExpireCaption
```sql
Select * from MYA_HOSTDETAILS where dbo.englishhbs(convert(varchar,CONVERT(date, GETDATE()),105)) < EndDate
And Status='A' And CLIENTLOGIN = @UserLogin  And  TradeName = @TradeName
```

## Layout
- Tablix2 (DataSet1): groups =Fields!Branchid.Value › =Fields!Week.Value

## Formulas
| Uses | Name | Expression | SQL |
|---|---|---|---|
| 5 | WeeklySales | `=Sum(Fields!NetSales.Value)` | `SUM([NetSales])` |
| 3 |  | `=Fields!WeekdayName.Value` | `[WeekdayName]` |
| 3 |  | `=IIF((Sum(Fields!NetSales.Value)/Sum(Fields!NetSales.Value, "Branchid"))=0,"",(Sum(Fields!NetSales.Value)/Sum(Fields!NetSales.Value, "Branchid")))` | `IIF((SUM([NetSales])/SUM([NetSales], "Branchid"))=0,"",(SUM([NetSales])/SUM([NetSales], "Branchid")))` |
| 3 |  | `=Fields!Branchid.Value` | `[Branchid]` |
| 2 |  | `=Parameters!UserLogin.Value` | `—` |
| 2 |  | `=Fields!Weekday.Value` | `[Weekday]` |
| 2 |  | `=Fields!Week.Value` | `[Week]` |
| 1 |  | `=Parameters!Month.Value` | `—` |
| 1 |  | `=Parameters!Branch.Value` | `—` |
| 1 |  | `=Parameters!TradeName.Value` | `—` |
| 1 |  | `=(Fields!Day.Value)` | `([Day])` |
| 1 |  | `="Sales Report Month Of "+First(Fields!MonthYear.Value, "DataSet1")` | `"Sales Report Month Of "+First([MonthYear], "DataSet1")` |
| 1 |  | `=Sum(Fields!NetSales.Value, "DataSet1")` | `SUM([NetSales], "DataSet1")` |
| 1 |  | `="Selected Branches : "&join(Parameters!Branch.Label," , ")` | `—` |
| 1 |  | `=Globals!ExecutionTime` | `—` |
| 1 |  | `=User!UserID` | `—` |
/* CalendarStyleSalesReport — section "d-Branchid" exactly as the app runs it (live mode).
   Change the values below, run in SSMS on the ERP database, and compare with the screen / SSRS. */
SET NOCOUNT ON;
DECLARE @Month NVARCHAR(MAX) = N'All';   -- Select Month
DECLARE @Branch NVARCHAR(MAX) = N'All';   -- Select Site
DECLARE @__cmd NVARCHAR(MAX) = N'--declare @intFromDate int, @intToDate int
--select @intFromDate = dbo.englishHBS(convert(varchar, @FromDate,105)), @intToDate = dbo.englishHBS(convert(varchar, @ToDate,105))

select m.invdate,Dbo.ConvertHBSDate(m.Invdate) [RecDate],
DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)) [Year],
DATEPART(MONTH, Dbo.ConvertHBSDate(m.Invdate)) [Month],
DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) [MonthName],
(DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate))+'' - ''+ Convert(varchar,DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) [MonthYear],
DATEPART(DAY, Dbo.ConvertHBSDate(m.Invdate)) [Day],
DATEPART(WK, Dbo.ConvertHBSDate(m.Invdate)) [Week],
DATEPART(QQ, Dbo.ConvertHBSDate(m.Invdate)) [Quarter],
DATEPART(DW, Dbo.ConvertHBSDate(m.Invdate)) [Weekday],
DATENAME(WEEKDAY, Dbo.ConvertHBSDate(m.Invdate)) [WeekdayName],b.Branchid,count(m.ginvno) [NoOfBills],SUM(m.ReceivedCash) [NetSales]
from M_SalesInvoice m with(nolock) inner join Branchmaster b with(nolock) on b.id = m.Branchid where m.invstatus=''S'' and m.ginvno not like ''%H%'' and m.ginvno not like ''%A%''
and DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) = @Month and (@Branch = N''All'' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, '','')))
Group by m.invdate,b.branchid
order by M.InvDate';
CREATE TABLE #raw ([invdate] NVARCHAR(4000) NULL, [RecDate] NVARCHAR(4000) NULL, [Year] NVARCHAR(4000) NULL, [Month] NVARCHAR(4000) NULL, [MonthName] NVARCHAR(4000) NULL, [MonthYear] NVARCHAR(4000) NULL, [Day] NVARCHAR(4000) NULL, [Week] NVARCHAR(4000) NULL, [Quarter] NVARCHAR(4000) NULL, [Weekday] NVARCHAR(4000) NULL, [WeekdayName] NVARCHAR(4000) NULL, [Branchid] NVARCHAR(4000) NULL, [NoOfBills] NVARCHAR(4000) NULL, [NetSales] DECIMAL(19,4) NULL);
INSERT INTO #raw EXEC sp_executesql @__cmd, N'@Month NVARCHAR(MAX), @Branch NVARCHAR(MAX)', @Month = @Month, @Branch = @Branch;
SELECT ISNULL(CAST([Branchid] AS NVARCHAR(4000)), N'NA') AS Member, CAST(SUM([NetSales]) AS DECIMAL(19,4)) AS [NetSales], COUNT(*) AS Lines FROM #raw GROUP BY [Branchid];
SELECT ISNULL(CAST([Branchid] AS NVARCHAR(4000)), N'NA') AS Member, ISNULL(CAST([Week] AS NVARCHAR(4000)), N'NA') AS Sub, CAST(SUM([NetSales]) AS DECIMAL(19,4)) AS [NetSales], COUNT(*) AS Lines FROM #raw GROUP BY [Branchid], [Week];
DROP TABLE #raw;

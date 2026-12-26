/* DashBoard — every dimension must add up to the headline totals (same filters). PASS / CHECK per dimension. */
SET NOCOUNT ON;
DECLARE @FromDate DATETIME = '2026-11-16';   -- ReportDate
DECLARE @Branch NVARCHAR(MAX) = N'All';   -- Select Site
DECLARE @__cmd NVARCHAR(MAX) = N'DECLARE @intFromDate int, @intToDate int;

SELECT @intFromDate = dbo.englishHBS(CONVERT(varchar, @FromDate, 105));

SELECT 
    T.SiteCode,
    REPLACE(T.SiteCode, ''BMS'', '''') AS SiteNumber,
    T.Branchid AS [SiteName],
    (ROW_NUMBER() OVER (ORDER BY T.SiteCode) - 1) / 4 + 1 AS Rownumber,
    SUM(T.NoOfBills) AS NoOfBills,
    SUM(T.ExchBills) AS [ExchBills],
    SUM(T.CanCelBills) AS [CancelBills],
    SUM(ExchAmt) AS ExchAmt,
    SUM(CancelAmt) AS [CancelAmt],
    MAX(T.LastBillTime) AS [LastBillTime],
    dbo.[udf_NumberToCurrency](SUM(T.NetSales), ''IND'') AS [NetSales],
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
        (DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) + '' - '' + CONVERT(varchar, DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) AS [MonthYear],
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
        COALESCE(MAX(CASE WHEN ISDATE(M.invtime) = 1 THEN CAST(M.invtime AS TIME) ELSE NULL END), ''00:00:00'') AS [LastBillTime]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN Branchmaster B WITH (NOLOCK) ON b.id = m.Branchid 
    LEFT OUTER JOIN M_SalesReturns EX WITH (NOLOCK) ON Ex.Refno = M.Ginvno
    WHERE m.invstatus = ''S'' 
        AND m.ginvno NOT LIKE ''%H%'' 
        AND M.Ginvno NOT LIKE ''%A%''
        AND (@Branch = N''All'' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, '','')))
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
        (DATENAME(MONTH, Dbo.ConvertHBSDate(m.Invdate)) + '' - '' + CONVERT(varchar, DATEPART(year, Dbo.ConvertHBSDate(m.Invdate)))) AS [MonthYear],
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
        COALESCE(MAX(CASE WHEN ISDATE(M.invtime) = 1 THEN CAST(M.invtime AS TIME) ELSE NULL END), ''00:00:00'') AS [LastBillTime]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN Branchmaster B WITH (NOLOCK) ON b.id = m.Branchid 
    WHERE m.invstatus = ''D'' 
        AND m.ginvno NOT LIKE ''%H%'' 
        AND M.Ginvno NOT LIKE ''%A%''
        AND (@Branch = N''All'' OR CAST(M.Branchid AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, '','')))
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
    NetSales + ''.00'' AS [NetSales],
    SumNet 
FROM #TempSales;

DROP TABLE #TempSales;';
CREATE TABLE #raw ([SlNo] NVARCHAR(4000) NULL, [SiteCode] NVARCHAR(4000) NULL, [SiteNumber] NVARCHAR(4000) NULL, [SiteName] NVARCHAR(4000) NULL, [Rownumber] NVARCHAR(4000) NULL, [NoOfBills] DECIMAL(19,4) NULL, [ExchBills] DECIMAL(19,4) NULL, [CancelBills] DECIMAL(19,4) NULL, [ExchAmt] DECIMAL(19,4) NULL, [CancelAmt] DECIMAL(19,4) NULL, [LastBillTime] NVARCHAR(4000) NULL, [NetSales] NVARCHAR(4000) NULL, [SumNet] DECIMAL(19,4) NULL);
INSERT INTO #raw EXEC sp_executesql @__cmd, N'@FromDate DATETIME, @Branch NVARCHAR(MAX)', @FromDate = @FromDate, @Branch = @Branch;
DECLARE @tot TABLE ([SumNet] DECIMAL(19,4), [NoOfBills] DECIMAL(19,4), [ExchBills] DECIMAL(19,4), [CancelBills] DECIMAL(19,4), [ExchAmt] DECIMAL(19,4), [CancelAmt] DECIMAL(19,4), Lines INT);
INSERT INTO @tot SELECT SUM([SumNet]), SUM([NoOfBills]), SUM([ExchBills]), SUM([CancelBills]), SUM([ExchAmt]), SUM([CancelAmt]), COUNT(*) FROM #raw;
SELECT N'SiteName' AS Dimension, CASE WHEN ABS(ISNULL(g.[SumNet],0) - ISNULL(t.[SumNet],0)) < 0.01 AND ABS(ISNULL(g.[NoOfBills],0) - ISNULL(t.[NoOfBills],0)) < 0.01 AND ABS(ISNULL(g.[ExchBills],0) - ISNULL(t.[ExchBills],0)) < 0.01 AND ABS(ISNULL(g.[CancelBills],0) - ISNULL(t.[CancelBills],0)) < 0.01 AND ABS(ISNULL(g.[ExchAmt],0) - ISNULL(t.[ExchAmt],0)) < 0.01 AND ABS(ISNULL(g.[CancelAmt],0) - ISNULL(t.[CancelAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[SumNet] AS [sum_SumNet], t.[SumNet] AS [total_SumNet], g.[NoOfBills] AS [sum_NoOfBills], t.[NoOfBills] AS [total_NoOfBills], g.[ExchBills] AS [sum_ExchBills], t.[ExchBills] AS [total_ExchBills], g.[CancelBills] AS [sum_CancelBills], t.[CancelBills] AS [total_CancelBills], g.[ExchAmt] AS [sum_ExchAmt], t.[ExchAmt] AS [total_ExchAmt], g.[CancelAmt] AS [sum_CancelAmt], t.[CancelAmt] AS [total_CancelAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([SumNet]) AS [SumNet], SUM([NoOfBills]) AS [NoOfBills], SUM([ExchBills]) AS [ExchBills], SUM([CancelBills]) AS [CancelBills], SUM([ExchAmt]) AS [ExchAmt], SUM([CancelAmt]) AS [CancelAmt], SUM(Lines) AS Lines FROM (SELECT SUM([SumNet]) AS [SumNet], SUM([NoOfBills]) AS [NoOfBills], SUM([ExchBills]) AS [ExchBills], SUM([CancelBills]) AS [CancelBills], SUM([ExchAmt]) AS [ExchAmt], SUM([CancelAmt]) AS [CancelAmt], COUNT(*) AS Lines FROM #raw GROUP BY [SiteName]) x) g CROSS JOIN @tot t;
DROP TABLE #raw;

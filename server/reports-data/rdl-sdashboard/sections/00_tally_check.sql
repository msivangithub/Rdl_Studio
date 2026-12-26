/* SDashBoard — every dimension must add up to the headline totals (same filters). PASS / CHECK per dimension. */
SET NOCOUNT ON;
DECLARE @FromDate DATETIME = '2026-11-16';   -- From Date
DECLARE @ToDate DATETIME = '2026-12-15';   -- To Date
DECLARE @DivName NVARCHAR(MAX) = N'All';   -- Division
DECLARE @DepName NVARCHAR(MAX) = N'All';   -- Department
DECLARE @Supplier NVARCHAR(MAX) = N'All';   -- Supplier
DECLARE @Branch NVARCHAR(MAX) = N'All';   -- Select SiteName
DECLARE @__cmd NVARCHAR(MAX) = N'DECLARE @intFromDate int, @intToDate int, @StrDiv Nvarchar(max), @StrDep Nvarchar(max), @StrSup Nvarchar(max);

SELECT @intFromDate = dbo.englishHBS(CONVERT(varchar, @FromDate, 105)), 
       @intToDate = dbo.englishHBS(CONVERT(varchar, @ToDate, 105));

-- Initialize variables
SET @StrDiv = NULL;
SET @StrDep = NULL;
SET @StrSup = NULL;

-- Check for ''All'' values
IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@DivName), '','') WHERE Item = ''All'')) 
    BEGIN SET @StrDiv = NULL; END  
ELSE 
    BEGIN SET @StrDiv = @DivName; END

IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@DepName), '','') WHERE Item = ''All'')) 
    BEGIN SET @StrDep = NULL; END  
ELSE 
    BEGIN SET @StrDep = @DepName; END

IF (EXISTS(SELECT Item FROM Dbo.fnSplit((@Supplier), '','') WHERE Item = ''All'')) 
    BEGIN SET @StrSup = NULL; END  
ELSE 
    BEGIN SET @StrSup = @Supplier; END

SELECT 
    ''All Sites'' AS [All Sites],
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
    ISNULL(S.SMId, ''0'') AS [SMID],
    ISNULL(S.SRepName, ''NA'') AS [SmName],
    SUM(invTotal) AS InvTotal,
    SUM(A.SalesQty * it.drate) AS PurRate,
    (SUM(invTotal) - SUM(A.SalesQty * it.drate)) AS [GrossProfit],
    SUM(SalesQty) AS [SalesQty],
    SUM(GstAmt) AS [GstAmt],
    UPPER(ISNULL(Sch.SchemeName, ''Non Promo'')) AS [SchemeName],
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
        ISNULL(I.Profit_CostID, '''') AS [Profit_CostId],
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(
            LEFT(
                CASE 
                    WHEN M.invtime LIKE ''__:__:__'' OR M.invtime LIKE ''__:__'' 
                    THEN CAST(M.invtime AS TIME) 
                    ELSE NULL 
                END, 
                2
            ), 
            ''00''
        ) AS [SalesTime],
        I.Line_dis_type AS [LDiscType],
        I.Line_dis_amt AS [LDiscAmt]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON M.GInvno = I.Tranno
    WHERE Transtype IN (''POS'', ''SI'') 
        AND inv_status = ''S'' 
        AND m.invdate BETWEEN @intFromDate AND @intToDate
    GROUP BY M.Ginvno, M.ReceivedCash, M.Branchid, i.itemcode, M.Invdate, 
             I.RefNo, ISNULL(I.Profit_CostID, ''''), I.Line_dis_type, I.Line_dis_amt, M.invtime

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
        ISNULL(I.Profit_CostID, '''') AS [Profit_CostId],
        -- Replaced TRY_CAST with CASE statement for SQL Server 2008 compatibility
        COALESCE(
            LEFT(
                CASE 
                    WHEN M.invtime LIKE ''__:__:__'' OR M.invtime LIKE ''__:__'' 
                    THEN CAST(M.invtime AS TIME) 
                    ELSE NULL 
                END, 
                2
            ), 
            ''00''
        ) AS [SalesTime],
        I.Line_dis_type AS [LDiscType],
        I.Line_dis_amt AS [LDiscAmt]
    FROM M_SalesInvoice M WITH (NOLOCK) 
    INNER JOIN M_SalesReturns R WITH (NOLOCK) ON M.Ginvno = R.RefNo 
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON R.SrId = I.Tranno
    WHERE Transtype = ''SRV'' 
        AND R.RefNo <> ''''  
        AND inv_status = ''S'' 
        AND m.invdate BETWEEN @intFromDate AND @intToDate
    GROUP BY M.Ginvno, M.ReceivedCash, M.Branchid, i.itemcode, M.Invdate, 
             I.RefNo, ISNULL(I.Profit_CostID, ''''), I.Line_dis_type, I.Line_dis_amt, M.invtime
) AS A 
INNER JOIN BranchMaster B WITH (NOLOCK) ON B.ID = A.Branchid
INNER JOIN ItemProperties it ON it.Itemcode = A.itemcode 
LEFT OUTER JOIN SalesRepMaster S ON S.srepid = A.Sm 
LEFT OUTER JOIN SchemeMaster Sch ON Sch.SchemId = A.Profit_CostId
WHERE (@Branch = N''All'' OR CAST(B.Id AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Branch, '',''))) 
    AND (@StrDiv IS NULL OR it.Divuid IN (SELECT Item FROM Dbo.fnSplit((@DivName), '',''))) 
    AND (@StrDep IS NULL OR It.SDMUid IN (SELECT Item FROM Dbo.fnSplit((@DepName), '',''))) 
    AND (@StrSup IS NULL OR It.partycode IN (SELECT Item FROM Dbo.fnSplit((@Supplier), '','')))
GROUP BY Ginvno, ReceivedCash, A.Branchid, B.Branchid, it.SDMName, A.Date,
         it.DivName, it.CatName, it.SCMName, it.BrandName, it.SizeOfDress, 
         it.DesName, it.StyleName, it.ColorName, it.PartyName, S.SMId, 
         S.SRepName, sch.SchemeName, A.SalesTime, LDiscAmt, LDiscType
ORDER BY GInvNo;';
CREATE TABLE #raw ([All_Sites] NVARCHAR(4000) NULL, [Date] NVARCHAR(4000) NULL, [SiteCode] NVARCHAR(4000) NULL, [SiteName] NVARCHAR(4000) NULL, [Division] NVARCHAR(4000) NULL, [Department] NVARCHAR(4000) NULL, [CategoryName] NVARCHAR(4000) NULL, [SubCatMaster] NVARCHAR(4000) NULL, [BrandName] NVARCHAR(4000) NULL, [Size] NVARCHAR(4000) NULL, [StyleName] NVARCHAR(4000) NULL, [Design] NVARCHAR(4000) NULL, [Colour] NVARCHAR(4000) NULL, [Supplier] NVARCHAR(4000) NULL, [Ginvno] NVARCHAR(4000) NULL, [ReceivedCash] NVARCHAR(4000) NULL, [SMId] NVARCHAR(4000) NULL, [SmName] NVARCHAR(4000) NULL, [InvTotal] DECIMAL(19,4) NULL, [PurRate] DECIMAL(19,4) NULL, [GrossProfit] DECIMAL(19,4) NULL, [SalesQty] DECIMAL(19,4) NULL, [GstAmt] DECIMAL(19,4) NULL, [SchemeName] NVARCHAR(4000) NULL, [SalesTime] NVARCHAR(4000) NULL, [LDiscAmt] NVARCHAR(4000) NULL, [LDiscType] NVARCHAR(4000) NULL);
INSERT INTO #raw EXEC sp_executesql @__cmd, N'@FromDate DATETIME, @ToDate DATETIME, @DivName NVARCHAR(MAX), @DepName NVARCHAR(MAX), @Supplier NVARCHAR(MAX), @Branch NVARCHAR(MAX)', @FromDate = @FromDate, @ToDate = @ToDate, @DivName = @DivName, @DepName = @DepName, @Supplier = @Supplier, @Branch = @Branch;
DECLARE @tot TABLE ([InvTotal] DECIMAL(19,4), [SalesQty] DECIMAL(19,4), [PurRate] DECIMAL(19,4), [GrossProfit] DECIMAL(19,4), [GstAmt] DECIMAL(19,4), Lines INT);
INSERT INTO @tot SELECT SUM([InvTotal]), SUM([SalesQty]), SUM([PurRate]), SUM([GrossProfit]), SUM([GstAmt]), COUNT(*) FROM #raw;
SELECT N'SiteName' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [SiteName]) x) g CROSS JOIN @tot t;
SELECT N'Supplier' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [Supplier]) x) g CROSS JOIN @tot t;
SELECT N'Division' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [Division]) x) g CROSS JOIN @tot t;
SELECT N'Department' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [Department]) x) g CROSS JOIN @tot t;
SELECT N'CategoryName' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [CategoryName]) x) g CROSS JOIN @tot t;
SELECT N'BrandName' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [BrandName]) x) g CROSS JOIN @tot t;
SELECT N'SmName' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [SmName]) x) g CROSS JOIN @tot t;
SELECT N'SchemeName' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [SchemeName]) x) g CROSS JOIN @tot t;
SELECT N'SalesTime' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [SalesTime]) x) g CROSS JOIN @tot t;
SELECT N'LDiscAmt' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [LDiscAmt]) x) g CROSS JOIN @tot t;
SELECT N'Design' AS Dimension, CASE WHEN ABS(ISNULL(g.[InvTotal],0) - ISNULL(t.[InvTotal],0)) < 0.01 AND ABS(ISNULL(g.[SalesQty],0) - ISNULL(t.[SalesQty],0)) < 0.01 AND ABS(ISNULL(g.[PurRate],0) - ISNULL(t.[PurRate],0)) < 0.01 AND ABS(ISNULL(g.[GrossProfit],0) - ISNULL(t.[GrossProfit],0)) < 0.01 AND ABS(ISNULL(g.[GstAmt],0) - ISNULL(t.[GstAmt],0)) < 0.01 AND g.Lines = t.Lines THEN 'PASS' ELSE 'CHECK' END AS result,
       g.[InvTotal] AS [sum_InvTotal], t.[InvTotal] AS [total_InvTotal], g.[SalesQty] AS [sum_SalesQty], t.[SalesQty] AS [total_SalesQty], g.[PurRate] AS [sum_PurRate], t.[PurRate] AS [total_PurRate], g.[GrossProfit] AS [sum_GrossProfit], t.[GrossProfit] AS [total_GrossProfit], g.[GstAmt] AS [sum_GstAmt], t.[GstAmt] AS [total_GstAmt], g.Lines AS sum_lines, t.Lines AS total_lines
  FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], SUM(Lines) AS Lines FROM (SELECT SUM([InvTotal]) AS [InvTotal], SUM([SalesQty]) AS [SalesQty], SUM([PurRate]) AS [PurRate], SUM([GrossProfit]) AS [GrossProfit], SUM([GstAmt]) AS [GstAmt], COUNT(*) AS Lines FROM #raw GROUP BY [Design]) x) g CROSS JOIN @tot t;
DROP TABLE #raw;

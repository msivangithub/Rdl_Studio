/* SupplierStockMovementDetailed — section "d-customeArticle" exactly as the app runs it (live mode).
   Change the values below, run in SSMS on the ERP database, and compare with the screen / SSRS. */
SET NOCOUNT ON;
DECLARE @Groupwise NVARCHAR(MAX) = N'All';   -- GroupBy
-- "All" of GroupBy = every value of its list (the RDL query has no All branch, as SSRS sends real values)
SET @Groupwise = N'ItemCode,Branchid,PartyName,DivName,SdmName,CatName,ScmName,BrandName,StyleName,SizeOfDress,ColorName,DesName,CRef,S_MRP';
DECLARE @Supplier NVARCHAR(MAX) = N'All';   -- Select Supplier
DECLARE @Bill NVARCHAR(MAX) = N'All';   -- Select Bills
DECLARE @Branch NVARCHAR(MAX) = N'All';   -- Select Site
-- "All" of Select Site = every value of its list (the RDL query has no All branch, as SSRS sends real values)
IF @Branch = N'All' BEGIN
  SET @Branch = N'';
  SELECT @Branch = @Branch + CASE WHEN @Branch = N'' THEN N'' ELSE N',' END + CAST(x.[SiteCode] AS NVARCHAR(4000))
    FROM (Select Id [SiteCode],(Case When Branchid='' Then Name else Branchid End) [SiteName] from Branchmaster where status='s') x WHERE CAST(x.[SiteCode] AS NVARCHAR(4000)) <> N'All';
END
DECLARE @FromDate DATETIME = '2026-11-16';   -- From Date
DECLARE @ToDate DATETIME = '2026-12-15';   -- To Date
DECLARE @__cmd NVARCHAR(MAX) = N'-- First, materialize split results into temp tables
-- CHANGE: Use NVARCHAR(MAX) to match fnSplit return type
DECLARE @GroupwiseItems TABLE (Item NVARCHAR(MAX));
DECLARE @SupplierItems TABLE (Item NVARCHAR(MAX));
DECLARE @BillItems TABLE (Item NVARCHAR(MAX));
DECLARE @BranchItems TABLE (Item NVARCHAR(MAX));
DECLARE @StrSup NVARCHAR(MAX), @StrBill NVARCHAR(MAX);

-- Use temp tables for splits (avoids repeated function calls)
INSERT INTO @GroupwiseItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Groupwise, N'','');  -- Note: N'','' for NVARCHAR delimiter

INSERT INTO @SupplierItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Supplier, N'','');

INSERT INTO @BillItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Bill, N'','');

INSERT INTO @BranchItems 
SELECT DISTINCT Item 
FROM dbo.fnSplit(@Branch, N'','');

-- Set supplier/bill filters
IF EXISTS(SELECT 1 FROM @SupplierItems WHERE Item = ''All'') 
    SET @StrSup = NULL 
ELSE 
    SET @StrSup = @Supplier;
    
IF EXISTS(SELECT 1 FROM @BillItems WHERE Item = ''All'') 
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
    SUM(CASE WHEN CS.Transtype IN (''PI'',''OP'',''MR'') THEN CS.CURQTY ELSE 0 END) AS RECQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN (''BT'') THEN CS.CURQTY ELSE 0 END)) AS EXPQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN (''PIR'',''AGRC'') THEN CS.CURQTY ELSE 0 END)) AS RETURNQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN (''BR'',''BSRV'') THEN CS.CURQTY ELSE 0 END)) AS BRANCHRETQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN (''POS'',''SI'') THEN CS.CURQTY ELSE 0 END)) AS POSQTY,
    SUM(CASE WHEN CS.Transtype IN (''SRV'',''SRV'') THEN CS.CURQTY ELSE 0 END) AS POSRETQTY,
    SUM(CASE WHEN CS.Transtype IN (''EST'') THEN CS.CURQTY ELSE 0 END) AS EXCESSQTY,
    ABS(SUM(CASE WHEN CS.Transtype IN (''STS'') THEN CS.CURQTY ELSE 0 END)) AS SHORTQTY,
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
    CASE WHEN BM.Unit = ''Warehouse'' THEN ''1'' ELSE ''0'' END AS Type,
    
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
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''Itemcode'') THEN TS.Itemcode + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''Branchid'') THEN BM.Branchid + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''PartyName'') THEN FI.PartyName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''DivName'') THEN FI.DivName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''SDMName'') THEN FI.SDMName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''CatName'') THEN FI.CatName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''SCMName'') THEN FI.SCMName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''BrandName'') THEN FI.BrandName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''StyleName'') THEN FI.StyleName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''SizeOfDress'') THEN FI.SizeOfDress + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''ColorName'') THEN FI.ColorName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''DesName'') THEN FI.DesName + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''CRef'') THEN FI.Verticle1 + '' ~ '' ELSE '''' END +
    CASE WHEN EXISTS(SELECT 1 FROM @GroupwiseItems WHERE Item = ''S_MRP'') THEN CONVERT(NVARCHAR(50), CONVERT(MONEY, FI.S_MRP)) ELSE '''' END AS [customeArticle],
    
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
IF OBJECT_ID(''tempdb..#FilteredItems'') IS NOT NULL DROP TABLE #FilteredItems;
IF OBJECT_ID(''tempdb..#TransactionSummary'') IS NOT NULL DROP TABLE #TransactionSummary;';
CREATE TABLE #raw ([Branchid] NVARCHAR(4000) NULL, [itemcode] NVARCHAR(4000) NULL, [PartyName] NVARCHAR(4000) NULL, [MNID] NVARCHAR(4000) NULL, [Type] NVARCHAR(4000) NULL, [OPQTY] DECIMAL(19,4) NULL, [OPVALUE] DECIMAL(19,4) NULL, [OPMRPVALUE] DECIMAL(19,4) NULL, [RECQTY] DECIMAL(19,4) NULL, [RECVALUE] DECIMAL(19,4) NULL, [RECMRPVALUE] DECIMAL(19,4) NULL, [EXPQTY] DECIMAL(19,4) NULL, [EXPVALUE] DECIMAL(19,4) NULL, [EXPMRPVALUE] DECIMAL(19,4) NULL, [RETURNQTY] DECIMAL(19,4) NULL, [RETURNVALUE] DECIMAL(19,4) NULL, [RETURNMRPVALUE] DECIMAL(19,4) NULL, [BRANCHRETQTY] DECIMAL(19,4) NULL, [BRANCHRETVALUE] DECIMAL(19,4) NULL, [BRANCHRETMRPVALUE] DECIMAL(19,4) NULL, [POSQTY] DECIMAL(19,4) NULL, [POSVALUE] DECIMAL(19,4) NULL, [POSMRPVALUE] DECIMAL(19,4) NULL, [POSRETQTY] DECIMAL(19,4) NULL, [POSRETVALUE] DECIMAL(19,4) NULL, [POSRETMRPVALUE] DECIMAL(19,4) NULL, [EXCESSQTY] DECIMAL(19,4) NULL, [EXCESSVALUE] DECIMAL(19,4) NULL, [EXCESSMRPVALUE] DECIMAL(19,4) NULL, [SHORTQTY] DECIMAL(19,4) NULL, [SHORTVALUE] DECIMAL(19,4) NULL, [SHORTMRPVALUE] DECIMAL(19,4) NULL, [BALQTY] DECIMAL(19,4) NULL, [BALVALUE] DECIMAL(19,4) NULL, [BALMRPVALUE] DECIMAL(19,4) NULL, [customeArticle] NVARCHAR(4000) NULL, [Refno] NVARCHAR(4000) NULL, [EntryDate] NVARCHAR(4000) NULL, [Age] NVARCHAR(4000) NULL);
INSERT INTO #raw EXEC sp_executesql @__cmd, N'@Groupwise NVARCHAR(MAX), @Supplier NVARCHAR(MAX), @Bill NVARCHAR(MAX), @Branch NVARCHAR(MAX), @FromDate DATETIME, @ToDate DATETIME', @Groupwise = @Groupwise, @Supplier = @Supplier, @Bill = @Bill, @Branch = @Branch, @FromDate = @FromDate, @ToDate = @ToDate;
SELECT ISNULL(CAST([customeArticle] AS NVARCHAR(4000)), N'NA') AS Member, CAST(SUM([OPQTY]) AS DECIMAL(19,4)) AS [OPQTY], CAST(SUM([OPVALUE]) AS DECIMAL(19,4)) AS [OPVALUE], CAST(SUM([OPMRPVALUE]) AS DECIMAL(19,4)) AS [OPMRPVALUE], CAST(SUM([RECQTY]) AS DECIMAL(19,4)) AS [RECQTY], CAST(SUM([RECVALUE]) AS DECIMAL(19,4)) AS [RECVALUE], CAST(SUM([RECMRPVALUE]) AS DECIMAL(19,4)) AS [RECMRPVALUE], CAST(SUM([EXPQTY]) AS DECIMAL(19,4)) AS [EXPQTY], CAST(SUM([EXPVALUE]) AS DECIMAL(19,4)) AS [EXPVALUE], CAST(SUM([EXPMRPVALUE]) AS DECIMAL(19,4)) AS [EXPMRPVALUE], CAST(SUM([RETURNQTY]) AS DECIMAL(19,4)) AS [RETURNQTY], CAST(SUM([RETURNVALUE]) AS DECIMAL(19,4)) AS [RETURNVALUE], CAST(SUM([RETURNMRPVALUE]) AS DECIMAL(19,4)) AS [RETURNMRPVALUE], CAST(SUM([BRANCHRETQTY]) AS DECIMAL(19,4)) AS [BRANCHRETQTY], CAST(SUM([BRANCHRETVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETVALUE], CAST(SUM([BRANCHRETMRPVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETMRPVALUE], CAST(SUM([POSQTY]) AS DECIMAL(19,4)) AS [POSQTY], CAST(SUM([POSVALUE]) AS DECIMAL(19,4)) AS [POSVALUE], CAST(SUM([POSMRPVALUE]) AS DECIMAL(19,4)) AS [POSMRPVALUE], CAST(SUM([POSRETQTY]) AS DECIMAL(19,4)) AS [POSRETQTY], CAST(SUM([POSRETVALUE]) AS DECIMAL(19,4)) AS [POSRETVALUE], CAST(SUM([POSRETMRPVALUE]) AS DECIMAL(19,4)) AS [POSRETMRPVALUE], CAST(SUM([EXCESSQTY]) AS DECIMAL(19,4)) AS [EXCESSQTY], CAST(SUM([EXCESSVALUE]) AS DECIMAL(19,4)) AS [EXCESSVALUE], CAST(SUM([EXCESSMRPVALUE]) AS DECIMAL(19,4)) AS [EXCESSMRPVALUE], CAST(SUM([SHORTQTY]) AS DECIMAL(19,4)) AS [SHORTQTY], CAST(SUM([SHORTVALUE]) AS DECIMAL(19,4)) AS [SHORTVALUE], CAST(SUM([SHORTMRPVALUE]) AS DECIMAL(19,4)) AS [SHORTMRPVALUE], CAST(SUM([BALQTY]) AS DECIMAL(19,4)) AS [BALQTY], CAST(SUM([BALVALUE]) AS DECIMAL(19,4)) AS [BALVALUE], CAST(SUM([BALMRPVALUE]) AS DECIMAL(19,4)) AS [BALMRPVALUE], COUNT(*) AS Lines FROM #raw GROUP BY [customeArticle];
SELECT ISNULL(CAST([customeArticle] AS NVARCHAR(4000)), N'NA') AS Member, ISNULL(CAST([Branchid] AS NVARCHAR(4000)), N'NA') AS Sub, CAST(SUM([OPQTY]) AS DECIMAL(19,4)) AS [OPQTY], CAST(SUM([OPVALUE]) AS DECIMAL(19,4)) AS [OPVALUE], CAST(SUM([OPMRPVALUE]) AS DECIMAL(19,4)) AS [OPMRPVALUE], CAST(SUM([RECQTY]) AS DECIMAL(19,4)) AS [RECQTY], CAST(SUM([RECVALUE]) AS DECIMAL(19,4)) AS [RECVALUE], CAST(SUM([RECMRPVALUE]) AS DECIMAL(19,4)) AS [RECMRPVALUE], CAST(SUM([EXPQTY]) AS DECIMAL(19,4)) AS [EXPQTY], CAST(SUM([EXPVALUE]) AS DECIMAL(19,4)) AS [EXPVALUE], CAST(SUM([EXPMRPVALUE]) AS DECIMAL(19,4)) AS [EXPMRPVALUE], CAST(SUM([RETURNQTY]) AS DECIMAL(19,4)) AS [RETURNQTY], CAST(SUM([RETURNVALUE]) AS DECIMAL(19,4)) AS [RETURNVALUE], CAST(SUM([RETURNMRPVALUE]) AS DECIMAL(19,4)) AS [RETURNMRPVALUE], CAST(SUM([BRANCHRETQTY]) AS DECIMAL(19,4)) AS [BRANCHRETQTY], CAST(SUM([BRANCHRETVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETVALUE], CAST(SUM([BRANCHRETMRPVALUE]) AS DECIMAL(19,4)) AS [BRANCHRETMRPVALUE], CAST(SUM([POSQTY]) AS DECIMAL(19,4)) AS [POSQTY], CAST(SUM([POSVALUE]) AS DECIMAL(19,4)) AS [POSVALUE], CAST(SUM([POSMRPVALUE]) AS DECIMAL(19,4)) AS [POSMRPVALUE], CAST(SUM([POSRETQTY]) AS DECIMAL(19,4)) AS [POSRETQTY], CAST(SUM([POSRETVALUE]) AS DECIMAL(19,4)) AS [POSRETVALUE], CAST(SUM([POSRETMRPVALUE]) AS DECIMAL(19,4)) AS [POSRETMRPVALUE], CAST(SUM([EXCESSQTY]) AS DECIMAL(19,4)) AS [EXCESSQTY], CAST(SUM([EXCESSVALUE]) AS DECIMAL(19,4)) AS [EXCESSVALUE], CAST(SUM([EXCESSMRPVALUE]) AS DECIMAL(19,4)) AS [EXCESSMRPVALUE], CAST(SUM([SHORTQTY]) AS DECIMAL(19,4)) AS [SHORTQTY], CAST(SUM([SHORTVALUE]) AS DECIMAL(19,4)) AS [SHORTVALUE], CAST(SUM([SHORTMRPVALUE]) AS DECIMAL(19,4)) AS [SHORTMRPVALUE], CAST(SUM([BALQTY]) AS DECIMAL(19,4)) AS [BALQTY], CAST(SUM([BALVALUE]) AS DECIMAL(19,4)) AS [BALVALUE], CAST(SUM([BALMRPVALUE]) AS DECIMAL(19,4)) AS [BALMRPVALUE], COUNT(*) AS Lines FROM #raw GROUP BY [customeArticle], [Branchid];
DROP TABLE #raw;

// SQL for the SDashBoard report, taken from SDashBoard.rdl.
// DataSet1 is the RDL query with three changes, each marked "CHANGE":
//   1. dates arrive as ERP integers already (see erpDate.js) instead of calling dbo.englishHBS inline
//   2. the invoice hour handles times stored as '09:27:22 AM' (the RDL put those sales at hour 00)
//   3. optional item fallback: ItemProperties first, then Mya_ItemDetails (ITEM_FALLBACK=1)
// Filters use parameter lists instead of dbo.fnSplit, so the read-only login needs no EXECUTE rights.

/** DataSet2: sites */
export const SITES = `Select Id [SiteCode], Branchid [SiteName] from Branchmaster where Status='S' order by Id`;

/** DataSet3: divisions */
export const DIVISIONS = `Select Divuid [value], DivName [label] from DivisionMaster where Status='S' order by DivName`;

/** DataSet4: departments */
export const DEPARTMENTS = `Select Sdmuid [value], Sdmname [label] from Sec_Depmaster where Status='S' order by Sdmname`;

/** DataSet5: suppliers */
export const SUPPLIERS = `Select Vend_uid [value], Vend_Name [label] from vendormaster where Status_id='S' order by Vend_Name`;

const inList = (col, names) => (names.length ? `AND ${col} IN (${names.map((n) => '@' + n).join(',')})` : '');

/**
 * DataSet1. `lists` holds the parameter names already bound for each multi-value filter
 * (empty array = All, like the RDL's 'All' check).
 */
export function dataset1({ itemFallback, fallbackTable, lists }) {
  // CHANGE 3: item attributes, item master first, then the fallback table
  const it = (col) => (itemFallback ? `COALESCE(it.${col}, md.${col})` : `it.${col}`);
  const itemJoin = itemFallback
    ? `LEFT JOIN ItemProperties it ON it.Itemcode = A.itemcode
LEFT JOIN ${fallbackTable} md ON md.Itemcode = A.itemcode AND it.Itemcode IS NULL`
    : `INNER JOIN ItemProperties it ON it.Itemcode = A.itemcode`;
  const itemExists = itemFallback ? `AND (it.Itemcode IS NOT NULL OR md.Itemcode IS NOT NULL)` : '';

  // CHANGE 2: hour of the invoice, '09:27:22 AM', '21:05:00' and '21:05' all work (SQL Server 2008 compatible)
  const hour = `CASE WHEN ISDATE(M.invtime) = 1
            THEN RIGHT('0' + CAST(DATEPART(hour, CAST(M.invtime AS datetime)) AS varchar(2)), 2)
            ELSE '00' END`;

  const part = (sign, from, where) => `
    SELECT M.Branchid, M.GInvno, M.Invdate AS [Date], i.itemcode, M.ReceivedCash,
        ${sign}SUM(Line_Total) AS invtotal,
        ${sign}SUM(i.qty) AS [SalesQty],
        ${sign}SUM(I.Line_tax_Amt) AS [GstAmt],
        I.Refno AS [Sm],
        ISNULL(I.Profit_CostID, '') AS [Profit_CostId],
        ${hour} AS [SalesTime],
        I.Line_dis_type AS [LDiscType],
        I.Line_dis_amt AS [LDiscAmt]
    ${from}
    WHERE ${where}
        AND inv_status = 'S'
        AND M.invdate BETWEEN @intFromDate AND @intToDate
    GROUP BY M.Ginvno, M.ReceivedCash, M.Branchid, i.itemcode, M.Invdate,
             I.RefNo, ISNULL(I.Profit_CostID, ''), I.Line_dis_type, I.Line_dis_amt, M.invtime`;

  return `
SELECT
    A.Date AS [Date],
    A.Branchid AS [SiteCode],
    B.Branchid AS [SiteName],
    ${it('DivName')} AS [Division],
    ${it('SDMName')} AS [Department],
    ${it('CatName')} AS [CategoryName],
    ${it('BrandName')} AS [BrandName],
    ${it('DesName')} AS [Design],
    ${it('PartyName')} AS [Supplier],
    ISNULL(S.SRepName, 'NA') AS [SmName],
    SUM(invTotal) AS InvTotal,
    SUM(A.SalesQty * ${it('drate')}) AS PurRate,
    (SUM(invTotal) - SUM(A.SalesQty * ${it('drate')})) AS [GrossProfit],
    SUM(SalesQty) AS [SalesQty],
    SUM(GstAmt) AS [GstAmt],
    UPPER(ISNULL(Sch.SchemeName, 'Non Promo')) AS [SchemeName],
    A.SalesTime AS [SalesTime],
    LDiscAmt,
    LDiscType
FROM (${part('', `FROM M_SalesInvoice M WITH (NOLOCK)
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON M.GInvno = I.Tranno`, `Transtype IN ('POS', 'SI')`)}

    UNION ALL
${part('-', `FROM M_SalesInvoice M WITH (NOLOCK)
    INNER JOIN M_SalesReturns R WITH (NOLOCK) ON M.Ginvno = R.RefNo
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON R.SrId = I.Tranno`, `Transtype = 'SRV' AND R.RefNo <> ''`)}
) AS A
INNER JOIN BranchMaster B WITH (NOLOCK) ON B.ID = A.Branchid
${itemJoin}
LEFT OUTER JOIN SalesRepMaster S ON S.srepid = A.Sm
LEFT OUTER JOIN SchemeMaster Sch ON Sch.SchemId = A.Profit_CostId
WHERE 1 = 1
    ${itemExists}
    ${inList('B.Id', lists.branch)}
    ${inList(it('Divuid'), lists.div)}
    ${inList(it('SDMUid'), lists.dep)}
    ${inList(it('partycode'), lists.sup)}
GROUP BY Ginvno, ReceivedCash, A.Branchid, B.Branchid, ${it('SDMName')}, A.Date,
         ${it('DivName')}, ${it('CatName')}, it.SCMName, ${it('BrandName')}, it.SizeOfDress,
         ${it('DesName')}, it.StyleName, it.ColorName, ${it('PartyName')}, S.SMId,
         S.SRepName, Sch.SchemeName, A.SalesTime, LDiscAmt, LDiscType`;
}

// ---------------------------------------------------------------------------------------------
// Section building blocks. Every section starts from the same DataSet1 rows (CTE d1), normalises
// them (ds), adds the line-level helpers (dx) and then runs its own small aggregate.

/** WITH d1 (DataSet1) , ds (normalised), dx (+ sign, item discount, true GP) */
export function withDx(opts) {
  return `WITH d1 AS (${dataset1(opts)}
),
ds AS (
  SELECT [Date],
    ISNULL(SiteName, 'NA') AS SiteName, ISNULL(Division, 'NA') AS Division, ISNULL(Department, 'NA') AS Department,
    ISNULL(CategoryName, 'NA') AS CategoryName, ISNULL(BrandName, 'NA') AS BrandName, ISNULL(Design, 'NA') AS Design,
    ISNULL(Supplier, 'NA') AS Supplier, ISNULL(SmName, 'NA') AS SmName, ISNULL(SchemeName, 'NON PROMO') AS SchemeName,
    ISNULL(SalesTime, '00') AS SalesTime,
    CAST(ISNULL(LDiscAmt, 0) AS decimal(19,4)) AS LDiscAmt,
    CASE WHEN ISNULL(LDiscAmt, 0) = 0 THEN 'None' WHEN UPPER(LTRIM(RTRIM(LDiscType))) IN ('P', '%') THEN '%' ELSE 'Amt' END AS LDiscType,
    CAST(ISNULL(SalesQty, 0) AS decimal(19,4)) AS SalesQty, CAST(ISNULL(InvTotal, 0) AS decimal(19,4)) AS InvTotal,
    CAST(ISNULL(PurRate, 0) AS decimal(19,4)) AS PurRate, CAST(ISNULL(GrossProfit, 0) AS decimal(19,4)) AS GrossProfit,
    CAST(ISNULL(GstAmt, 0) AS decimal(19,4)) AS GstAmt
  FROM d1
),
dx AS (
  SELECT ds.*,
    CASE WHEN SalesQty < 0 OR InvTotal < 0 THEN -1 ELSE 1 END AS Sgn,
    CAST(CASE WHEN LDiscType = '%' AND LDiscAmt > 0 AND LDiscAmt < 99.5 THEN ABS(InvTotal) / (1 - LDiscAmt / 100.0) - ABS(InvTotal)
              WHEN LDiscType = 'Amt' THEN CASE WHEN LDiscAmt < ABS(InvTotal) * 3 THEN LDiscAmt ELSE ABS(InvTotal) * 3 END
              ELSE 0 END AS float) AS Disc,
    InvTotal - GstAmt - PurRate AS TrueGP
  FROM ds
)`;
}

/** item discount depth of a line */
export const DEPTH = `CASE WHEN ABS(InvTotal) + Disc > 0 THEN Disc / (ABS(InvTotal) + Disc) ELSE 0 END`;

/** the additive measures every section returns (ratios are derived on screen) */
export const M = `SUM(SalesQty) AS q, SUM(InvTotal) AS n, SUM(PurRate) AS c, SUM(GrossProfit) AS g, SUM(GstAmt) AS t,
  SUM(Disc * Sgn) AS dv,
  SUM(CASE WHEN Sgn < 0 THEN ABS(SalesQty) ELSE 0 END) AS rq, SUM(CASE WHEN Sgn < 0 THEN ABS(InvTotal) ELSE 0 END) AS rv,
  SUM(CASE WHEN Sgn > 0 THEN SalesQty ELSE 0 END) AS oq, SUM(CASE WHEN Sgn > 0 THEN InvTotal ELSE 0 END) AS ov,
  COUNT(*) AS l,
  SUM(CASE WHEN Sgn > 0 AND TrueGP < 0 THEN 1 ELSE 0 END) AS neg, SUM(CASE WHEN Sgn > 0 AND TrueGP < 0 THEN TrueGP ELSE 0 END) AS negv`;

/** grouping expression(s) for a dashboard field */
export const DIM = {
  SiteName: ['SiteName'], Supplier: ['Supplier'], Division: ['Division'], Department: ['Department'],
  CategoryName: ['CategoryName'], BrandName: ['BrandName'], Design: ['Design'], SmName: ['SmName'],
  SchemeName: ['SchemeName'], SalesTime: ['SalesTime'], LDisc: ['LDiscType', 'LDiscAmt'], Date: ['[Date]'],
};

/** Raw invoiced total straight from the invoice tables (no item / salesman joins): the control figure. */
export function controlTotal({ lists }) {
  const br = lists.branch.length ? `AND M.Branchid IN (${lists.branch.map((n) => '@' + n).join(',')})` : '';
  return `
SELECT
  (SELECT ISNULL(SUM(I.Line_Total), 0) FROM M_SalesInvoice M WITH (NOLOCK) INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON M.GInvno = I.Tranno
    WHERE Transtype IN ('POS', 'SI') AND inv_status = 'S' AND M.invdate BETWEEN @intFromDate AND @intToDate ${br})
  -
  (SELECT ISNULL(SUM(I.Line_Total), 0) FROM M_SalesInvoice M WITH (NOLOCK) INNER JOIN M_SalesReturns R WITH (NOLOCK) ON M.Ginvno = R.RefNo
    INNER JOIN GlobalInvtransaction I WITH (NOLOCK) ON R.SrId = I.Tranno
    WHERE Transtype = 'SRV' AND R.RefNo <> '' AND inv_status = 'S' AND M.invdate BETWEEN @intFromDate AND @intToDate ${br}) AS n`;
}

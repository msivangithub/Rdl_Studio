/* SupplierStockMovementDetailed — filter list "Bill" (dataset DataSet5), filled from Supplier.
   The app runs this each time Supplier changes. Multi-value parents arrive as one comma list. */
SET NOCOUNT ON;
DECLARE @Supplier NVARCHAR(MAX) = N'All';
SELECT ID,REF,LABEL FROM 
(
SELECT 'ALL' ID , 'ALL' REF, 'ALL' LABEL
UNION ALL
select PIID ID ,REFNO,Ven_CashID from M_PurchaseInvoice WHERE PISTATUS='S'
UNION ALL
select MRID,REFNO,Ven_CashID From M_Materialreceipt WHERE MRSTATUS='S'
) AS A WHERE CAST(a.LABEL AS NVARCHAR(100)) IN (SELECT Item FROM dbo.fnSplit(@Supplier, ','));

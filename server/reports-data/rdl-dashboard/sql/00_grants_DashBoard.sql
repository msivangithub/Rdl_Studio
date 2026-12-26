/* DashBoard — rights for the app's login. RUN ON: the ERP database, as a DBA (once).
   The app reads with a read-only login (db_datareader). This report's SQL also calls these functions,
   which need EXECUTE (scalar) or SELECT (table-valued). Without them the page shows the SQL Server
   "permission denied" message for this report.
   Not needed for dbo.englishHBS / dbo.ConvertHBSDate when ERP_DATE_MODE is yyyymmdd or days: the app then
   replaces those calls with plain SQL. */
DECLARE @user SYSNAME = N'Retail_ReadUser';   -- the app's database user (MSSQL_USER in server/.env)
DECLARE @sql NVARCHAR(MAX) = N'';
SELECT @sql = @sql + N'GRANT ' + CASE WHEN o.type IN ('IF', 'TF') THEN N'SELECT' ELSE N'EXECUTE' END
     + N' ON ' + QUOTENAME(SCHEMA_NAME(o.schema_id)) + N'.' + QUOTENAME(o.name) + N' TO ' + QUOTENAME(@user) + N';' + NCHAR(10)
  FROM sys.objects o
 WHERE o.schema_id = SCHEMA_ID(N'dbo') AND o.type IN ('FN', 'FS', 'IF', 'TF')
   AND o.name IN (N'englishHBS', N'udf_NumberToCurrency', N'ConvertHBSDate', N'fnSplit');
PRINT @sql;   -- what is granted
EXEC sp_executesql @sql;

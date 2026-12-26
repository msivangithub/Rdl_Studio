/* CLIQinteliQ — pull job for dataset "sales" from SDashBoard. RUN ON: the DASHBOARD tenant database. Created DISABLED. */
SET NOCOUNT ON;
MERGE pool.SyncJob AS t USING (VALUES
 (N'ANAND — sales from SDashBoard', N'sql', N'sales', N'ANAND', N'SELECT * FROM rcq.vw_cliq_sales_SDashBoard WHERE month >= CONVERT(CHAR(7), DATEADD(MONTH, -1, CAST(LEFT(@since, 7) + ''-01'' AS DATE)), 126)', N'scope', 900, N'month', 0, N'from RDL Studio: SDashBoard')
) AS s(Name, Kind, Dataset, SourceName, CommandText, LoadMode, IntervalSeconds, WatermarkField, IsEnabled, Notes) ON t.Name = s.Name
WHEN MATCHED THEN UPDATE SET Kind = s.Kind, Dataset = s.Dataset, SourceName = s.SourceName, CommandText = s.CommandText, LoadMode = s.LoadMode, IntervalSeconds = s.IntervalSeconds, WatermarkField = s.WatermarkField, Notes = s.Notes
WHEN NOT MATCHED THEN INSERT(Name, Kind, Dataset, SourceName, CommandText, LoadMode, IntervalSeconds, WatermarkField, IsEnabled, Notes)
  VALUES(s.Name, s.Kind, s.Dataset, s.SourceName, s.CommandText, s.LoadMode, s.IntervalSeconds, s.WatermarkField, s.IsEnabled, s.Notes);
GO

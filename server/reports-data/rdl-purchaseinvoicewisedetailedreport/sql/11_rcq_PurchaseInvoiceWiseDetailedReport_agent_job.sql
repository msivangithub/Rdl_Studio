/* CLIQinteliQ — SQL Agent job for PurchaseInvoiceWiseDetailedReport. RUN ON: the ERP server, as sysadmin (msdb). Change @db to your ERP database.
   Every 15 minutes: refresh the last 2 days. Nightly at 02:15: refresh the last 35 days (late edits, returns). */
USE msdb;
GO
DECLARE @db SYSNAME; SET @db = N'ERP_DATABASE_NAME';
IF EXISTS (SELECT 1 FROM msdb.dbo.sysjobs WHERE name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh') EXEC msdb.dbo.sp_delete_job @job_name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh';
EXEC msdb.dbo.sp_add_job @job_name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh', @enabled = 1, @description = N'CLIQinteliQ micro tables for PurchaseInvoiceWiseDetailedReport';
EXEC msdb.dbo.sp_add_jobstep @job_name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh', @step_name = N'recent', @subsystem = N'TSQL', @database_name = @db,
     @command = N'IF DATEPART(HOUR, GETDATE()) = 2 AND DATEPART(MINUTE, GETDATE()) < 30 EXEC rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh @Days = 35; ELSE EXEC rcq.usp_PurchaseInvoiceWiseDetailedReport_Refresh @Days = 2;';
EXEC msdb.dbo.sp_add_jobschedule @job_name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh', @name = N'every 15 minutes', @freq_type = 4, @freq_interval = 1,
     @freq_subday_type = 4, @freq_subday_interval = 15, @active_start_time = 000500;
EXEC msdb.dbo.sp_add_jobserver @job_name = N'CLIQ PurchaseInvoiceWiseDetailedReport refresh';
GO

/* =====================================================================================================
   RC26masterDB: report definitions (nothing is lost on a reinstall)
   Every converted report lives on disk in server/reports-data/<id>/ (report.json, the RDL, the SQL pack:
   micro tables, procedures, views, agent job, section SQL, tally check). This script keeps a copy of all of
   it in the master database:

     webapp.ReportDefinition         one row per report: report.json (what the app runs) + the original RDL
     webapp.ReportDefinitionFile     every other file of the report folder (SQL pack, sections, docs)
     webapp.ReportDefinitionHistory  every earlier version of report.json (each save / Report Designer edit)

   The app writes both disk and database when RDL Studio or the Report Designer saves. At start-up a row that
   is newer than the file on disk (or whose folder is missing) is written back to disk, so a reinstall gets
   every report back (UpdatedAt is kept in UTC by the procedures). Tools: npm run reports:push (disk -> database), npm run reports:pull (database -> disk).

   Works on SQL Server 2008 R2 and newer (no THROW, CREATE OR ALTER, ISJSON, TRY_CONVERT, IIF, CONCAT).
   Run once on RC26masterDB as a DBA (safe to run again: it only adds what is missing and replaces the
   procedures). At the end, change @AppUser to the master login the app uses (MASTER_USER in server/.env).
   The app also runs it at start-up when MASTER_ADMIN_USER (or MASTER_USER) may create tables.
   ===================================================================================================== */
SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_NULLS ON; SET ANSI_PADDING ON; SET ANSI_WARNINGS ON; SET ARITHABORT ON; SET CONCAT_NULL_YIELDS_NULL ON;

IF SCHEMA_ID(N'webapp') IS NULL EXEC(N'CREATE SCHEMA webapp');

IF OBJECT_ID(N'webapp.ReportDefinition', N'U') IS NULL
CREATE TABLE webapp.ReportDefinition (
  Id          int IDENTITY(1, 1) NOT NULL CONSTRAINT PK_ReportDefinition PRIMARY KEY,
  ReportId    nvarchar(200)  NOT NULL CONSTRAINT UQ_ReportDefinition_ReportId UNIQUE,  -- e.g. rdl-supplierstockmovementdetailed
  ReportName  nvarchar(500)  NOT NULL,
  ReportJson  nvarchar(max)  NOT NULL,                                                 -- full report.json
  SourceRdl   nvarchar(max)  NULL,                                                     -- the original RDL (or .sql) as uploaded
  SourceName  nvarchar(260)  NULL,                                                     -- source.rdl / source.sql
  Version     int            NOT NULL CONSTRAINT DF_ReportDefinition_Version DEFAULT (1),
  IsDeleted   bit            NOT NULL CONSTRAINT DF_ReportDefinition_Deleted DEFAULT (0),
  CreatedAt   datetime       NOT NULL CONSTRAINT DF_ReportDefinition_Created DEFAULT (GETDATE()),
  UpdatedAt   datetime       NOT NULL CONSTRAINT DF_ReportDefinition_Updated DEFAULT (GETDATE()),
  CreatedBy   nvarchar(200)  NULL,
  UpdatedBy   nvarchar(200)  NULL);

IF OBJECT_ID(N'webapp.ReportDefinitionFile', N'U') IS NULL
CREATE TABLE webapp.ReportDefinitionFile (
  ReportId    nvarchar(200)  NOT NULL,
  FilePath    nvarchar(250)  NOT NULL,                  -- path inside the report folder, e.g. sql/10_rcq_X_micro.sql (key: 200 + 250 chars = 900 bytes)
  Content     nvarchar(max)  NOT NULL,
  UpdatedAt   datetime       NOT NULL CONSTRAINT DF_ReportDefinitionFile_Updated DEFAULT (GETDATE()),
  CONSTRAINT PK_ReportDefinitionFile PRIMARY KEY (ReportId, FilePath));

IF OBJECT_ID(N'webapp.ReportDefinitionHistory', N'U') IS NULL
CREATE TABLE webapp.ReportDefinitionHistory (
  HistoryId   int IDENTITY(1, 1) NOT NULL CONSTRAINT PK_ReportDefinitionHistory PRIMARY KEY,
  ReportId    nvarchar(200)  NOT NULL,
  ReportName  nvarchar(500)  NOT NULL,
  Version     int            NOT NULL,
  ReportJson  nvarchar(max)  NOT NULL,
  SavedAt     datetime       NOT NULL,
  SavedBy     nvarchar(200)  NULL,
  ReplacedAt  datetime       NOT NULL CONSTRAINT DF_ReportDefinitionHistory_Replaced DEFAULT (GETDATE()),
  ReplacedBy  nvarchar(200)  NULL,
  Note        nvarchar(400)  NULL);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_ReportDefinitionHistory_Report' AND object_id = OBJECT_ID(N'webapp.ReportDefinitionHistory'))
  CREATE INDEX IX_ReportDefinitionHistory_Report ON webapp.ReportDefinitionHistory (ReportId, HistoryId);
GO

/* ---- list: every report (no big columns) ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_List', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_List AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_List
  @IncludeDeleted bit = 0
AS
BEGIN
  SET NOCOUNT ON;
  SELECT d.ReportId, d.ReportName, d.SourceName, d.Version, d.IsDeleted, d.CreatedAt, d.UpdatedAt, d.CreatedBy, d.UpdatedBy,
         DATEDIFF(second, '19700101', d.UpdatedAt) AS UpdatedEpoch,
         (SELECT COUNT(*) FROM webapp.ReportDefinitionFile f WHERE f.ReportId = d.ReportId) AS Files
    FROM webapp.ReportDefinition d
   WHERE @IncludeDeleted = 1 OR d.IsDeleted = 0
   ORDER BY d.ReportName;
END;
GO

/* ---- one report: the definition, then its files ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_Get', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_Get AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_Get
  @ReportId nvarchar(200),
  @WithFiles bit = 1
AS
BEGIN
  SET NOCOUNT ON;
  SELECT ReportId, ReportName, ReportJson, SourceRdl, SourceName, Version, IsDeleted, CreatedAt, UpdatedAt, CreatedBy, UpdatedBy,
         DATEDIFF(second, '19700101', UpdatedAt) AS UpdatedEpoch
    FROM webapp.ReportDefinition WHERE ReportId = @ReportId;
  IF @WithFiles = 1
    SELECT FilePath, Content, UpdatedAt FROM webapp.ReportDefinitionFile WHERE ReportId = @ReportId ORDER BY FilePath;
  ELSE
    SELECT TOP 0 CAST(N'' AS nvarchar(250)) AS FilePath, CAST(N'' AS nvarchar(max)) AS Content, GETDATE() AS UpdatedAt;
END;
GO

/* ---- save: insert or update; the version it replaces goes to the history table ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_Save', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_Save AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_Save
  @ReportId   nvarchar(200),
  @ReportName nvarchar(500),
  @ReportJson nvarchar(max),
  @SourceRdl  nvarchar(max) = NULL,     -- NULL keeps the stored RDL
  @SourceName nvarchar(260) = NULL,
  @By         nvarchar(200) = NULL,
  @Note       nvarchar(400) = NULL,
  @UpdatedAt  datetime = NULL           -- UTC. reports:push keeps the file's own time; NULL = now
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  IF @ReportId IS NULL OR LEN(@ReportId) = 0 OR @ReportJson IS NULL OR LEN(@ReportJson) < 2
  BEGIN RAISERROR (N'ReportId and ReportJson are required', 16, 1); RETURN; END;
  DECLARE @now datetime; SET @now = ISNULL(@UpdatedAt, GETUTCDATE());   -- UTC, compared with the files' times
  BEGIN TRAN;
    IF EXISTS (SELECT 1 FROM webapp.ReportDefinition WITH (UPDLOCK, HOLDLOCK) WHERE ReportId = @ReportId)
    BEGIN
      INSERT webapp.ReportDefinitionHistory (ReportId, ReportName, Version, ReportJson, SavedAt, SavedBy, ReplacedBy, Note)
        SELECT ReportId, ReportName, Version, ReportJson, UpdatedAt, UpdatedBy, @By, @Note FROM webapp.ReportDefinition WHERE ReportId = @ReportId
           AND ReportJson <> @ReportJson;   -- an unchanged push adds no history
      UPDATE webapp.ReportDefinition
         SET ReportName = @ReportName, ReportJson = @ReportJson,
             SourceRdl = ISNULL(@SourceRdl, SourceRdl), SourceName = ISNULL(@SourceName, SourceName),
             Version = Version + CASE WHEN ReportJson <> @ReportJson THEN 1 ELSE 0 END,
             IsDeleted = 0, UpdatedAt = @now, UpdatedBy = @By
       WHERE ReportId = @ReportId;
    END
    ELSE
      INSERT webapp.ReportDefinition (ReportId, ReportName, ReportJson, SourceRdl, SourceName, CreatedAt, UpdatedAt, CreatedBy, UpdatedBy)
      VALUES (@ReportId, @ReportName, @ReportJson, @SourceRdl, @SourceName, @now, @now, @By, @By);
  COMMIT;
  SELECT ReportId, Version, UpdatedAt, DATEDIFF(second, '19700101', UpdatedAt) AS UpdatedEpoch FROM webapp.ReportDefinition WHERE ReportId = @ReportId;
END;
GO

/* ---- one file of the report folder (SQL pack, section SQL, docs) ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_SaveFile', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_SaveFile AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_SaveFile
  @ReportId nvarchar(200),
  @FilePath nvarchar(250),
  @Content  nvarchar(max)
AS
BEGIN
  SET NOCOUNT ON;
  IF @FilePath IS NULL OR LEN(@FilePath) = 0 OR CHARINDEX(N'..', @FilePath) > 0 OR LEFT(@FilePath, 1) IN (N'/', N'\')
  BEGIN RAISERROR (N'Bad file path', 16, 1); RETURN; END;
  UPDATE webapp.ReportDefinitionFile SET Content = ISNULL(@Content, N''), UpdatedAt = GETUTCDATE() WHERE ReportId = @ReportId AND FilePath = @FilePath;
  IF @@ROWCOUNT = 0
    INSERT webapp.ReportDefinitionFile (ReportId, FilePath, Content) VALUES (@ReportId, @FilePath, ISNULL(@Content, N''));
END;
GO

/* ---- files no longer in the folder: keep only the listed ones (comma separated) ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_KeepFiles', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_KeepFiles AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_KeepFiles
  @ReportId nvarchar(200),
  @Keep     nvarchar(max)       -- '|' separated paths
AS
BEGIN
  SET NOCOUNT ON;
  DELETE FROM webapp.ReportDefinitionFile
   WHERE ReportId = @ReportId AND CHARINDEX(N'|' + FilePath + N'|', N'|' + ISNULL(@Keep, N'') + N'|') = 0;
END;
GO

/* ---- delete: kept as IsDeleted (and in history), never dropped ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_Delete', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_Delete AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_Delete
  @ReportId nvarchar(200),
  @By       nvarchar(200) = NULL
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE webapp.ReportDefinition SET IsDeleted = 1, UpdatedAt = GETUTCDATE(), UpdatedBy = @By WHERE ReportId = @ReportId;
END;
GO

/* ---- earlier versions of one report (newest first); @HistoryId returns that version's JSON ---- */
IF OBJECT_ID(N'webapp.usp_ReportDefinition_History', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportDefinition_History AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportDefinition_History
  @ReportId  nvarchar(200),
  @HistoryId int = NULL
AS
BEGIN
  SET NOCOUNT ON;
  IF @HistoryId IS NOT NULL
    SELECT HistoryId, ReportId, ReportName, Version, ReportJson, SavedAt, SavedBy, ReplacedAt, ReplacedBy, Note
      FROM webapp.ReportDefinitionHistory WHERE ReportId = @ReportId AND HistoryId = @HistoryId;
  ELSE
    SELECT TOP 200 HistoryId, ReportId, ReportName, Version, SavedAt, SavedBy, ReplacedAt, ReplacedBy, Note, LEN(ReportJson) AS JsonLength
      FROM webapp.ReportDefinitionHistory WHERE ReportId = @ReportId ORDER BY HistoryId DESC;
END;
GO

/* ---- the app's master login: EXECUTE on the procedures only (it never writes the tables directly) ---- */
DECLARE @AppUser sysname = N'master_app';
IF DATABASE_PRINCIPAL_ID(@AppUser) IS NOT NULL
BEGIN
  DECLARE @s nvarchar(max); SET @s = N'';
  SELECT @s = @s + N'GRANT EXECUTE ON webapp.' + p + N' TO ' + QUOTENAME(@AppUser) + N'; '
    FROM (SELECT N'usp_ReportDefinition_List' AS p UNION ALL SELECT N'usp_ReportDefinition_Get' UNION ALL SELECT N'usp_ReportDefinition_Save'
          UNION ALL SELECT N'usp_ReportDefinition_SaveFile' UNION ALL SELECT N'usp_ReportDefinition_KeepFiles'
          UNION ALL SELECT N'usp_ReportDefinition_Delete' UNION ALL SELECT N'usp_ReportDefinition_History') x;
  EXEC (@s);
  SELECT N'EXECUTE granted to ' + @AppUser AS Result;
END
ELSE SELECT N'Login ' + @AppUser + N' has no user in this database: change @AppUser and run this last part again.' AS Result;
GO

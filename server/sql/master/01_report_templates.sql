/* =====================================================================================================
   RC26masterDB: report templates (Phase 1, RDL -> RC30 fullstack)
   One table holds every saved template: a "build your own view", a single report section, or a whole
   report with its chosen sections and filters. Scope: USER (one login in one company), COMPANY (everyone
   in one ClientId) or APP (every company). The app only calls the procedures below: it never writes the
   table directly, so the name rules cannot be bypassed.

   Name rule (NameRule in webapp.ReportTemplateConfig, default VISIBLE):
     VISIBLE  no user ever sees two templates with the same name:
              APP names are unique everywhere; a COMPANY name is unique in its company and never equals an
              APP name or a USER name in that company; a USER name never equals an APP name, a name of the
              user's company, or another of the user's names.
     SCOPE    unique only inside the same scope (same company / same user)
     GLOBAL   unique across everything
   Names: trimmed, inner spaces collapsed, 3-80 characters, compared without case; no control characters
   and no < > characters.

   Works on SQL Server 2008 R2 and newer (no THROW, CREATE OR ALTER, ISJSON or TRY_CONVERT).
   Run once on RC26masterDB as a DBA (safe to run again: it only adds what is missing and replaces the
   procedures). At the end, change @AppUser to the master login the app uses (MASTER_USER in server/.env).
   ===================================================================================================== */
SET NOCOUNT ON; SET QUOTED_IDENTIFIER ON; SET ANSI_NULLS ON; SET ANSI_PADDING ON; SET ANSI_WARNINGS ON; SET ARITHABORT ON; SET CONCAT_NULL_YIELDS_NULL ON;  -- needed for the filtered index (sqlcmd defaults QUOTED_IDENTIFIER off)

IF SCHEMA_ID(N'webapp') IS NULL EXEC(N'CREATE SCHEMA webapp');

IF OBJECT_ID(N'webapp.ReportTemplateConfig', N'U') IS NULL
BEGIN
  CREATE TABLE webapp.ReportTemplateConfig (
    Id        tinyint     NOT NULL CONSTRAINT PK_ReportTemplateConfig PRIMARY KEY CONSTRAINT CK_ReportTemplateConfig_One CHECK (Id = 1),
    NameRule  varchar(10) NOT NULL CONSTRAINT CK_ReportTemplateConfig_Rule CHECK (NameRule IN ('VISIBLE', 'SCOPE', 'GLOBAL')));
  INSERT webapp.ReportTemplateConfig (Id, NameRule) VALUES (1, 'VISIBLE');
END;

IF OBJECT_ID(N'webapp.ReportTemplate', N'U') IS NULL
CREATE TABLE webapp.ReportTemplate (
  TemplateId    int IDENTITY(1, 1) NOT NULL CONSTRAINT PK_ReportTemplate PRIMARY KEY,
  TemplateName  nvarchar(80)   NOT NULL,                 -- as shown
  NameKey       nvarchar(80)   NOT NULL,                 -- lower case, spaces collapsed: what uniqueness compares
  Scope         varchar(10)    NOT NULL CONSTRAINT CK_ReportTemplate_Scope CHECK (Scope IN ('USER', 'COMPANY', 'APP')),
  ClientId      nvarchar(50)   NULL,                     -- webapp.clientmaster.ClientId (NULL for APP)
  OwnerLogin    nvarchar(128)  NULL,                     -- login of the owner (USER scope only)
  Kind          varchar(10)    NOT NULL CONSTRAINT CK_ReportTemplate_Kind CHECK (Kind IN ('VIEW', 'SECTION', 'REPORT')),
  ReportId      nvarchar(128)  NOT NULL,                 -- report in the sidebar, e.g. sdashboard, rdl-dashboard
  SectionId     nvarchar(128)  NULL,                     -- SECTION templates: the section
  Definition    nvarchar(max)  NOT NULL,                 -- JSON: everything the page needs to render it (checked by the app)
  Description   nvarchar(400)  NULL,
  SortOrder     int            NOT NULL CONSTRAINT DF_ReportTemplate_Sort DEFAULT (0),
  IsActive      bit            NOT NULL CONSTRAINT DF_ReportTemplate_Active DEFAULT (1),
  RowVer        rowversion     NOT NULL,                 -- stops two people overwriting each other
  CreatedBy     nvarchar(128)  NOT NULL,
  CreatedAt     datetime2(0)   NOT NULL CONSTRAINT DF_ReportTemplate_Created DEFAULT (SYSUTCDATETIME()),
  UpdatedBy     nvarchar(128)  NULL,
  UpdatedAt     datetime2(0)   NULL,
  ScopeKey AS (CAST(Scope + '|' + ISNULL(ClientId, N'') + '|' + ISNULL(OwnerLogin, N'') AS nvarchar(200))) PERSISTED,
  CONSTRAINT CK_ReportTemplate_Owner CHECK (
       (Scope = 'APP'     AND ClientId IS NULL     AND OwnerLogin IS NULL)
    OR (Scope = 'COMPANY' AND ClientId IS NOT NULL AND OwnerLogin IS NULL)
    OR (Scope = 'USER'    AND ClientId IS NOT NULL AND OwnerLogin IS NOT NULL)),
  CONSTRAINT CK_ReportTemplate_Section CHECK (Kind <> 'SECTION' OR SectionId IS NOT NULL));

-- last guard: the same name twice in one scope is impossible even outside the procedures
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_ReportTemplate_Name' AND object_id = OBJECT_ID(N'webapp.ReportTemplate'))
  CREATE UNIQUE INDEX UX_ReportTemplate_Name ON webapp.ReportTemplate (ScopeKey, NameKey) WHERE IsActive = 1;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_ReportTemplate_NameKey' AND object_id = OBJECT_ID(N'webapp.ReportTemplate'))
  CREATE INDEX IX_ReportTemplate_NameKey ON webapp.ReportTemplate (NameKey) INCLUDE (Scope, ClientId, OwnerLogin) WHERE IsActive = 1;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_ReportTemplate_Client' AND object_id = OBJECT_ID(N'webapp.ReportTemplate'))
  CREATE INDEX IX_ReportTemplate_Client ON webapp.ReportTemplate (ClientId, Scope) WHERE IsActive = 1;
GO

/* ---- name clash: returns the template that already uses the name (nothing = the name is free) ---- */
IF OBJECT_ID(N'webapp.usp_ReportTemplate_CheckName', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportTemplate_CheckName AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportTemplate_CheckName
  @Name nvarchar(200), @Scope varchar(10), @ClientId nvarchar(50), @Login nvarchar(128), @TemplateId int = NULL
AS
BEGIN
  SET NOCOUNT ON;
  DECLARE @n nvarchar(200) = LTRIM(RTRIM(ISNULL(@Name, N'')));
  WHILE CHARINDEX(N'  ', @n) > 0 SET @n = REPLACE(@n, N'  ', N' ');
  DECLARE @key nvarchar(200) = LOWER(@n), @rule varchar(10) = ISNULL((SELECT NameRule FROM webapp.ReportTemplateConfig WHERE Id = 1), 'VISIBLE');

  SELECT TOP (1) t.TemplateId, t.TemplateName, t.Scope, t.ClientId, t.OwnerLogin
  FROM webapp.ReportTemplate t WITH (UPDLOCK, HOLDLOCK)   -- inside the save transaction: nobody can take the name meanwhile
  WHERE t.IsActive = 1 AND t.NameKey = @key AND (@TemplateId IS NULL OR t.TemplateId <> @TemplateId)
    AND (
         @rule = 'GLOBAL'
      OR (@rule = 'SCOPE' AND t.Scope = @Scope AND ISNULL(t.ClientId, N'') = ISNULL(CASE WHEN @Scope = 'APP' THEN NULL ELSE @ClientId END, N'')
                          AND ISNULL(t.OwnerLogin, N'') = ISNULL(CASE WHEN @Scope = 'USER' THEN @Login END, N''))
      OR (@rule = 'VISIBLE' AND (
              @Scope = 'APP'                                                        -- an APP template is seen by everyone
           OR t.Scope = 'APP'
           OR (@Scope = 'COMPANY' AND t.ClientId = @ClientId)                       -- the company's own and its users' names
           OR (@Scope = 'USER' AND t.ClientId = @ClientId AND (t.Scope = 'COMPANY' OR t.OwnerLogin = @Login))))
    )
  ORDER BY CASE t.Scope WHEN 'APP' THEN 0 WHEN 'COMPANY' THEN 1 ELSE 2 END;
END;
GO

/* ---- list: what one login in one company can open ---- */
IF OBJECT_ID(N'webapp.usp_ReportTemplate_List', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportTemplate_List AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportTemplate_List @ClientId nvarchar(50), @Login nvarchar(128)
AS
BEGIN
  SET NOCOUNT ON;
  SELECT TemplateId, TemplateName, Scope, ClientId, OwnerLogin, Kind, ReportId, SectionId, Definition, Description, SortOrder,
         CONVERT(varchar(20), CAST(RowVer AS binary(8)), 1) AS RowVer, CreatedBy, CreatedAt, UpdatedBy, UpdatedAt
  FROM webapp.ReportTemplate
  WHERE IsActive = 1 AND (Scope = 'APP' OR (Scope = 'COMPANY' AND ClientId = @ClientId) OR (Scope = 'USER' AND ClientId = @ClientId AND OwnerLogin = @Login))
  ORDER BY CASE Scope WHEN 'USER' THEN 0 WHEN 'COMPANY' THEN 1 ELSE 2 END, SortOrder, TemplateName;
END;
GO

/* ---- save: new (@TemplateId NULL) or change (with the RowVer read before). Errors:
        message starts TPL50001 name taken, TPL50002 changed by someone else, TPL50003 not found, TPL50004 bad name, TPL50005 bad input ---- */
IF OBJECT_ID(N'webapp.usp_ReportTemplate_Save', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportTemplate_Save AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportTemplate_Save
  @TemplateId int = NULL, @RowVer varchar(20) = NULL,
  @Name nvarchar(200), @Scope varchar(10), @ClientId nvarchar(50), @Login nvarchar(128),
  @Kind varchar(10), @ReportId nvarchar(128), @SectionId nvarchar(128) = NULL, @Definition nvarchar(max),
  @Description nvarchar(400) = NULL, @By nvarchar(128)
AS
BEGIN
  SET NOCOUNT ON; SET XACT_ABORT ON;
  DECLARE @n nvarchar(200) = LTRIM(RTRIM(ISNULL(@Name, N'')));
  WHILE CHARINDEX(N'  ', @n) > 0 SET @n = REPLACE(@n, N'  ', N' ');
  IF LEN(@n) < 3 OR LEN(@n) > 80 OR @n LIKE N'%[<>]%' OR PATINDEX(N'%[' + CHAR(0) + N'-' + CHAR(31) + N']%', @n COLLATE Latin1_General_BIN) > 0
  BEGIN RAISERROR (N'TPL50004|Name: 3 to 80 characters, no < or >.', 16, 1); RETURN; END;
  IF @Scope NOT IN ('USER', 'COMPANY', 'APP') OR @Kind NOT IN ('VIEW', 'SECTION', 'REPORT') OR LEFT(LTRIM(ISNULL(@Definition, N'')), 1) <> N'{'
     OR (@Scope <> 'APP' AND NULLIF(@ClientId, N'') IS NULL) OR (@Scope = 'USER' AND NULLIF(@Login, N'') IS NULL)
  BEGIN RAISERROR (N'TPL50005|Bad template input.', 16, 1); RETURN; END;
  DECLARE @cid nvarchar(50) = CASE WHEN @Scope = 'APP' THEN NULL ELSE @ClientId END, @own nvarchar(128) = CASE WHEN @Scope = 'USER' THEN @Login END;

  SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
  BEGIN TRAN;
    IF @TemplateId IS NOT NULL
    BEGIN
      DECLARE @cur varchar(20);
      SELECT @cur = CONVERT(varchar(20), CAST(RowVer AS binary(8)), 1) FROM webapp.ReportTemplate WITH (UPDLOCK, HOLDLOCK) WHERE TemplateId = @TemplateId AND IsActive = 1;
      IF @cur IS NULL BEGIN ROLLBACK; RAISERROR (N'TPL50003|Template not found (deleted?).', 16, 1); RETURN; END;
      IF @RowVer IS NULL OR @cur <> @RowVer BEGIN ROLLBACK; RAISERROR (N'TPL50002|Someone changed this template after you opened it.', 16, 1); RETURN; END;
    END;
    DECLARE @clash TABLE (TemplateId int, TemplateName nvarchar(80), Scope varchar(10), ClientId nvarchar(50), OwnerLogin nvarchar(128));
    INSERT @clash EXEC webapp.usp_ReportTemplate_CheckName @n, @Scope, @ClientId, @Login, @TemplateId;
    IF EXISTS (SELECT 1 FROM @clash)
    BEGIN
      DECLARE @msg nvarchar(400);
      SELECT TOP (1) @msg = N'TPL50001|NAME_TAKEN|' + Scope + N'|' + ISNULL(OwnerLogin, N'') + N'|' + TemplateName FROM @clash;
      ROLLBACK;
      RAISERROR (N'%s', 16, 1, @msg);
      RETURN;
    END;
    IF @TemplateId IS NULL
    BEGIN
      INSERT webapp.ReportTemplate (TemplateName, NameKey, Scope, ClientId, OwnerLogin, Kind, ReportId, SectionId, Definition, Description, CreatedBy)
      VALUES (@n, LOWER(@n), @Scope, @cid, @own, @Kind, @ReportId, @SectionId, @Definition, @Description, @By);
      SET @TemplateId = SCOPE_IDENTITY();
    END
    ELSE
      UPDATE webapp.ReportTemplate SET TemplateName = @n, NameKey = LOWER(@n), Scope = @Scope, ClientId = @cid, OwnerLogin = @own, Kind = @Kind,
             ReportId = @ReportId, SectionId = @SectionId, Definition = @Definition, Description = @Description, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME()
      WHERE TemplateId = @TemplateId;
  COMMIT;
  SELECT TemplateId, TemplateName, Scope, ClientId, OwnerLogin, Kind, ReportId, SectionId, Definition, Description, SortOrder,
         CONVERT(varchar(20), CAST(RowVer AS binary(8)), 1) AS RowVer, CreatedBy, CreatedAt, UpdatedBy, UpdatedAt
  FROM webapp.ReportTemplate WHERE TemplateId = @TemplateId;
END;
GO

/* ---- delete (kept as inactive, so it can be restored by a DBA; its name becomes free) ---- */
IF OBJECT_ID(N'webapp.usp_ReportTemplate_Delete', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportTemplate_Delete AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportTemplate_Delete @TemplateId int, @RowVer varchar(20) = NULL, @By nvarchar(128)
AS
BEGIN
  SET NOCOUNT ON;
  UPDATE webapp.ReportTemplate SET IsActive = 0, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME()
  WHERE TemplateId = @TemplateId AND IsActive = 1 AND (@RowVer IS NULL OR CONVERT(varchar(20), CAST(RowVer AS binary(8)), 1) = @RowVer);
  IF @@ROWCOUNT = 0 RAISERROR (N'TPL50002|Template not found or changed after you opened it.', 16, 1);
END;
GO

/* ---- one template by id (the app checks who may change it) ---- */
IF OBJECT_ID(N'webapp.usp_ReportTemplate_Get', N'P') IS NULL EXEC (N'CREATE PROCEDURE webapp.usp_ReportTemplate_Get AS RETURN 0');
GO
ALTER PROCEDURE webapp.usp_ReportTemplate_Get @TemplateId int
AS
BEGIN
  SET NOCOUNT ON;
  SELECT TemplateId, TemplateName, Scope, ClientId, OwnerLogin, Kind, ReportId, SectionId, Definition, Description, SortOrder,
         CONVERT(varchar(20), CAST(RowVer AS binary(8)), 1) AS RowVer, CreatedBy, CreatedAt, UpdatedBy, UpdatedAt
  FROM webapp.ReportTemplate WHERE TemplateId = @TemplateId AND IsActive = 1;
END;
GO

/* ---- the app's login: run the procedures only (no direct writes) ---- */
DECLARE @AppUser sysname = N'master_app', @s nvarchar(max) = N'';
IF DATABASE_PRINCIPAL_ID(@AppUser) IS NOT NULL
BEGIN
  SELECT @s += N'GRANT EXECUTE ON webapp.' + p + N' TO ' + QUOTENAME(@AppUser) + N'; '
  FROM (VALUES (N'usp_ReportTemplate_CheckName'), (N'usp_ReportTemplate_List'), (N'usp_ReportTemplate_Save'), (N'usp_ReportTemplate_Delete'), (N'usp_ReportTemplate_Get')) v(p);
  EXEC (@s);
  PRINT N'Granted EXECUTE on the template procedures to ' + @AppUser;
END
ELSE PRINT N'Login ' + @AppUser + N' not found in this database: change @AppUser at the end of the script and run that part again.';

SELECT N'webapp.ReportTemplate ready' AS Result, (SELECT NameRule FROM webapp.ReportTemplateConfig WHERE Id = 1) AS NameRule,
       (SELECT COUNT(*) FROM webapp.ReportTemplate WHERE IsActive = 1) AS ActiveTemplates;

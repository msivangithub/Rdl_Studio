/* =====================================================================================================
   RC26masterDB: globalization (v2.7.2) -- READ ONLY CHECK, changes nothing
   RC26masterDB already has everything the app needs:
     webapp.clientmaster.Country       each company's country / locale (IN, AE, India, ar-AE, 91, 971 ...)
     WebApp.tbl_translations           labels per language
     WebApp.tbl_locale_formats         currency, separators, decimals, date format per locale
   This script creates nothing and alters nothing. It only reports whether the app will find them.
   Works on SQL Server 2008 R2 and newer.
   ===================================================================================================== */
SET NOCOUNT ON;

SELECT N'webapp.clientmaster.Country' AS [Object],
       CASE WHEN COL_LENGTH(N'webapp.clientmaster', N'Country') IS NULL
            THEN N'NOT FOUND: set clients.countryCode in server/tenant-map.json to your column' ELSE N'found' END AS Status
UNION ALL
SELECT N'WebApp.tbl_translations', CASE WHEN OBJECT_ID(N'WebApp.tbl_translations', N'U') IS NULL THEN N'NOT FOUND: set I18N_TRANSLATIONS_TABLE in server/.env' ELSE N'found' END
UNION ALL
SELECT N'WebApp.tbl_locale_formats', CASE WHEN OBJECT_ID(N'WebApp.tbl_locale_formats', N'U') IS NULL THEN N'NOT FOUND: set I18N_FORMATS_TABLE in server/.env' ELSE N'found' END;
GO

-- the values the app will read, and the locale each one becomes (see shared/i18n/locales.js resolveLocale)
IF COL_LENGTH(N'webapp.clientmaster', N'Country') IS NOT NULL
  EXEC (N'SELECT Country, COUNT(*) AS Companies FROM webapp.clientmaster GROUP BY Country ORDER BY Country');
GO

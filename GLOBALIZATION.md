# Globalization (2.7.0)

Languages, number / currency / date formats and right-to-left layout for every report, built on the
"globalization package" (Manchala i18n): 18 locales, translations and locale formats kept in RC26masterDB.

## How it behaves

* **On demand.** Nothing changes on screen until a user picks a language in the **🌐 Language** menu (sidebar,
  between the report list and Appearance; top right on the sign-in page). Before that the app looks exactly as
  in 2.1: English, Indian grouping (12,34,567.00), `Rs`, DD-MM-YYYY. **App default (no change)** at the top of the
  menu goes back to that. The pick lasts for the browser tab and is cleared at sign-out.
* **Company locale from RC26masterDB.** `webapp.clientmaster.Country` holds each company's locale. At sign-in
  the server reads it and the menu offers it first as **Company language**. `I18N_APPLY_COMPANY_LOCALE=true` in
  `server/.env` applies it at sign-in instead (once per sign-in; the user can still change it).
  Country may be a locale (`ar-AE`), a language (`ar`), a country (`AE`, `ARE`) a dialling code (`971`) or a country name (`India`, `UAE`, `Dubai`, `Germany` ...);
  NULL, empty or unknown = `en-IN`.
* **What changes after a pick, on every report** (converted RDLs, the Sales dashboard, Build your own view,
  the "as designed" RDL layout, exports):
  * labels: sidebar, buttons (View report, Export, Save as template …), filter prompts, column headers, KPI tiles,
    section titles, "no data" and pending-filter notes;
  * numbers: thousands separator, decimal separator, decimal places (for the app's two-decimal figures; a format
    set in the RDL or the Report Designer keeps its own decimals), Indian grouping only for INR locales;
  * currency: symbol and position (₹1,234.50 · 1,234.50 د.إ · 1.234,50 €);
  * dates: DD/MM/YYYY, DD.MM.YYYY … from the locale;
  * Arabic and Urdu: `<html dir="rtl">` and `body.rtl`; the sidebar moves to the right, the filter bar, menus and
    tables mirror; figures stay left-to-right.
  * Excel / PDF exports keep real numbers (the screen's locale text is read back).
* The browser's own date picker (`<input type=date>`) shows dates in the browser's language; that is not
  controlled by the app.

## Tables: the existing ones in RC26masterDB (nothing is created)

The app uses the translation tables that are already in RC26masterDB and never creates a table.

| Object | What |
|---|---|
| `WebApp.tbl_translations` (needs scope, key, lang_code, value; uses source, project_name, screen_name, control_id, updated_at when present) | every label |
| `WebApp.tbl_locale_formats` (needs lang_code, currency_symbol, currency_position, thousands_sep, decimal_sep, decimal_places, date_format; other columns are read when present) | formats per locale |
| `webapp.clientmaster.Country` (existing column; empty or unknown = en-IN) | the company's country / locale |

Other names: set `I18N_TRANSLATIONS_TABLE` / `I18N_FORMATS_TABLE` in `server/.env`. The columns are read
from `sys.columns` at start-up, so extra columns are fine. If a table or a required column is missing the
server says so in its log and in `GET /api/i18n/admin/status`, uses the shipped translations meanwhile and
creates nothing.

`server/sql/master/03_globalization.sql` changes nothing: it checks (read only) that `clientmaster.Country`
and the two tables are there and lists the Country values in use. Run it with `npm run i18n:install` or in SSMS. The server
never runs DDL for globalization. SQL Server 2008 R2 to 2022 (`npm run check-sql2008` passes).
The shipped translations (package registry + this app's labels) are used in memory under the database rows:
a row in the table always wins. They are written into the table only when `I18N_SEED=true` (default false),
and then only rows that are missing.
Country is read only when the column exists, so sign-in never fails because of it.
Without a master database (single database mode) the shipped translations and formats are used and
`I18N_COMPANY_LOCALE` sets the company language.

## Keys

| Scope | Key | Used for |
|---|---|---|
| `ui` | `view_report`, `export`, `save_template`, `reports`, `templates`, `appearance`, … (50) | the app's own screens |
| `reports` | a field or parameter name: `SumNet`, `NoOfBills`, `Branch`, `FromDate`, … | one report label, everywhere it appears (set by you) |
| `labels` | the English label in lower case, letters and digits only: `netsales`, `noofbills`, `selectsite`, … (71) | the shipped glossary of report labels |

A label is looked up as `reports.<field>`, then `labels.<english label>`, then `labels.<field>`; if none is
found the report's own English label shows. English labels are not seeded, so English keeps the reports' wording.
Shipped translations are in `shared/i18n/reports-seed.json` (machine-quality for some languages: review and
correct them in the table). Codes that are not words (e.g. OPQTY in SupplierStockMovementDetailed) are not in the
glossary: give them `reports` rows.

```bash
# a label for one field (admin login = STUDIO_ADMINS)
curl -X POST /api/i18n/admin/upsert -H 'content-type: application/json' -b cookie \
  -d '{"scope":"reports","key":"OPQTY","lang_code":"hi-IN","value":"प्रारंभिक मात्रा"}'
# a locale's formats
curl -X POST /api/i18n/admin/formats/upsert -d '{"lang_code":"en-IN","decimal_places":3}' …
```
Or straight in SQL: `INSERT webapp.tbl_translations (scope, [key], lang_code, value, source) VALUES (N'reports', N'OPQTY', N'hi-IN', N'…', N'manual')`.
Browsers cache dictionaries and formats for an hour (`localStorage`, `manchala-i18n:*`).

## API (/api/i18n)

Public: `GET /locales`, `/formats`, `/formats/:lang`, `/dict?lang=&scopes=ui,labels,reports`, `/by-control`.
Signed in: `GET /company` (Country value and locale). Admins (STUDIO_ADMINS; anyone in single database mode),
master database only: `GET /admin/status|matrix|scopes|coverage`, `POST /admin/upsert|bulk|formats/upsert|import-registry|seed-registry|auto-suggest|auto-translate-all`, `DELETE /admin/key`.
`/api/auth/login` and `/api/auth/me` also return `countryCode`, `locale`, `applyCompanyLocale`.
Optional `SARVAM_API_KEY` / `GOOGLE_TRANSLATE_API_KEY` fill the other languages when an admin saves an English label.

## Files

| Where | What |
|---|---|
| `server/src/i18n/router.js`, `store.js`, `translation-registry.json` | API, reading / writing the existing tables (package's routes/i18n.js, ESM, this app's master pool and sign-in) |
| `server/src/tenant/master.js` `companyCountryCode()`, `auth.js` | CountryCode at sign-in / company switch |
| `server/sql/master/03_globalization.sql`, `server/src/tools/i18nInstall.js` | read-only check (`npm run i18n:install`) |
| `shared/i18n/locales.js`, `seed.js`, `reports-seed.json` | the 18 locales, default formats, Country → locale, shipped labels |
| `client/src/lib/i18n.js` | package's manchala-i18n.js: on demand, formats, `tr()` / `trLabel()` |
| `client/src/lib/i18n.react.jsx` | package's React provider, `useT`, `useI18n`, `LanguageSwitcher` |
| `client/src/lib/i18nConfig.js` | package's static portal texts (sign-in page fallback, "Option C") |
| `client/src/lib/format.jsx` | every figure, amount and date of the reports goes through the locale |

Locale differences from the package: `ur-IN` uses INR / ₹ (the package had PKR), and the RDL "as designed" layout
is mirrored too in right-to-left languages.

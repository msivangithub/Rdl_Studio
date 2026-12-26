# RDL reports: React + Node.js + MSSQL

SSRS reports rebuilt as a web app, **live SQL Server data only** (no sample or dummy data anywhere).
The first report is **SDashBoard.rdl (Sales dashboard)**, reproduced as it is: filters, headline figures,
branch and hourly charts, the eleven drill-down tables (rows expand to sites, columns sort), All formulas,
ABC / scorecards, daily trend, exceptions, "needs more data" and "Use your own data" (CSV, the user's own
export). Every section collapses from its heading.

A left menu lists every report. **RDL Studio** (your CLIQinteliQ RDL Studio, built in) turns any other
.rdl into a report of this app with one click, and stores the SQL files to run and check it.

## Purchase invoice report, and the RDL layout as SSRS draws it (2.7.3)
- New report **PurchaseInvoiceWiseDetailedReport**. Checked cell by cell against the SSRS Excel export. It is made from a
  corrected RDL: the RDL that was supplied had no Invoice Date, Size or Department column, the Excel has all three.
  Do not import the older RDL over it, or the three columns go away.
- **Export as designed (SSRS layout)**, a button at the top of every converted report: Excel with the same rows, merged cells,
  colours, number formats and folded detail rows as the SSRS export.
- Every converted report: the invoice line of a closed drill-down group is shown as in SSRS; calculated fields are worked out per
  row; row headers stay when a group is closed; rows keep the order of the report query; a decimal divided by zero shows `#Error`.
- `COMPANY_NAME` in `server/.env`: the firm name in report titles when the app runs on one database without login. With login the
  company name is used. Empty = the database name.
- A report with more than one date column is always read live, not from the micro tables, which are filed under one date only.

## Globalization uses the existing tables in RC26masterDB (2.7.2)
- No table is created anywhere. The app reads and writes the translation tables already in RC26masterDB:
  `WebApp.tbl_translations` and `WebApp.tbl_locale_formats` by default; other names go in `server/.env`
  (`I18N_TRANSLATIONS_TABLE`, `I18N_FORMATS_TABLE`). Columns are read from the table at start-up.
- The company locale comes from the existing column `webapp.clientmaster.Country` (IN, AE, India, UAE, ar-AE, 971 ...).
- `server/sql/master/03_globalization.sql` changes nothing: it checks
  (read only) that the two tables exist. A missing table is reported in the log; the shipped translations are used.
- Shipped translations are not written to the table unless `I18N_SEED=true` (default false); table rows always win.

## Report mode, developer mode, SQL files panel, flat views (2.7.1)
- **Report mode** (default, what clients see): filters, headline figures, sections, export and the **SQL files** panel.
  Hidden: the Designer ✎, RDL Studio link, Build your own view, Columns chooser, every "Save as template",
  per-section "Show SQL" and the RDL security note. A saved view template still opens (read-only).
- **Developer mode**: the **🔧 Dev** button at the bottom of the sidebar, shown only to STUDIO_ADMINS, users of
  type ADMIN and single-database installs. Kept per browser in `localStorage.rdl_dev_mode`; a **DEV** badge
  shows at the top of the sidebar. Screen only: the server still guards the Designer and RDL Studio.
- **SQL files** (link next to "Report (as designed)"): a read-only panel with every RDL dataset's SQL as written
  in the RDL (and the query as the app runs it if Report Designer changed it), every `sections/*.sql`, the SQL
  pack (`sql/00_grants`, `10_…_micro`, `11_…_agent_job`, `12_…_validate`), the procedures / functions the SQL
  calls (read live with OBJECT_DEFINITION; needs VIEW DEFINITION for the app login), and the source RDL
  (file, else RC26masterDB `webapp.ReportDefinition.SourceRdl`). Copy and Download per item, zip of all.
  API: `GET /api/reports/:id/source`, `/source/rdl`, `/source/object?name=`.
- **Build your own view → Flat**: several row fields show side by side, one column each, one line per combination
  (like `SELECT … GROUP BY`), sortable by any header; "Nested (groups)" keeps the old tree with subtotals.
  Column fields still make a matrix / cube matrix. Dates group as yyyy-mm-dd.

## Languages, currency and date formats, right-to-left (2.7.0)
🌐 **Language** in the sidebar: 18 locales (India: English, Hindi, Telugu, Tamil, Kannada, Marathi, Bengali,
Gujarati, Malayalam, Punjabi, Odia, Urdu; International: Arabic, French, Spanish, German, Italian, Greek).
Nothing changes until a user picks one (on demand); then labels, filter prompts, column headers, KPI tiles,
number separators and decimals, currency symbol and position, date format and, for Arabic / Urdu, the
right-to-left layout follow that locale on every report. The company's locale comes from RC26masterDB
`webapp.clientmaster.Country` and is offered first. Tables and keys: **GLOBALIZATION.md**
The existing translation tables in RC26masterDB are used; no table is created
(`server/sql/master/03_globalization.sql` is a read-only check).

## Report Designer + report definitions in RC26masterDB (2.1.0)

Change any converted report in the browser (✎ next to it in the sidebar): parameters with every SSRS property,
dataset SQL with line numbers, a SQL Server 2008 R2 check and **Test SQL**, columns (measure / section, label,
format, width, order, per section) and extra filters. Save writes report.json and RC26masterDB
(`webapp.ReportDefinition`, files and history), and the report changes at once. A reinstall gets every report back
from the database (start-up sync, `npm run reports:pull`). Details, and why SupplierStockMovementDetailed showed
0.00 tiles: [DESIGNER.md](DESIGNER.md).

## Reports run only on "View report" (1.6.0)
Changing a filter never runs anything. Every page (reports, converted reports, templates, views) runs its SQL only when **View report** is pressed. Until then the page says "Choose the filters and press View report"; after a change it says "Filters changed… the figures below are still for the earlier filters".

## Report as designed in the RDL (1.6.0)
Every converted report now opens with **Report (as designed in the RDL)**: the RDL's own page drawn from its own dataset, not a generic table.
- The converter reads the design into `layout` inside `report.json`: page header / body / footer items and their positions, textboxes (paragraphs, text runs, formats such as `0.00;(0.00)` or `0.00%`, colours, fonts, borders), every tablix (table, matrix, list) with its row and column hierarchies, groups, sorting, filters, headers, `ColSpan` / `RowSpan`, visibility and drill-down toggles, state indicators and charts.
- The server evaluates it (`shared/rdl/expr.js` = SSRS expressions: `Sum(x, "Scope")`, `IIF`, `First`, `Count…`, `Format…`, `Parameters!X.Label`, `Globals!ExecutionTime`, …; `shared/rdl/render.js` = the tablix engine). Rows are cut down in SQL first: fields used only in `Sum()` are summed, the rest grouped on (`SUM` / `GROUP BY` only, SQL Server 2008 safe). `LAYOUT_MAX_ROWS` (default 200,000) caps one run.
- Wide designs are fitted to the screen (button "Actual size" to scroll instead); phones scroll sideways.
- Not drawn yet: custom `Code.*` functions, `Lookup()`, subreports, maps, images (each shows a note).
- Reports converted before 1.6.0 get their design from the saved `source.rdl` at start-up; `npm run regenerate` writes it into `report.json`.
- Check against SSRS: CalendarStyleSalesReport rendered for November matches every cell of the SSRS Excel export.

## Export and email (1.6.0)
**Export** under every section, beside the pivot view, and **Export report** (every open section) at the top: Excel (.xlsx), PDF, CSV, HTML, or **Email…** as an attachment. Exports are taken from the screen, so they keep the design's spans and colours, the columns you chose and the open drill-downs.
Email needs SMTP settings in `server/.env` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`; optional `MAIL_ALLOWED_DOMAINS`, `MAIL_MAX_RECIPIENTS`). Without them the Email item is greyed out.

## How the page loads: one small query per section, on scroll

```
Browser                                   Node (Express)                          SQL Server
───────                                   ──────────────                          ──────────
section scrolls into view ─┐
(IntersectionObserver)     ├─ queue (2 at a time, top first)
                           └─ GET /api/reports/sdashboard/sections/<id>?from=&to=&branch=…
                                          ├─ validate params (typed, bound, never pasted into SQL)
                                          ├─ cache hit? (same section + filters, 60 s)  → reply
                                          ├─ same query already running? → share it
                                          ├─ limiter (4 queries at once on the DB)
                                          └─ run the section's own SQL ───────────────→ small GROUP BY
                                             cancelled if the user leaves / changes filters,
                                             or after 120 s
```

* Each section shows grey placeholder rows and "Loading…" while it waits, and its own
  "Could not load this section … Try again" if its query fails. One slow or broken section never
  blocks the others.
* Sections below the fold do not run until the user scrolls near them; collapsed sections wait until opened.
* Every section returns **additive sums** (qty, NetSales, cost, GP, GST, discount, returns, lines …).
  All ratios (MU%, MD%, true GM%, share …) are derived on screen from those sums, so totals add up exactly
  across sections.

**Why this design (and not one big query):** the first screen appears after the cheapest query, not the
slowest; the database only works for what people actually look at; every section can fail, retry and
time out on its own; the limiter and cache protect SQL Server when many users open reports at once; and
the same engine serves every report, so 1,000+ reports are 1,000+ small definition files, not 1,000 apps.
The cost: each section re-reads DataSet1's rows for its own grouping. Keep an index on
`M_SalesInvoice (Invdate)` (and `GlobalInvtransaction (Tranno)`) so each read stays fast.

## Numbers must tally: reconciliation

Run against the live database, for any filters:

```bash
npm run reconcile --prefix server -- --from 2026-10-01 --to 2026-11-05
npm run reconcile --prefix server -- --from 2026-10-01 --to 2026-11-05 --branch 1 \
    --expect_n 18064000.00 --expect_q 25000 --expect_g 6118000.00 --expect_t 860000.00   # figures read off SSRS
```

It prints a pass/fail table and exits with code 1 if anything fails. The same check is at
`GET /api/reports/sdashboard/reconcile?from=…&to=…`. It checks:

1. **One snapshot:** overall totals = Σ by every grouping (site, supplier, division, department, category,
   brand, design, salesman, promotion, hour, discount, date), for qty, NetSales, cost, GP, GST and lines.
2. **The sections as the page loads them** (each its own query) = the headline section: all eleven tables,
   the ABC / scorecard and daily sections, All formulas, promo + non-promo.
3. **Coverage (warning):** report NetSales vs the amount invoiced straight from the invoice tables,
   with no item joins. A gap means items missing from the item master / fallback table.
4. **SSRS figures (optional):** the totals you read off the SSRS report for the same filters.

On screen, a section shows a red "Does not tally with the headline figures" line **only** if its total
differs from the headline (normally invisible).

## Where things are (sidebar)

* **RDL Studio** (top of the sidebar): attach one or many `.rdl` files, or a `.zip` of them, and press **Save all as
  reports**. Each file is converted one by one with a ✓ / ✗ list, and each new report appears in the sidebar under
  **Converted from RDL**. With login on, only `STUDIO_ADMINS` may convert; others see who to ask.
  From the command line: `npm run convert-all --prefix server -- <folder or .zip>`.
* **Converted from RDL**: the zip already contains DashBoard and SDashBoard (in `server/reports-data/`).
* **SQL files index**: every generated SQL file per report, with where to run it.
* While a report runs, the bar at the top says **Section 5 of 19: Brand sales performance · running 2 s · 4 shown**.
  The page follows the running section (scroll by hand to stop; **Follow** resumes). **Details** lists every section
  as shown, running, next or failed, and lets you choose "run every section at once" or "run each when scrolled to".

## Build your own view (rows × columns, matrix, cube matrix)

Every report (hand-built and converted) has a section **Build your own view**:

- **Rows**, **Columns**, **Values**: pick any field of the report's own query for rows and columns (up to 8 fields in all, each once), and its measures and ratios (MU, MD, ...) as values. Reorder with ↑ ↓, remove with ✕.
- No columns gives a flat table; one column field gives a matrix; several row and column fields give a cube matrix with collapsible groups (▸ ▾), subtotals (checkbox), a Total column and a Grand total.
- **Run view** groups the live query on the server (`GET /api/reports/:id/explore?_rows=A,B&_cols=C&<filters>`). Field names are checked against the report's columns, so nothing typed reaches the SQL. Over 20,000 groups answers 413 (pick broader fields). The hand-built dashboard cuts the view from its cached dataset; converted reports run `GROUP BY` on the RDL dataset live.
- Ratios are computed from the summed measures (never averaged), so subtotals are right.
- **Tally**: the view's grand totals are compared with the report's headline figures for the same filters; it shows ✓ or the difference.
- **Save as template** keeps the view (see **Templates** below). **CSV** downloads the table.
- API: `GET /api/reports/:id/explore/fields`, `GET /api/reports/:id/explore`.

When the dates or any filter change, the page jumps to the headline summary (one screen on phone and desktop) and stops following the running sections; press **Follow** in the progress bar to go back to following.

## Templates (Phase 1: RDL → RC30 fullstack)

Users save their own reports without a programmer: a **view** (Build your own view), one **section** ("Save section as template" under any section) or the **whole report** with the sections left open ("Save report as template"). Each is one row in **RC26masterDB `webapp.ReportTemplate`**, with everything the page needs to draw it (fields, layout, sections, filters) as JSON. Scope: only me, everyone in my company, or every company. Names are required and unique: no user ever sees two templates with the same name (checked while typing, and again by the database when saving). Full guide: **[TEMPLATES.md](TEMPLATES.md)**. Install once: `npm run templates:install` (or run `server/sql/master/01_report_templates.sql` in SSMS).

## Speed: the report query runs once per filter set

Each report's dataset (the RDL query, DataSet1) runs **once** for the chosen filters, already grouped by every field
the sections show. Every section (KPIs, each "... sales performance" table, charts, scorecards) is then cut from that
result in memory, so a page of 25 sections costs one run of the report query instead of 25. Sections still appear one
by one as you scroll. Only "All formulas" and the exceptions list run their own query (they need line-level data).

* Pages open on **today**, like the RDLs (`=Today()`); `DEFAULT_DAYS` widens it.
* A request never waits longer than `SECTION_WAIT_SECONDS` (20 s). If the data is still loading, it answers
  "still loading" and the page asks again, showing the seconds. So no proxy or IIS timeout turns it into a 504.
* The dataset query may run up to `DATASET_TIMEOUT_SECONDS` (600 s); it is stopped if nobody waits for it any more.
* **SQL** under each section shows the exact query and parameter values it ran for the current filters (with a Copy
  button). With login on, only RDL Studio admins see it.
* ERP dates: `Invdate` uses the ERP encoding of `dbo.englishHBS`, (year - 1950) × 416 + month × 32 + day (`ERP_DATE_MODE=hbs`). `ERP_DATE_MODE=auto` works out once per database how `Invdate` is stored and replaces every
  `dbo.englishHBS(...)` / `dbo.ConvertHBSDate(...)` call with plain SQL, so a read-only login needs no EXECUTE
  right and no function runs once per row. `npm run check-dates --prefix server` shows what it found.

## Login and companies (multi-tenant)

Set `MASTER_SERVER` (and `MASTER_*`) in `server/.env` and the app shows a login screen. Users log in with
`ClientName` or `EmailId` and `ClientPassword` / `AltPassword` from `RC26masterDB.webapp.clientmaster_child`;
each company's database comes from `webapp.clientmaster` (`SQLServerId`, `SQLDBName`, `SQLUserName`, `SQLPassword`).
A user with several companies picks one, and can switch from the sidebar. The first login of a company installs
every converted report's SQL on its database in the background (pre-run), so reports open without waiting.
Column names, password format and active status values are set in `server/tenant-map.json`.
Step by step for developers: **[LOGIN.md](LOGIN.md)**. Without `MASTER_SERVER` the app works as before on one database (`MSSQL_*`), no login.

The app is built for phones and tablets first (iOS and Android, add to home screen); see LOGIN.md section 8.

## Run it

Needs Node.js 18 or newer.

```bash
npm install            # root helper (concurrently)
npm run install:all    # server + client packages
cp server/.env.example server/.env    # fill in the SQL Server login (the app will not start without it)
npm run check-dates --prefix server   # tells you which ERP_DATE_MODE your data needs
npm run dev            # API on http://localhost:4000, UI on http://localhost:5173
```

Production (one port): `npm start` → http://localhost:4000. The zip already holds the built screen (`client/dist`);
after changing anything under `client/` run `npm run build` first. Deploy the whole folder (`client/dist`, `server/`, `shared/`).

### Updating from an older zip (do all four steps)

1. Replace the **whole** folder (keep only your `server/.env` and `server/tenant-map.json`): `client/`, `server/`, `shared/` all change together.
2. `npm run install:all`, then `npm run build` (re-builds the screen; the zip's `client/dist` is already current).
3. `npm run regenerate --prefix server` (re-builds the SQL of every converted report with the current converter), then restart the server.
4. Check the version: the server log starts with `Version 1.5.0. Screen (client/dist): 1.5.0`; the sidebar and the login card show **Version 1.5.0**. If the log warns that the screen is older, run `npm run build` again and restart; reload the page with Ctrl+F5.

### No data? (date check)

When the filters return nothing, a yellow note under the headline says which dates were asked for, the ERP numbers they
became (e.g. Invdate 32001 to 32015 in hbs mode), and the first and last Invdate in `dbo.M_SalesInvoice`
(`GET /api/reports/:id/datecheck?<filters>`; other table / column: `DATE_CHECK_TABLE`, `DATE_CHECK_COLUMN`). The page then
stops following the sections. Following is calm: it moves only to a section still running after 0.6 s, at most every 1.5 s.

### SQL Server 2008 R2

Every query the app runs or generates works on SQL Server 2008 R2 and on any database at compatibility level 100: no
TRY_CONVERT, TRY_CAST, IIF, CONCAT, FORMAT, THROW, CREATE OR ALTER, OFFSET/FETCH, JSON or windowed running totals.
`npm run check-sql2008 --prefix server` checks every generated SQL file (and, with `-- <file>`, a trace of everything the
app sent: start the server with `SQL_TRACE_FILE=<file>`). Converting an RDL prints a warning if its own SQL needs a newer server.

## RDL Studio: every RDL save becomes a full-stack report

Open **RDL Studio** at the top of the menu. It is your `CLIQinteliQ_RDL_Studio.html` with every screen kept
(Overview, Security, Datasets, Layout, Formulas, Model, CLIQinteliQ mapping, Generate, Download SQL pack,
Download all packs). Added: **Save as report** and **Save all N as reports**.

On save the server (`POST /api/studio/save`):

1. reads the RDL with the same Studio engine (`shared/rdl/studio.js`), using the Model you set on screen;
2. writes `server/reports-data/rdl-<name>/`:

   | File | What it is |
   |---|---|
   | `report.json` | what the app runs: parameters, list datasets, dimensions, measures, ratios, the dataset SQL |
   | `source.rdl` | the RDL as saved |
   | `studio-model.json` | the Studio model used |
   | `sql/10_…_micro.sql` … `13_…_jobs.sql`, `…_formulas.json`, `…_README.md`, `…_analysis.md` | the full Studio SQL pack, unchanged |
   | `sections/kpis.sql`, `sections/d-<Field>.sql` | the exact SQL of each section of the page, runnable in SSMS (values to change at the top) |
   | `sections/00_tally_check.sql` | PASS / CHECK per dimension: every dimension must add up to the headline |

3. adds the report to the menu straight away (no restart). Saving the same RDL again replaces it.

**For developers:** every report folder has `FILES.md` (each generated file, what it does, in what order to
run it), and `server/reports-data/INDEX.md` lists every converted RDL with its files; both are rewritten on
every save. The same list is in the app under **SQL files index** in the menu (searchable, with links).

The converted report page: the RDL's parameters as filters (lists from the RDL's own list datasets),
headline totals with the report's ratios, one lazy, collapsible section per dimension (rows open to the
drill field, columns sort), a tally line if a section ever disagrees with the headline, **Check tally**
(runs `/reconcile`), and **SQL files** (open, download, or the whole folder as a zip).

How a converted section gets its data:
- **live**: the RDL's main dataset query runs unchanged through `sp_executesql` with your filters, into a
  temp table, and is grouped there. Multi-value `IN (@X)` is rewritten to `dbo.fnSplit` with an 'All' check.
  `dbo.englishHBS(CONVERT(varchar, @Date, 105))` is replaced by plain SQL when `ERP_DATE_MODE` is
  `yyyymmdd` or `days`, so a read-only login works.
- **micro**: once the DBA has run `sql/10_…_micro.sql` and the refresh job, and only dates are filtered,
  the page reads `rcq.fn_<Report>_By` instead (instant). Switches automatically; the page says which.

**Bulk:** in RDL Studio drop many .rdl files or a .zip of them, then "Save all N as reports". They are saved
one at a time with a ✓ / ✗ list; each report appears in the menu as soon as it is saved, and a file that fails
(unreadable XML, missing dataset…) is listed with its reason while the batch carries on. The model is detected
automatically (measures = columns the SQL sums or counts, latest values = MAX columns, ROW_NUMBER layout
columns skipped); open a report's Model tab and save again only to fine-tune. The CLI below also reads .zip.

Convert a whole folder (no database needed): `npm run convert-all --prefix server -- "D:\SSRS\Reports"`.
It writes the same folders plus `_convert-log.json`; restart the server or `POST /api/studio/reload`.

Column order: the app (and the Studio pack) read the columns of the dataset's final SELECT, because SSRS's
field list can be in another order (DashBoard.rdl is) and `INSERT … EXEC` is positional. If the SQL can't be
read, the RDL order is used and a finding says so.

Latest values: in RDL Studio → Model, "Latest value" fields (e.g. LastBillTime) are shown per row as their
MAX, never summed. Reports that take one report date, or show latest values, always run live.

Rights: `sql/00_grants_<Report>.sql` gives the app's read-only login EXECUTE / SELECT on every dbo function
the report's SQL calls (e.g. dbo.fnSplit, dbo.udf_NumberToCurrency). Run it once per report as a DBA.

Limits to know: a dataset whose SQL itself does `INSERT … EXEC` cannot be nested; reports whose main dataset
is a stored procedure need the procedure's EXECUTE right; ratios come from the RDL (Studio can rename them,
not add new ones).

## Settings (server/.env)

| Setting | What it does |
|---|---|
| `MSSQL_*` | SQL Server connection (DataSource2 in the RDL). A read-only login is enough. |
| `COMPANY_NAME` | Firm name in report titles when there is no company login (empty = the database name). |
| `DB_POOL_MAX`, `DB_MAX_CONCURRENT` | Connections kept open; section queries allowed at once (others wait in line). |
| `SECTION_TIMEOUT_SECONDS` | A section query running longer is cancelled; the section offers "Try again". |
| `CACHE_SECONDS` | Same section + same filters within this time is answered from memory (0 = off). |
| `ERP_DATE_MODE` | How `Invdate` integers are made: `function` (dbo.englishHBS like the RDL; needs EXECUTE), `yyyymmdd`, or `days` (+ `ERP_DATE_EPOCH`, `ERP_DATE_OFFSET`). |
| `REPORTS_DATA_DIR` | Where converted reports are stored (default `server/reports-data`). Back it up: it is your converted reports. |
| `STUDIO_MAX_UPLOAD` | Largest RDL accepted by Save (default 50mb). |
| `ITEM_FALLBACK` | `0` = like the RDL (INNER JOIN ItemProperties). `1` = ItemProperties first, then `ITEM_FALLBACK_TABLE` (Mya_ItemDetails). |

## The SQL

`server/src/reports/sdashboard/sql.js`: DataSet1–DataSet5 from the RDL, plus the section building blocks
(`withDx`, measures `M`). DataSet1 has three marked changes: dates arrive as ERP integers; the invoice hour
reads `09:27:22 AM` (the RDL put those sales at hour 00); optional item fallback, which assumes
Mya_ItemDetails uses ItemProperties' column names (Itemcode, DivName, SDMName, CatName, BrandName, DesName,
PartyName, drate, Divuid, SDMUid, partycode) and one row per item. Filters are bound parameter lists
instead of `dbo.fnSplit`.

## API (same for every report)

| Endpoint | Returns |
|---|---|
| `GET /api/health` | database reachable? |
| `GET /api/reports` | report list |
| `GET /api/reports/:id` | its parameters and section ids |
| `GET /api/reports/:id/sections/:section?…params` | one section's data |
| `GET /api/reports/:id/reconcile?…params` | tally check (reports that define one) |
| `POST /api/studio/save`, `POST /api/studio/save-all` | convert and store RDLs (`{fileName, text, model?}`) |
| `GET /api/studio/:id/files`, `/files/<path>`, `/pack.zip` | a converted report's files |
| `GET /api/studio/index`, `GET /api/studio/INDEX.md` | developer index: every converted report and its files |
| `DELETE /api/studio/:id`, `POST /api/studio/reload` | remove one; pick up `convert-all` output |

## Adding the next report (of the 1,000+)

Most reports: RDL Studio → Save as report (or `convert-all`), as above. For a report that needs its own
screen like the Sales dashboard:

1. `npm run import-rdl --prefix server -- path/to/Report.rdl` writes `server/src/reports/<id>/report.js`
   and one `.sql` per dataset. Restart: every dataset is now its own section endpoint with typed params.
   Review the generated notes (other data sources, functions the login can't EXECUTE, multi-value `IN (@X)`).
2. Split heavy datasets into per-section aggregate queries the way `reports/sdashboard/report.js` does,
   and add a `reconcile()` if the report has totals that must tally.
3. Client: add `client/src/reports/<Name>.jsx`, list it in `client/src/reports/index.js` (opens at `#/<id>`).
   Build it from `LazySection` (lazy, collapsible, loading / error states), `DrillTable`, `Filters`,
   `Kpis`, `Tally` and `lib/format.jsx`.

## Layout

```
shared/sdashboard.js            section list, measures, in-memory version of each section (CSV mode)
shared/rdl/studio.js            RDL Studio engine (parse RDL/SQL, model, SQL pack), used by server and browser
server/src/engine/              generic engine: registry, router, runner (limiter, cache, cancel, timeout), params
server/src/engine/convert.js    RDL → report.json + section SQL;  generic.js serves it;  store.js / studio.js save it; fileIndex.js writes FILES.md / INDEX.md
server/reports-data/            converted reports (one folder each)
server/src/reports/sdashboard/  report.js (sections + reconcile), sql.js (RDL datasets)
server/src/tools/               reconcile.js, importRdl.js, checkDates.js, convertAll.js
client/src/App.jsx              left menu (search, every report, RDL Studio)
client/src/studio/              RDL Studio page;  client/src/reports/GenericReport.jsx: converted reports;  SqlIndex.jsx: SQL files index
client/src/components/          LazySection, Collapsible, DrillTable, Kpis, charts, Panels, Tally, Filters, OwnData
client/src/lib/                 useSection (lazy load), queue, api, formulas, format, csv
```

## Appearance and themes (1.7.0)

- **Appearance** button at the bottom of the left menu (and top-right on the sign-in page):
  - Theme: **Auto** (follows the phone or PC setting), **Light** or **Dark**.
  - Accent colour: blue, indigo, violet, teal, emerald, rose, amber or graphite.
  - Density: Comfortable or Compact.
  - **Keep original RDL colours**.
- The choice is kept in the browser and, once signed in, per login. It is applied before the first paint, so dark mode never flashes white.
- One design system (`client/src/styles.css`) covers every screen: CSS variables for surfaces, text, rules and accent, plus a validated colour-blind-safe chart palette (`--s1..--s8`) and status colours (`--good/--warn/--bad`). Chart series never follow the accent. Font: Inter, with system fallbacks for every script.
- Text contrast meets WCAG AA (4.5:1) in every mode and accent. On touch screens, controls are at least 44 px.
- **Reports drawn from RDL**:
  - By default they use the theme: RDL greys become theme surfaces and rules, dark header bands become the accent, coloured fills become soft tints of the nearest palette hue, and red/amber/green text and indicators become the status colours.
  - Tick **Original RDL colours** (above the report, or in Appearance) to see the exact SSRS colours on white.
- **RDL Studio** follows the same theme.
- Exports (Excel/PDF/HTML/email) are always read in the light theme, so files print well even when the screen is dark.

## Report parameters as in the RDL (1.8.0)

The filter bar of a converted report now follows each RDL `<ReportParameter>` (SSRS "Report Parameter Properties"):

| RDL property | What the app does |
|---|---|
| Allow multiple values (`<MultiValue>`) | drop-down of check boxes with **(Select All)** and a search box; sent to SQL as one comma list (like `JOIN(Parameters!X.Value, ",")`, split by `dbo.fnSplit`) |
| Available Values: specify values / get values from a query (`<ValidValues>`) | single-value drop-down, or the tick list for multi-value |
| Data type (`<DataType>`) Text / Integer / Float / Date/Time / Boolean | text box / whole-number box / number box / date picker / True-False; the server checks the type (also of every ticked value) |
| Allow blank / Allow null (`<AllowBlank>`, `<Nullable>`) | the value may be left empty; otherwise a list or date value is required |
| Hidden / Internal (`<Hidden>`, no `<Prompt>`) | not shown on the filter bar |
| Default Values (`<DefaultValue>`) | plain values, `=Today()` / `=Now()`, or "get values from a query" (the list's own query = all ticked) |

After updating, run `npm run regenerate --prefix server` so saved reports pick up the new parameter fields.
Not handled yet: default expressions other than `=Today()` / `=Now()` (the user picks those).

## Filter bar exactly as SSRS shows it (1.9.0)

First report: **SupplierStockMovementDetailed** (`reports-data/rdl-supplierstockmovementdetailed`).

- **Every visible RDL parameter is on the bar, in the RDL's order**, not only the ones the main dataset reads.
- **FIRM** (a visible parameter whose list comes from the login/host datasets, e.g. `TradeName` from `MYA_HOSTDETAILS`): shows the company you are signed in to; with more than one company on the login it switches company. A database-name parameter (`SqlDb`) shows the database read. Neither reaches the SQL: the login decides the database.
- **Cascading parameters**: a list whose dataset reads other parameters (Select Bills = `DataSet5 … WHERE LABEL IN (@Supplier)`) gets its own section `lookup-<param>`; the screen fetches it again each time a parent changes, keeps the still-listed values and otherwise falls back to the RDL default. `IN (@x)` there is split with `dbo.fnSplit` without an All shortcut, as SSRS runs it. SSMS copy: `sections/lookup-<param>.sql`.
- **Design-only parameters** (e.g. Column Basket = `ColList`, used in column visibility `InStr(Join(Parameters!ColList.Value, ","), "BAL_QTY")`): shown and passed to the design view; changing them does not re-run the query.
- **(Select All) on a list without an "All" item** (Select Site, GroupBy): SSRS sends every value, so the app sends the whole list too (the query has no All branch).
- **Multi-value parameter with no default** (GroupBy): nothing ticked at first, pick before **View report** (as SSRS asks).
- Hidden parameters (FromDate/ToDate here) are not shown.
- Dates the ERP returns as text (`dbo.ConvertHBSDate` -> `08-Jun-2026`) stay in that form when the app replaces the function with plain SQL.

## Audit against the RDLs + SQL Server 2008 R2 (2.0.0)

All four converted reports (SDashBoard, DashBoard, CalendarStyleSalesReport, SupplierStockMovementDetailed) were checked against their source.rdl and run on SQL Server with the database at **compatibility level 100 (SQL Server 2008 R2)**, through a read-only login like Retail_ReadUser.

- Parameters: count, names, prompts, data types, multi-value, available values, defaults and hidden flags match each RDL. Multi-select defaults: DashBoard and CalendarStyleSalesReport "Select Site" default to every site (the RDL takes its default from the site list), SDashBoard "Select SiteName" has no default in the RDL and opens empty (SSRS asks for a pick too), SupplierStockMovementDetailed "GroupBy" has no default either.
- Layout: the stored layout equals a fresh parse of every RDL. New in the design view:
  - **interactive sort** (SSRS UserSort): the ⇅ arrow on a header sorts the group the RDL names (SortExpressionScope), ascending then descending. The dataset is not run again (`__sort` is a screen-only parameter). Note: in SDashBoard.rdl the Division…Brand tables' arrows point at the Supplier table's groups (copied tablix); SSRS then sorts the Supplier table, and so does the app.
  - **charts**: legend (with its RDL position and legend text), data labels with their RDL format, value / category axis titles and titles docked left or at the bottom ("Amount In Lakhs"), axis number format.
  - **gradient fills** (BackgroundGradientType / EndColor) when "Original RDL colours" is on.
- "All" rows of the section tables now show the ratios (MU, MD, True GM % …) worked out from the totals, not blank.
- SQL: `npm run check-sql2008` finds nothing in the report SQL, sections, micro packs, PRERUN_ALL.sql and master scripts; every SQL text the app sent while running every section was traced (SQL_TRACE_FILE) and is clean too. All sections, the pre-run pack, the micro packs, validate scripts and the templates script ran without error on a compatibility-level-100 database. The agent-job scripts need ERP_DATABASE_NAME replaced first (as before).

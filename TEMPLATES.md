# Report templates (Phase 1: RDL → RC30 fullstack)

Users build and save their own reports. They do not need a programmer. Every saved template is **one row in one table** in the master database **RC26masterDB**: `webapp.ReportTemplate`. The row holds everything the page needs to draw the template. Opening a template always runs live SQL for the dates chosen; a template never stores figures.

## 1. What can be saved

| Kind | Where the button is | What is kept |
|---|---|---|
| **VIEW** | *Build your own view* → **Save as template** | rows, columns, values, subtotals, filters |
| **SECTION** | under any loaded section → **Save section as template** | the section, its title, its chosen columns, filters |
| **REPORT** | under the headline → **Save report as template** | the sections that are open (closed ones are left out), the chosen columns of each, filters |

**Columns** above every section table: tick the columns to show and use ↑ ↓ to change their order. The choice is remembered in this browser for the full report, and section and report templates save it (`def.columns`).

Dates: when saving, choose **The usual default (today)** (the default) or **Keep these dates**.

Opening a template (from the sidebar, `#/t/<id>`) shows the following:
- the filters;
- the headline summary;
- only what the template holds.

**Open the full report** goes back to the full report.

## 2. Who sees it (scope)

| Scope | Seen by | Who may save, change and delete |
|---|---|---|
| **USER** (Only me) | that login, in that company | the owner |
| **COMPANY** (Everyone in &lt;company&gt;) | every login of that ClientId | `TEMPLATE_COMPANY_EDITORS` (default `type:ADMIN`) and Studio admins |
| **APP** (Every company) | every login of every company | `TEMPLATE_APP_EDITORS` (default: the `STUDIO_ADMINS` list) |

The sidebar shows **My templates**, **Company templates** and **Application templates**. The ✕ next to a template appears only for people who may delete it.

## 3. Names: required, unique, foolproof

The rule (chosen 15-12-2026) is that **no user ever sees two templates with the same name**:

- An APP name is unique everywhere.
- A COMPANY name is unique in its company. It never equals an APP name, or a personal name of any user in that company.
- A USER name never equals an APP name, a company name, or another of the user's own names.
- Two users of one company may each keep a personal template with the same name, because neither sees the other's.

Names are compared after trimming, with inner spaces collapsed and case ignored. So "Daily  SALES " equals "Daily sales".

Other name limits:
- 3 to 80 characters;
- no `<`, `>` or control characters;
- a name may not equal the name of a report in the sidebar.

The rule is checked three times:
1. **While typing**. The dialog shows ✓ free or ✗ with the template that already uses the name. **Save** stays disabled until the name is free.
2. **In the save procedure**. It checks inside a SERIALIZABLE transaction with key-range locks, so two people saving the same name at the same moment cannot both succeed. This was tested with 6 saves at once: 1 saved, 5 refused.
3. **By a unique index** `(ScopeKey, NameKey) WHERE IsActive = 1`. This is the last guard.

Saving never overwrites another template silently:
- **Update "<name>"** changes the open template only. It is offered only to someone who may change it. The row version must still match, otherwise the app says "Someone changed this template after you opened it".
- **Save as a new template** always makes a new row.

To use a different rule, change one value: `UPDATE webapp.ReportTemplateConfig SET NameRule = 'SCOPE'` (unique per scope only) or `'GLOBAL'` (unique across everything). The default is `'VISIBLE'`.

## 4. The table

`webapp.ReportTemplate`:

| Column | |
|---|---|
| TemplateId | int identity, the id in `#/t/<id>` |
| TemplateName / NameKey | the name as typed (spaces cleaned) / its lower-case key |
| Scope | USER, COMPANY, APP |
| ClientId | webapp.clientmaster.ClientId (NULL for APP) |
| OwnerLogin | USER templates only |
| Kind | VIEW, SECTION, REPORT |
| ReportId | report id in the sidebar (`sdashboard`, `rdl-dashboard`, …) |
| SectionId | SECTION templates |
| Definition | JSON (`ISJSON` checked): see below |
| Description, SortOrder | optional |
| IsActive | delete = 0 (a DBA can restore it; the name becomes free) |
| RowVer | rowversion: stops two people overwriting each other |
| CreatedBy/At, UpdatedBy/At | audit |

The `Definition` JSON (version 1):
```json
{ "v": 1, "component": "pivot", "dates": "today", "filters": { "branch": "All", "div": "TEXTILE" },
  "rows": ["Division", "Department"], "cols": ["SiteName"], "vals": ["n", "g", "MD"], "subtotals": true }
{ "v": 1, "component": "section", "dates": "fixed", "filters": { "from": "2026-12-01", "to": "2026-12-15" },
  "section": "categories", "title": "Category sales performance" }
{ "v": 1, "component": "report", "dates": "today", "filters": {}, "sections": ["branches", "categories", "daily"],
  "columns": { "categories": ["Sales Qty", "NetSales", "MD(%)", "Gross Profit"] } }
```

The server checks the definition before saving:
- fields must be fields of the report's own query;
- values must be the report's measures and ratios;
- filters must be the report's parameters;
- section ids must look like ids;
- the whole definition must be at most 32 KB.

The app reads and writes the table only through procedures. Its login gets EXECUTE on them and no INSERT or UPDATE rights:
- `webapp.usp_ReportTemplate_List @ClientId, @Login`: what that login may open;
- `webapp.usp_ReportTemplate_Get @TemplateId`;
- `webapp.usp_ReportTemplate_CheckName @Name, @Scope, @ClientId, @Login, @TemplateId`: returns the clashing template, or nothing;
- `webapp.usp_ReportTemplate_Save …`. Errors: 50001 name taken, 50002 changed by someone else, 50003 not found, 50004 bad name, 50005 bad input;
- `webapp.usp_ReportTemplate_Delete @TemplateId, @RowVer, @By`.

## 5. Install (once per master database)

Use either option:
- **SSMS:** open `server/sql/master/01_report_templates.sql` on RC26masterDB as a DBA. At the end of the script, set `@AppUser` to the app's master login (`MASTER_USER`). Then run it.
- **Command line:** in `server/`, run `MASTER_ADMIN_USER=<dba login> MASTER_ADMIN_PASSWORD=<pwd> npm run templates:install`. It grants EXECUTE to `MASTER_USER` by itself.

- **Automatic:** at start-up the server installs it by itself when the table is missing and the login may create tables (set `MASTER_ADMIN_USER` / `MASTER_ADMIN_PASSWORD` in `server/.env` for that; `TEMPLATES_AUTO_INSTALL=false` turns it off).

The script works on SQL Server 2008 R2 and newer. All three ways are safe to run again: they add what is missing and replace the procedures. At start-up the server logs `[templates] master: ready`, or what is missing. Until the table exists, everyone sees the reason in the sidebar, and the save dialog explains it instead of saving.

Single database mode (no `MASTER_SERVER`, no login) keeps the same rules in a file, `reports-data/_templates.json`.

## 6. API

| | |
|---|---|
| `GET /api/templates` | `{ ready, store, canCompany, canApp, items: [{ id, name, scope, kind, reportId, sectionId, def, rowVer, canEdit, … }] }` |
| `GET /api/templates/check?name=&scope=&id=` | `{ ok: true }` or `{ ok: false, reason, clash }` |
| `POST /api/templates` | `{ id?, rowVer?, name, scope, kind, reportId, sectionId?, def }`. Answers 409 (name taken or changed), 403 (scope or owner) or 400 (bad input) |
| `DELETE /api/templates/:id?rowVer=` | owner or the scope's editors only |

## 7. For developers: a new report gets templates for free

- Any report in the registry (hand-built or converted by RDL Studio) gets all three kinds.
- A section is saveable when it is rendered with `LazySection`.
- A page shows only a template's sections through `shows(template, id)` from `client/src/lib/templates.jsx`.
- `usePageTemplates(reportId, params, dateKeys)` gives the page its "Save as template" with the current filters.

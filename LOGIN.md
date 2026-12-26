# Login and multi-tenant setup (developer guide)

The app has two modes:

| Mode | When | Login screen | Database read |
|---|---|---|---|
| Single database | `MASTER_SERVER` is empty | no | `MSSQL_*` in `server/.env` |
| Multi-tenant | `MASTER_SERVER` is set | yes | each company's own database, read from **RC26masterDB** |

Everything below is about multi-tenant mode.

## 1. How it works

```
 Phone / browser                Node server                          SQL Server(s)
 ───────────────                ───────────                          ─────────────
 Login screen ── login+pwd ──▶  POST /api/auth/login
                                 │ reads RC26masterDB ─────────────▶ webapp.clientmaster_child (users)
                                 │                                    webapp.clientmaster      (company + SQL details)
                                 │ checks the password
 Company list ◀── names only ────┤ (if the user has more than one company)
 pick one     ── company ─────▶  │
                                 │ creates a session (HttpOnly cookie rdl_sid)
                                 │ starts the pre-run in the background ─▶ company DB: installs report SQL
 Reports      ── /api/reports ─▶ every query runs on THAT company's DB ─▶ SQLServerId / SQLDBName
```

* The browser never receives a SQL server name, user or password. It only gets company names.
* One connection pool per company database, opened on first use and reused.
* Caches, setup state and the micro-table check are kept per company database.

## 2. The master database (RC26masterDB)

The app reads two tables. Column names below are the real ones; the mapping lives in a JSON file so a rename needs no code change.

**webapp.clientmaster** (one row per company; holds the SQL connection)

| Column | Used for |
|---|---|
| ClientId | joins to the users table |
| CompName, BranchName | the company name shown in the app ("CompName - BranchName") |
| SQLServerId | SQL Server to connect to. Accepted forms: `host`, `host,port`, `host:port`, `host\INSTANCE` |
| SQLDBName | database name |
| SQLUserName, SQLPassword | SQL login for that database |
| SQLSchemaName | not used: the ERP tables in every company database are in `dbo` (only RC26masterDB uses `webapp`) |
| ClientName, ClientPassword, AltPassword, EmailId | owner login (only if `ownerCanLogin` is true) |
| DataBaseCreated | optional "ready" filter (`ready` / `readyValues`) |

**webapp.clientmaster_child** (one row per user per company)

| Column | Used for |
|---|---|
| ClientId | which company the user may open |
| ClientName or EmailId | what the user types as login |
| ClientPassword or AltPassword | either one is accepted |
| Status | only `ACTIVE` may log in (`activeValues`) |
| UserType | shown in the session; `STUDIO_ADMINS=type:ADMIN` gives Studio rights by type |

A user who has rows under several ClientIds gets a company chooser after login, and can switch company from the sidebar without logging in again.

## 3. Step by step: first setup

1. **Master login.** Create a SQL login that can only read the two tables:
   ```sql
   USE RC26masterDB;
   CREATE USER rdl_master FOR LOGIN rdl_master;
   GRANT SELECT ON webapp.clientmaster       TO rdl_master;
   GRANT SELECT ON webapp.clientmaster_child TO rdl_master;
   ```
2. **Mapping file.** Copy `server/src/tenant/tenant-map.example.json` to `server/tenant-map.json`. Check these values:
   * `users.activeValues`: the `Status` values that may log in. Default `["ACTIVE"]` (compared without regard to case or spaces, as SQL Server compares).
   * `passwordMode`: the passwords are stored as hashes. Default `auto` reads the format from the stored value: bcrypt (`$2a$...`), or an MD5, SHA-1, SHA-256 or SHA-512 digest kept as hex (upper or lower case, with or without `0x`), base64, or a varbinary column. Each digest is tried over the UTF-8 bytes and the UTF-16LE bytes of the password, so values made by SQL Server `HASHBYTES('SHA2_256', N'...')` match too. Plain text is refused in `auto`. To force one format set `md5`, `sha1`, `sha256`, `sha512`, `bcrypt` or `plain`. A salted or ERP-specific format needs a few lines in `passwordMatches()` in `server/src/tenant/master.js`.
   * `clients.ownerCanLogin`: `true` lets the company row's own ClientName / ClientPassword log in as well (user type `OWNER`).
   * `clients.readyValues`: leave `[]` to ignore `DataBaseCreated`; set for example `["1","True"]` to hide companies whose database is not created yet.
   * To see which format your master DB uses, with one test login: `npm run check-password --prefix server -- <login> <password>`. It prints only the matching format name (for example `ClientPassword: matches sha256`), never the password or the stored value.
3. **Settings.** In `server/.env`:
   ```
   MASTER_SERVER=10.0.0.5
   MASTER_DATABASE=RC26masterDB
   MASTER_USER=rdl_master
   MASTER_PASSWORD=...
   COOKIE_SECURE=true          # when served over https
   STUDIO_ADMINS=type:ADMIN    # or logins: ANAND,RAVI
   ```
   The `MSSQL_*` settings are not used in this mode.
4. **Company SQL logins.** The `SQLUserName` of each company needs, on its own database:
   * read rights on the ERP tables (as `Retail_ReadUser` has today), and
   * for the pre-run, rights to create the `rcq` schema objects once: `db_ddladmin` plus INSERT/UPDATE/DELETE on schema `rcq`. If you do not want that, run `_prerun/PRERUN_ALL.sql` yourself as DBA (step 6) and set `PRERUN_ON_LOGIN=false`.
5. **Start:** `npm run build && npm start`. `GET /api/health` shows `"mode":"multi-tenant"` and checks the master connection.
6. **Check:** open the app, log in, pick a company. The sidebar shows the user and company; a banner shows the pre-run progress the first time.

## 4. Step by step: what happens at login

1. User types login (ClientName or EmailId) and password.
2. Server looks up matching rows in `clientmaster_child` (joined to `clientmaster`) and, if allowed, `clientmaster` itself.
3. The password is checked against ClientPassword and AltPassword (constant-time compare). Wrong 5 times = locked 10 minutes for that login and IP.
4. Companies without SQLServerId or SQLDBName are skipped. None left = "No active company database is linked to this login".
5. One company: signed in. More: the company list is shown (names only).
6. A random session id goes in an HttpOnly, SameSite=Lax cookie. Sessions end after `SESSION_IDLE_MINUTES` idle or `SESSION_MAX_HOURS`.
7. **Pre-run starts automatically** for that company database (step 5).

## 5. Automatic pre-run (new company, no waiting at report time)

On the first login of a company (and again whenever a converted report changes), the server, in the background:

1. installs each converted report's micro-table pack (`sql/10_rcq_<name>_micro.sql`) on the company database,
2. fills it: `EXEC rcq.usp_<name>_Refresh @Days = PRERUN_REFRESH_DAYS`,
3. records it in `rcq.AppSetup` (report, pack hash, date). Next login: same hash = skipped in milliseconds.

While it runs, reports still work: they read the live ERP tables until the micro tables are ready, then switch to them automatically. The banner (`GET /api/setup/status`) shows each report as waiting, installing, filling, ready, up to date or failed. An admin can rerun it: `POST /api/setup/run?force=1`.

Other ways to run the same thing:

| How | Command |
|---|---|
| One company from the command line | `npm run prerun --prefix server -- --client <ClientId>` |
| Every company in RC26masterDB | `npm run prerun --prefix server -- --all` (add `--force` to reinstall) |
| Single-database mode | `npm run prerun --prefix server` |
| DBA by hand (SSMS / sqlcmd) | run `server/reports-data/_prerun/PRERUN_ALL.sql` on the company DB |

A new company added to RC26masterDB needs nothing else: its first login installs everything. To have it ready before the first login, run `--client <ClientId>`.

## 6. API

| Call | Result |
|---|---|
| `POST /api/auth/login {login,password,tenant?}` | `{ok,user,tenant}` or `{needTenant:true,tenants:[names]}` or 401 / 403 / 429 |
| `GET /api/auth/me` | `{auth:true,user,tenant,tenants,studioAdmin}`, `{auth:false}` in single mode, or 401 |
| `POST /api/auth/switch {tenant}` | switch company in the same session |
| `POST /api/auth/logout` | ends the session |
| `GET /api/setup/status`, `POST /api/setup/run` | pre-run progress / rerun |

Every `/api/reports`, `/api/studio` and `/api/setup` call needs a session; without one it returns 401 and the app shows the login screen.

## 7. Security notes

* SQL passwords stay on the server (session memory and connection pools); they are never logged or sent to the browser.
* Use https in production and `COOKIE_SECURE=true`.
* RDL Studio saves are shared by all companies, so only `STUDIO_ADMINS` may save or delete; others don't see the Studio link.
* Sessions are in server memory: a restart signs everyone out, and with several Node instances behind a load balancer use sticky sessions (or move sessions to Redis / SQL in `server/src/tenant/auth.js`).

## 8. Phones and tablets

The app is responsive from 320 px phones to desktops (tested on iPhone 14, Pixel 7 and iPad sizes with no sideways page scroll). On phones the sidebar becomes a ☰ menu, KPI tiles go two per row, tables scroll sideways with the first column fixed, and the safe areas of notched iPhones are respected. Users can "Add to Home Screen" (iOS Safari share menu, Android Chrome menu): the app opens full screen with its own icon.

## 9. Troubleshooting

| Message | Check |
|---|---|
| Login or password is not correct, or the account is not active | the login column, `Status` = ACTIVE, and the hash format: compare `HASHBYTES('SHA2_256', N'<test password>')` with the stored value |
| No active company database is linked to this login | SQLServerId / SQLDBName empty, or `readyValues` excludes the company |
| Login failed for user '...' on a report | SQLUserName / SQLPassword in clientmaster, or the server firewall |
| Pre-run "failed" for a report | rights of SQLUserName (section 3 step 4); the message in the banner names the SQL error |
| `/api/health` shows the master error | MASTER_* settings and the GRANTs in section 3 step 1 |
| tenant map: bad ... | a table or column name in tenant-map.json has a typo or an unsafe character |

Code: `server/src/tenant/master.js` (master queries), `auth.js` (sessions), `context.js` (per-request company), `server/src/setup/` (pre-run), `client/src/Login.jsx`.

## Company locale (2.7.0)

`webapp.clientmaster.Country` (existing column; tenant map key
`clients.countryCode`, default `Country`, `""` turns it off) is read at sign-in and at a company switch and
returned by `/api/auth/login` and `/api/auth/me` as `countryCode` and `locale`. The screen offers it as
"Company language"; it is applied only when the user picks it, unless `I18N_APPLY_COMPANY_LOCALE=true`.
See GLOBALIZATION.md.

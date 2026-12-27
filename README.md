# FlowGuard — Day 1 & Day 2
A JavaScript full-stack starter for the API monitoring and incident management platform.

## Completed in this starter
- React/Vite frontend with a live local setup dashboard
- Express API and PostgreSQL connection pool using raw SQL and `pg`
- Separate server and database health-check endpoints
- SQL schema for users, workspaces, workspace members and monitors
- Optional local sample records, never actively monitored
- Environment configuration templates and Git ignore rules
- Automated HTTP endpoint tests, with the database pool mocked

Not included yet: login, monitor CRUD, automated polling of external APIs, Redis, incidents or AI. This starter is for local development only.

## 1. Open the project (Windows / VS Code)
Extract the ZIP. Open the **flowguard** folder in VS Code (File → Open Folder).
Open a PowerShell terminal (Terminal → New Terminal) at the project root.
Verify Node and Git:

```powershell
node -v
npm -v
git --version
```

Use a supported Node LTS release (Node 22 or 24 recommended). If PowerShell blocks npm.ps1, use a Command Prompt terminal or run npm.cmd instead of npm.

## 2. Create the local database
Open pgAdmin, connect to your existing PostgreSQL server. Enter your local PostgreSQL password when prompted.
Right-click **Databases** → **Create** → **Database**. Name it `flowguard` and save.
Alternatively, in the Query Tool connected to the default `postgres` database:

```sql
CREATE DATABASE flowguard;
```

Do this only once. If it already exists, skip creation.

## 3. Backend setup (terminal 1)
From the project root:

```powershell
cd server
npm ci
Copy-Item .env.example .env
```

If no package-lock.json is present, use `npm install` instead of `npm ci`.

Open server/.env in VS Code and replace the placeholder password with the password you set during PostgreSQL installation. Use the actual PostgreSQL username and port (often postgres and 5432). If your password contains # or spaces, put the value in quotes. Do not send your password to anyone or commit .env.

```dotenv
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
DB_HOST=localhost
DB_PORT=5432
DB_NAME=flowguard
DB_USER=postgres
DB_PASSWORD="your_local_postgres_password"
```

Then run:

```powershell
npm run db:migrate
npm run db:seed
npm test
npm run dev
```

The seed is optional and creates an inactive demonstration monitor. It does not create usable credentials. Login rejects accounts without a password hash.

Expected server message:
```text
FlowGuard API: http://localhost:5000
```

Keep this terminal running.

## 4. Test your REST API
Open Postman or your browser.

| Method | URL | Expected result |
|---|---|---|
| GET | http://localhost:5000/api/health | HTTP 200, status healthy |
| GET | http://localhost:5000/api/health/db | HTTP 200, status connected, serverTime |

When PostgreSQL is unavailable, the second endpoint returns HTTP 503; the first can still return HTTP 200. There is no public monitor CRUD API yet.

## 5. Frontend setup (terminal 2)
Open another VS Code terminal at the project root (use `cd ..` if your prompt is in server).

```powershell
cd client
npm ci
Copy-Item .env.example .env
npm run dev
```

If the lockfile is absent, use npm install instead of npm ci. Open http://localhost:5173.
The dashboard displays the **actual** server and database health (not sample health metrics).
Click Run health checks to repeat the requests. Both should be Operational with a properly configured local database.

## 6. Verify tables (pgAdmin)
Select the flowguard database, open its Query Tool, and execute:

```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

SELECT w.name AS workspace, u.name AS member, m.role
FROM workspace_members m
JOIN users u ON m.user_id = u.id
JOIN workspaces w ON m.workspace_id = w.id;

SELECT name, url, is_active, health_status FROM monitors;
```

The first query should show four tables. If you ran the seed, expect one demo user, one workspace, one membership and one inactive monitor.

## 7. Git
At the project root:

```powershell
git init
git add .
git status
git commit -m "Initialize FlowGuard frontend, API and PostgreSQL schema"
```

Check that .env and node_modules are NOT staged. Create an empty repository in your own GitHub account if desired and copy its HTTPS URL.

```powershell
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/flowguard.git
git push -u origin main
```

Replace the URL with the actual repository URL. A GitHub repository and push have not been created for you.

## 8. Understand the code (important for interviews)

| File | Purpose |
|---|---|
| client/src/main.jsx | Mounts React in the browser |
| client/src/App.jsx | Fetches both health endpoints using Promise.all, manages state with hooks |
| client/src/styles.css | Responsive setup interface |
| server/src/index.js | Starts HTTP server and handles shutdown |
| server/src/app.js | Configures Express, CORS and API routes |
| server/src/routes/health.routes.js | Returns service status and queries the database |
| server/src/config/db.js | Creates a reusable PostgreSQL connection pool |
| server/sql/001_initial.sql | Creates tables, relationships and constraints |
| server/sql/002_seed.sql | Adds optional example data |
| server/scripts/run-sql.js | Applies SQL scripts from the terminal |
| server/test/health.test.js | Tests HTTP endpoints with simulated database responses |

Request flow: React fetch → Express route → pg connection pool → SELECT NOW() → Express JSON response → React setState → UI update.

Database relationships: one user can own multiple workspaces; many users can join many workspaces via workspace_members; one workspace can contain many monitors. The composite primary key in workspace_members prevents duplicate membership. Foreign keys preserve referential integrity. The SQL schema is intentionally small; monitoring history and incidents will be introduced in later milestones.

## Troubleshooting

| Problem | Fix |
|---|---|
| password authentication failed | Verify DB_USER and DB_PASSWORD in server/.env |
| database "flowguard" does not exist | Create it in pgAdmin first |
| ECONNREFUSED 5432 | Check PostgreSQL service and port |
| Port 5000 already in use | Choose another PORT and update VITE_API_URL in client/.env |
| Frontend unreachable | Run npm run dev in client and check browser URL |
| CORS error | Ensure CLIENT_ORIGIN exactly matches frontend origin |
| Tables do not appear | Run npm run db:migrate, then refresh pgAdmin's Tables list |
| npm ci errors due to missing lockfile | Run npm install in that folder |

Restart the relevant dev server after changing an environment file.

## Completion checklist
- [x] Run initial migration (sample seed optional)
- [x] npm test passes (simulated database)
- [x] /api/health responds
- [x] /api/health/db responds with real database time
- [x] Both dashboard cards are Operational
- [x] Four tables verified in PostgreSQL
- [x] Initial Git commit made

## Day 3 registration

- [x] Validate registration fields with Zod and hash passwords with bcrypt.
- [x] Insert a user and handle duplicate emails with PostgreSQL.
- [x] Test HTTP errors, rate limiting and real database registration.

Send a JSON POST to http://localhost:5000/api/auth/register with name, email and password.
Use a test password with at least 15 characters and at most 72 UTF-8 bytes.
Expect 201 for a new account, 409 for a duplicate email and 400 for invalid input.
The in-memory limiter allows 10 requests reaching this route per IP per 15 minutes.
It resets on restart. Use shared storage before scaling to multiple servers.

Run the full suite from server in PowerShell against a migrated development database.

```powershell
$env:TEST_DB = "1"
npm.cmd test
Remove-Item Env:TEST_DB
```

The database test rolls back its insert. Without TEST_DB=1 the database test is skipped.

Keep external monitoring disabled until SSRF defenses are tested.

## Day 4 - Login API

- [x] Login request validation using Zod
- [x] Retrieve users using parameterized SQL
- [x] Password verification using bcrypt
- [x] Generic authentication error responses
- [x] Login rate limiting
- [x] Postman testing
- [x] Automated login tests
- [x] JWT authentication
- [x] HTTP-only cookies

### Endpoint

POST /api/auth/login

## Day 5 - JWT Authentication

- [x] Install jsonwebtoken and cookie-parser
- [x] Configure JWT environment variables
- [x] Implement access token generation
- [x] Implement JWT verification utility
- [x] Configure HTTP-only cookies
- [x] Configure credentialed CORS
- [x] Verify authentication cookies using Postman
- [x] Test JWT claims and expiration
- [x] Test failed login cookie behavior

### Authentication configuration

- Access token lifetime: 15 minutes
- Signing algorithm: HS256
- Cookie name: accessToken
- HTTP-only: Enabled
- Secure cookies: Enabled in production
- SameSite: Lax

## Day 6 - Session management

- [x] Protect the current user profile with JWT middleware.
- [x] Store refresh token hashes and rotate tokens within a seven-day session.
- [x] Revoke a session on token reuse or logout and preserve other devices.
- [x] Test concurrent refreshes, protected routes and cookie clearing with PostgreSQL.
- [ ] Extend CSRF protection to all state-changing routes.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| POST | /api/auth/register | Create an account |
| POST | /api/auth/login | Start a session and set both HTTP-only cookies |
| GET | /api/auth/me | Retrieve the signed-in user |
| POST | /api/auth/refresh | Rotate the refresh token and issue an access token |
| POST | /api/auth/logout | Revoke the current refresh session and clear both cookies |

Send the X-FlowGuard-Request header with value 1 for refresh and logout.
Coordinate refresh requests so only one runs per session at a time. Reusing a spent
token revokes that session. A copied access JWT can remain valid until its
15-minute expiry after logout.

Run npm run db:refresh from server for existing Day 5 databases. Fresh installs
include the session tables in npm run db:migrate. Use the Day 3 TEST_DB command
against a development database for the full suite. Session tests commit temporary
records and remove the generated account and sessions during cleanup.

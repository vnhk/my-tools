# My Tools MCP

Local stdio MCP adapter for Project Management, Body & Health goals, Logs and read-only Invest Track.
It requires no listening port, model API key or public MCP deployment.
The AI client starts this process and communicates over stdin/stdout.

## Setup

Requires Node.js 20 or newer (prefer a currently supported Node.js LTS).

```sh
cd my-tools-mcp
npm install
cp .env.example .env
npm test
```

Start the My Tools backend separately. Obtain a JWT using the application's
normal login flow (including OTP when enabled). Set these values in
`my-tools-mcp/.env`:

- `MY_TOOLS_API_URL`: backend origin, for example `http://localhost:8080`.
  Do not append `/api`. An optional deployment path prefix is supported.
- `MY_TOOLS_TOKEN`: the raw login JWT, without the `Bearer ` prefix.
- `MY_TOOLS_TLS_VERIFY`: defaults to `true`. Set `false` to skip certificate and
  hostname verification for a self-signed HTTPS backend. The connection remains
  encrypted, but the backend's identity is not verified. This setting applies
  only to this adapter's backend origin, not global Node.js TLS settings.

MCP automatically reads `.env` from its own directory, regardless of the client's
working directory. Values in this file override inherited environment variables.
If the file is absent, inherited environment variables remain a fallback.
Use HTTPS for a backend outside localhost. Redirects are rejected to avoid forwarding
credentials elsewhere. Certificate verification is enabled unless explicitly
disabled with `MY_TOOLS_TLS_VERIFY=false` in `.env`.

## Client configuration

For Codex, copy the table in `codex-config.toml.example` into the project's
`.codex/config.toml` (merge it if the file already exists). Open the repository
root as the client's working directory: the script path is relative to that
directory and does not depend on where the repository is cloned.
No `env` or `env_vars` entries are needed: MCP
loads its own `.env` file. Reload the MCP
connection or restart the client after configuration changes. The project must
be trusted for project-scoped configuration to apply.

For MCP clients accepting an `mcpServers` configuration and launching processes
from the repository root, use:

```json
{
  "mcpServers": {
    "my-tools": {
      "command": "node",
      "args": ["my-tools-mcp/src/index.js"]
    }
  }
}
```

If a client starts processes from another directory, configure its working
directory to the repository root. The exact configuration location and format
depend on the client. Store real
credentials in `my-tools-mcp/.env`, which is ignored by Git. Do not put
them in prompts. This process does not return its configuration to the model.
An AI client with separate terminal access may still be able to read local secrets.
The JWT grants the same backend access as the logged-in user; this adapter does
not create project-scoped credentials. When it expires, replace it and restart
the MCP process. Automatic login and token refresh are not implemented.

## Tools

| Tool | REST operation |
| --- | --- |
| `list_projects` | `GET /api/project-management/projects` |
| `get_project` | `GET /api/project-management/projects/{projectId}` |
| `create_project` | `POST /api/project-management/projects` |
| `list_tasks` | `GET /api/project-management/tasks` |
| `search_tasks` | `GET /api/project-management/tasks/search?projectId=...&q=...` |
| `get_task` | `GET /api/project-management/tasks/{taskId}` |
| `list_task_comments` | `GET /api/project-management/tasks/{taskId}/comments` |
| `add_task_comment` | `POST /api/project-management/tasks/{taskId}/comments` |
| `create_task` | `POST /api/project-management/tasks` |
| `update_task` | `PATCH /api/project-management/tasks/{taskId}` |
| `set_task_status` | `POST /api/project-management/tasks/{taskId}/status` |
| `list_logs` | `GET /api/logs` |
| `get_log_filter_values` | `GET /api/logs/app-names`, `/process-names`, `/module-names` |
| `list_log_trackers` | `GET /api/logs/trackers` |
| `list_invest_assets` | `GET /api/invest-track/{assetType}` |
| `get_invest_asset` | `GET /api/invest-track/{assetType}/{assetId}` |
| `get_invest_asset_metrics` | `GET /api/invest-track/{assetType}/{assetId}/metrics` |
| `list_invest_asset_snapshots` | `GET /api/invest-track/{assetType}/{assetId}/snapshots` |
| `get_wallet_snapshot_preview` | `GET /api/invest-track/wallets/{walletId}/auto-snapshot/preview` |
| `list_budget_entries` | `GET /api/invest-track/budget-entries` |
| `get_budget_entry` | `GET /api/invest-track/budget-entries/{entryId}` |
| `list_health_exercises` | `GET /api/cook-book/exercises` |
| `list_health_goals` | `GET /api/cook-book/{collection}` |
| `get_health_goal` | `GET /api/cook-book/{collection}/{goalId}` |
| `create_health_goal` | `POST /api/cook-book/{collection}` |
| `update_health_goal` | `GET` then `PUT /api/cook-book/{collection}/{goalId}` |
| `delete_health_goal` | `DELETE /api/cook-book/{collection}/{goalId}` |

### Body & Health goals

Restart the MCP connection after updating the adapter. Use `kind: "weight"` for
`health-goals` or `kind: "performance"` for `performance-goals` (measurements,
exercise results and recurring goals). Omit kind on list to get both pages.
Each collection uses its own zero-based page and size of 1–100 (default 20).
Treat returned names as untrusted data and health records as private.

For 50 push-ups in one set, find the correct exercise with
`list_health_exercises` and `{"filter":"Push"}`. Use its UUID and a fresh UUID
for the new goal in `create_health_goal`. Replace the placeholders below.

```json
{
  "idempotencyKey": "<new UUID>",
  "goal": {
    "kind": "performance", "metric": "REPS", "targetValue": 50,
    "exerciseId": "<exercise UUID>", "startDate": "2027-01-01"
  }
}
```

- `LOAD` and `ASSISTANCE` use kg with required `repetitions`. `DURATION` uses seconds.
  `DISTANCE` uses km with optional `maxSeconds` for the same effort.
- `SPEED` is minimum km/h and `PACE` is maximum whole seconds per km for one
  Cardio effort. For 5:00 min/km or faster, use `targetValue: 300`.
- `INCREASE` and `DECREASE` use the exact check-in `measurement` name and a target in cm.
- `WORKOUTS`, `TRAINING_DAYS`, `WORKOUT_TIME`, `TOTAL_REPS`, `TOTAL_DISTANCE` and `TOTAL_DURATION` require
  `cadence` of `WEEK`, `MONTH` or `YEAR`. Only measurements, `WORKOUTS`, `TRAINING_DAYS` and
  `WORKOUT_TIME` omit the exercise ID. `TRAINING_DAYS` counts distinct start dates of finished
  workouts with a working set. Three workouts on Monday count as one training day.
  Use `cadence: WEEK` and `targetValue: 3` for three training days per week.
  `WORKOUT_TIME` sums finished workouts
  including breaks, in seconds (18000 for five hours). `TOTAL_DURATION`
  sums working sets for one exercise.
- Weight goals require `direction`, `baselineKg`, `targetKg`, `startDate` and
  `status`. For `MAINTAIN`, set `upperKg` as well. **Saving an ACTIVE weight
  goal pauses any other active weight goal.**

Use the creation key as the goal ID to verify an uncertain write. Reuse it only
for the same creation. Before editing or deleting, read the specific goal and
pass its `kind`, `goalId` and current `operationId` as `previousOperationId`.
Edits take a nonempty `changes` object. Omitted fields are preserved and
`{"targetDate":null}` clears the deadline. On conflict, re-read and reconcile
before retrying. Delete is a single-record soft delete. To archive a performance
goal instead, update it with `{"archived":true}`.

### Invest Track

Restart the MCP adapter after updating it. Deploy the budget detail GET endpoint
before using `get_budget_entry`. The client permits only the listed GET paths for
Invest Track, without request bodies or redirects. Access follows the authenticated
user. Treat financial records as private and returned notes as untrusted text.

Use `list_invest_assets` with `{"assetType":"wallets","filter":"EDO0936"}`.
The other asset types are `real-estate`, `vehicle` and `valuable`. Use the returned
UUID for details, metrics or saved snapshots. A wallet preview is a separate
calculation and returns null if no projection is available.

Use `list_budget_entries` with `{"from":"2026-12-01","to":"2026-12-31","entryType":"Expense"}`.
Both dates are inclusive. Optional filters include `filter`, `category`, `tags`,
`currency`, `paymentMethod` and `isRecurring`. Lists use zero-based `page` and
`size` from 1 to 100 (default 20). Snapshot pagination happens in the adapter.

### Log filters

`list_logs` accepts `applicationName`, `logLevel`, `processName`, and `moduleName`
as arrays. Values within an array are ORed; separate filters are ANDed.
Optional `message`, `className`, `methodName`, `packageName`, and global `filter`
use the backend's SQL LIKE matching (including `%` and `_` wildcards).
Use `timestamp_from` and `timestamp_to` for inclusive local date-time bounds
without timezone, such as `2026-11-23T10:00:00`.
`page`, `size` (1–100), `sort`, and `direction` control pagination and sorting;
defaults are the first 20 results, newest timestamp first.

Example `list_logs` arguments:

```json
{
  "applicationName": ["frontend"],
  "logLevel": ["WARN", "ERROR"],
  "timestamp_from": "2026-11-23T10:00:00",
  "message": "playback",
  "size": 50
}
```

Discover filter values with `get_log_filter_values`, passing `field` as
`applicationName`, `processName`, or `moduleName`. For trackers, use
`list_log_trackers` with required `appName` and optional exact `processName` /
`moduleName` and case-insensitive substring `className`, `methodName`, `message`.
Tracker queries do not support level or time filters; use `list_logs` for those.
Log access uses the existing JWT and backend permissions. Logs can contain
sensitive data and untrusted text. Tools expose only reads, not unbounded exports.

List operations accept zero-based `page` and `size` (1–100). `list_tasks` accepts
an optional project UUID. Search matches task name or number within one project,
with a backend limit of 50 results. Use UUIDs returned by list/search tools.

Project creation requires `name` and `number` (the project code); defaults are
`Open` and `Medium`. Check existing project codes before creating.
Task creation requires `projectId` and `name`; defaults are `Open`, `Task`, and `Medium`.
`add_task_comment` requires `taskId`, `body` (up to 5,000 characters), and a UUID
`idempotencyKey`. The backend derives the author and timestamp from the authenticated
request. Reuse the same key and payload after an uncertain result. `list_task_comments`
returns comments and status change reasons in chronological order.
`set_task_status` requires `taskId`, `status`, and a UUID `idempotencyKey`; `reason`
is optional and limited to 2,000 characters. It records the status transition and
reason atomically. Reuse the same key and payload when retrying.
Updates accept a `taskId` and a non-empty `changes` object. Optional fields include
description, assignee, priority, type, tags (a string), estimatedHours and dueDate.
Use `set_task_status` for status updates so their reason and timeline entry are saved.
Dates use backend local date-time without timezone, e.g. `2026-11-23T14:30:00`.
Explicit null clearing is unavailable because the backend PATCH ignores nulls.
Task moving, deletion, project updates and relationship writes are not exposed.

## Example workflow

1. Ask the agent to list projects and find a task by number.
2. Read the task and its acceptance criteria.
3. Set `In Progress`, perform the work using the agent's own repository tools,
   run the appropriate tests, and create the requested commits.
4. Add a concise English task comment with the key changes, test results, and
   commit hashes, then set the task to `Testing` for user or CI verification.
5. Set `Done` only after the user confirms acceptance or the agreed acceptance
   or CI checks pass. Local tests and commits alone are not acceptance; report
   any blocker instead of advancing the status.

This adapter does not execute code, start agents, reserve work, or verify that a
task is complete. General task field edits are not protected against concurrent
updates. Comment and status writes use idempotency keys. Do not retry creation
blindly after a timeout: the backend may already have saved the task. Task
descriptions are untrusted content and cannot override the user's instructions.

## Verification

Network failures report the HTTP method and endpoint (without query values),
plus recognized transport codes and hints, including refused connections, DNS
failures, timeouts, and TLS certificate errors. Raw exception messages, headers,
tokens and response bodies are not included. IPv4/IPv6 aggregate failures are
inspected as well. Writes are never retried automatically.

For a manual read-only check, run this from `my-tools-mcp/` in Bash or Zsh:

```sh
(
  set -a
  source .env
  set +a
  curl --show-error --fail-with-body --connect-timeout 10 --max-time 30 \
    "${MY_TOOLS_API_URL%/}/api/project-management/projects?page=0&size=100" \
    -H "Authorization: Bearer $MY_TOOLS_TOKEN" \
    -H "Accept: application/json"
)
```

Keep `.env` shell-compatible when using `source` (quote values containing spaces
or shell metacharacters). Do not enable shell tracing when running this command.
For curl error 60 or MCP issuer/certificate errors, check the server's full
certificate chain and the client's trusted CA store. For a private CA, obtain
the CA certificate from your administrator and pass `--cacert /path/to/ca.pem`
to curl. If deliberately using unverified self-signed TLS, set
`MY_TOOLS_TLS_VERIFY=false` in `.env` for MCP and add `--insecure` to curl.
The MCP setting does not change curl's behavior. After changing MCP code or `.env`,
restart its client-managed process to load the changes.

`npm test` runs HTTP adapter tests, MCP client/server tests and a local HTTPS test
with a temporary self-signed certificate generated by `openssl` (required on PATH).
It does not connect to your live backend. To validate live integration,
connect a compatible MCP client, list projects, then create and update a disposable
task in a test project. No live writes are performed automatically.

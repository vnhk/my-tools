# My Tools - Project Notes

> **IMPORTANT**: Keep this file updated when making significant changes to the codebase. This file serves as persistent memory between Claude Code sessions.

Follow [AGENTS.md](AGENTS.md) for MCP access, implementation and local verification. Before extending a controller, service or storage flow, check the [Java skill](.agents/skills/class-size-refactoring/SKILL.md) and [storage skill](.agents/skills/file-storage-manager/SKILL.md) as applicable. Use the [frontend guide](../my-tools-react/AGENTS.md) for React. Keep local E2E execution disabled unless the user explicitly requests it.

## Overview
Multi-module Maven project (`com.bervan:my-tools`) — a suite of personal productivity and lifestyle applications built on Spring Boot (REST API). Frontend is React (`my-tools-react`). All modules share common infrastructure from `common` and `core` libraries.

## Modules

| Module | Description |
|--------|-------------|
| `common` | Shared base components, services, auth, search |
| `pocket-app` | Personal note storage with encrypted items in "pockets" |
| `invest-track-app` | Investment portfolio tracking, FIRE projections, budget management |
| `spreadsheet-app` | Browser-based spreadsheet editor with formula support |
| `project-mgmt-app` | Project management |
| `canvas-app` | Collaborative canvas/notebook with draggable elements |
| `streaming-platform-app` | Video streaming platform |
| `interview-app` | Technical interview management and live interview conductor |
| `my-tools-app` | Main deployable app integrating all modules |
| `english-text-stats-app` | Ebook/text analysis for vocabulary learning |
| `file-storage-app` | File manager: disk storage + DB metadata |
| `learning-language-app` | Flashcard-based language learning |
| `shopping-stats-server-app` | Product price monitoring and shopping analytics |
| `cook-book` | Digital recipe manager with fridge-based search |

## Shared Architecture Patterns

All modules follow the same conventions:
- **Framework**: Spring Boot 3.2.8 + Java 17
- **Persistence**: Spring Data JPA, TABLE_PER_CLASS inheritance
- **Entities**: Extend `BervanOwnedBaseEntity` (multi-tenancy), `deleted` flag (soft deletes)
- **History**: `@HistorySupported` annotation + `Set<History*>` for audit trail
- `BaseService<ID, Entity>` resolves the concrete entity type through intermediate service classes with Spring `ResolvableType`. Use scoped searches for owned records. Direct repository lookups require explicit access checks.
- **Views**: Extend `AbstractBervanTableView` or `AbstractBervanEntityView`
- **Config**: `src/main/resources/autoconfig/*.yml` — auto-generates UI form/table columns
- **Excel I/E**: `ExcelIEEntity<UUID>` for import/export support

### Shared REST endpoints

Use `BaseOwnedController` for protected CRUD and search helpers on owned records. Pick a subclass only when its routes match the resource's existing API.

- `OwnedImportExportController` adds filtered JSON export and multipart import with configurable DTOs.
- `OwnedResourceController` also provides detail and soft delete. It supports a separate detail DTO.
- Keep partial writes, child collections, version checks, attachment cleanup and custom deletion explicit whenever the standard operation would change behavior.

See the [backend refactoring audit](BACKEND_REFACTORING.md) for module revisions, line counts and verification scope.

## Build

```bash
# Build all modules (from root)
mvn clean install -DskipTests

# Build individual module
cd <module> && mvn clean install -DskipTests
```

## Individual Module Notes
`docker/jenkins/` provides a separate on-demand Jenkins controller, single agent
and CI-only Docker daemon. Its lifecycle wrapper never loads production Compose
or application/MCP `.env` files and only stops CI services. It currently provides
installation, a smoke job and a multi-repository build/test/image-export pipeline.
Incremental builds compare repository commits with a checksummed successful
artifact snapshot, rebuild transitive Maven consumers and reuse unchanged images.
Use `FORCE_REBUILD` to rebuild all components. Successful builds with integration
disabled still advance the artifact cache; integration validation is tracked
separately and runs when re-enabled for unvalidated inputs. Failed builds do not
advance the baseline. After promotion, maintenance retains three labeled build
versions per component and targets 5 GB of builder cache on the idle CI daemon.
Keep maintenance isolated from host Docker, volumes and deployment state.
See `docker/jenkins/README.md` for cache and test behavior.
The release pipeline never loads production environment files or deploys containers.
`Jenkinsfile.deploy` defines a separate manually triggered production job. It uses
a temporary local container with the host Docker socket to run checked-out tooling, preserving the current
Compose project/data mounts and replaces only backend/frontend containers, with
HTTP readiness checks and image rollback. The agent has host Docker access;
production `.env` is mounted only into the temporary deployment container;
database schema/data rollback is not automated. See `docker/jenkins/README.md`.
Deployment paths are derived from the server checkout, the Compose project from
existing containers and its private state directory is created automatically.
Only the action and optional source build are job parameters; no /opt or /etc
copies need synchronization. Unchanged backend images are not restarted for a
frontend-only release.
See `docker/jenkins/README.md` before running it on the server.

`my-tools-mcp/` is a standalone Node.js stdio MCP adapter for the Project Management
REST API. It uses `MY_TOOLS_API_URL` and an existing user JWT in `MY_TOOLS_TOKEN`.
The MCP process loads these values from `my-tools-mcp/.env` independently of the client's working directory; credentials are not needed in client configuration.
It also provides read-only log queries, filter-value discovery and tracker queries through `/api/logs`.
Body & Health exposes version-checked goal edits, creation, soft deletion and read-only exercise lookup. Invest Track remains read-only.
It is not a Maven module and does not add backend authentication or task execution.
See `my-tools-mcp/README.md` for setup, tools and limitations.

Invest Track budget entry attachments are stored as binary content in dedicated database records linked to one budget entry. Their metadata is loaded separately from content; image compression runs on the backend before storage. See `invest-track-app/CLAUDE.md` for the attachment API and limits.

Each module has its own `CLAUDE.md` with detailed architecture notes:
- See `canvas-app/CLAUDE.md`, `cook-book/CLAUDE.md`, `english-text-stats-app/CLAUDE.md`
- See `file-storage-app/CLAUDE.md`, `interview-app/CLAUDE.md`, `pocket-app/CLAUDE.md`
- See `shopping-stats-server-app/CLAUDE.md`, `spreadsheet-app/CLAUDE.md`
- See `invest-track-app/CLAUDE.md`, `learning-language-app/CLAUDE.md`
- See `streaming-platform-app/CLAUDE.md`, `project-mgmt-app/CLAUDE.md`
- See `my-tools-app/CLAUDE.md`, `common/CLAUDE.md`

## Important Notes
1. All modules depend on `common` which must be built first
2. Docker: each module has a multi-stage Dockerfile; root `docker-compose.yml` for full stack
3. `env_my_tools` — environment configuration file
4. External scraper modules in `profile-stealth/` (shopping-stats scraper)

File storage supports injected module-specific metadata tracking policies. Streaming Platform supplies the HLS segment rule; file-storage itself has no dependency on streaming configuration. Excluded files remain on disk and participate in folder ZIP exports, while synchronization only removes their metadata records.

Browser diagnostics use the existing RabbitMQ log pipeline through the authenticated common-module `/api/client-logs` endpoint. Media playback reports bounded, redacted diagnostics so TV issues can be investigated from the Logs module.

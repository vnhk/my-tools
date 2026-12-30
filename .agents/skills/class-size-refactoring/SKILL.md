---
name: class-size-refactoring
description: >-
  Plan, implement or review Java controllers, services and shared workflows in my-tools.
  Use before adding endpoints, CRUD, repeated rules or a new responsibility. Select existing
  base classes, preserve API and data behavior and split classes over 500 lines of logic.
---

# Reuse and boundaries across Maven modules

## Select a contract first

Read the nearest caller, tests, module notes and [shared infrastructure](../../../common/CLAUDE.md). Search the target module and `common/src/main/java/com/bervan/common/` for the operation and its variants. Check actual methods and inherited Spring mappings before selecting a parent.

| Required behavior | Existing option |
|---|---|
| Entity persistence, scoped reads, sorting, counts and validation | `service/BaseService<ID, T>`, existing module service, `SearchRequest`, `EntityConfigValidator`, `BervanDTOMapper` |
| Protected CRUD and search helpers, no inherited routes | `controller/BaseController<T, ID>` for compatible entities, `BaseOwnedController<T, ID>` for owned entities |
| Owned UUID entity with both filtered JSON export and multipart import | `OwnedImportExportController<T>` adds GET /export and POST /import. Check transfer DTOs. |
| Both transfer routes plus standard detail and soft delete | `OwnedResourceController<T, D>` also adds GET and DELETE /{id}. Detail and transfer DTOs can differ. |
| Domain-specific flows shared within one module | Reuse the module abstraction first, such as `AssetRestController` and `AssetSnapshotService` for valuations. |

- Keep the narrowest parent whose entire route set belongs in the API. A resource with only detail must not gain delete or import. Keep aggregates, non-entity projections and special commands explicit. Never change inheritance of a persistence model to fit a controller.
- For example, compare `BudgetEntryRestController` and `WalletRestController` in Invest Track. Budget reuses transfer routes while retaining JSON and multipart writes, receipt handling and custom deletion. Wallet uses standard detail and soft delete. Share behavior only where contracts match.
- Keep HTTP binding and status translation in the controller. Delegate use cases to a service. Extract independent parsing, calculations, external I/O or a batch workflow when they start to obscure the main path. Check for an existing strategy before adding a branch. Prefer private methods or pure helpers for local details. Use constructor injection for dependencies and keep shared infrastructure free of module imports.

## Preserve the behavior that made the original code necessary

- Check `loadById(ID)` and the scoped `load` and `loadCount` paths. `findById`, `deleteById` and `loadById(Set<ID>)` on `BaseService` access the repository directly. Inspect overrides, owner and deleted criteria, including for bulk operations. Controller inheritance alone gives no access guarantee.
- `BaseController.update` copies matching mutable declared DTO fields, including nulls, except the ID. `patchUpdate` skips mapped nulls. Verify default values, explicit clears and fields omitted from requests. Keep child collections, versions, history, attachment cleanup and custom cascades explicit. Preserve models, mappings, schema, stored data and wire contracts during refactoring.
- Check transaction propagation and rollback after moving methods across Spring proxies. Self-calls can bypass interception. Preserve the same lock for shared state, owner context, request ordering and failure cleanup. Keep established callers working without creating extra layers that only forward calls.
- Split responsibilities before they accumulate. A class with **more than 500 lines of functional logic** must be decomposed. Count method behavior including validation, orchestration, branching and recovery. Exclude imports, fields, constructor boilerplate, accessors, generated methods, comments and blanks. Review extracted classes too.

## Before commit

1. Compare old and new HTTP methods, paths, request conditions, DTOs, filters, status codes and side effects including inherited mappings. Confirm the repeated implementation was removed. Inspect each changed module's own Git diff. See the [earlier audit](../../../BACKEND_REFACTORING.md) for scope and measurement.
2. Run `bash ../.agents/skills/class-size-refactoring/scripts/review-staged.sh` **inside each staged module**. The report flags physical size and possible contract changes for review. Review logic manually. A count cannot prove access control or measure functional lines.
3. Add focused regression cases for the affected behavior, including negative paths such as foreign IDs, deleted rows, omitted values or failed transactions. For shared changes check representative consumers. Follow [AGENTS.md](../../../AGENTS.md) for local tests, E2E limits and commits.

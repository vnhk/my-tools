# Backend refactoring audit

CORE-98842 · 2026-12-30

Production Java fell from **55,224 to 53,008 lines** across 15 modules. The reduction of **2,216 lines (4.01%)** falls short of the 30% target. Twelve modules changed. The largest reduction came from Invest Track, including Budget, with 1,058 fewer lines (11.65%).

## Scope and measurement

Each module has its own Git history. The table counts physical lines in all tracked `src/main/java/**/*.java` files at both revisions, including models, comments, blank lines and new helper classes. Each final line counts even without a trailing newline. The production diff adds 2,271 lines and removes 4,487. Separate Java test sources gained 1,485 lines, leaving a net reduction of 731 lines across production and test Java combined.

| Module | Before | After | Lines before | Lines after | Change | Scope |
|---|---|---|---:|---:|---:|---|
| `canvas-app` | `ab47d5f` | `0fecbdc` | 470 | 460 | -10 | Standard save and soft delete |
| `common` | `74d2ac8` | `268c186` | 6,744 | 6,661 | -83 | Scoped reads, validation and optional REST endpoints |
| `cook-book` | `dd45c99` | `b524772` | 7,772 | 7,621 | -151 | Transactional fitness operations, diet totals and ingredient transfers |
| `english-text-stats-app` | `0cf7352` | `0cf7352` | 943 | 943 | 0 | Retained word-learning rules |
| `file-storage-app` | `43d0021` | `43d0021` | 4,394 | 4,394 | 0 | Retained owner checks and coordinated disk and database operations |
| `interview-app` | `33b65e2` | `3dcfb43` | 2,605 | 2,519 | -86 | Shared resource endpoints with specialized question searches |
| `invest-track-app` | `b020a72` | `02e5df0` | 9,083 | 8,025 | -1,058 | Budget, receipts, investment strategies, asset and valuation history |
| `learning-language-app` | `39e0b77` | `0c35826` | 1,606 | 1,583 | -23 | Word details and transfer DTOs |
| `my-tools-app` | `724f991` | `724f991` | 879 | 879 | 0 | Retained application setup and authentication |
| `photo-library-app` | `4fb93c8` | `cc32054` | 1,580 | 1,560 | -20 | One ZIP writer for albums and selections |
| `pocket-app` | `1bce51e` | `ba3c38b` | 1,018 | 967 | -51 | Standard operations with explicit updates and cascades |
| `project-mgmt-app` | `2c11ae2` | `baf40ad` | 1,995 | 1,948 | -47 | Project and task routes with separate detail and export DTOs |
| `shopping-stats-server-app` | `d4dd1e9` | `8175ced` | 5,936 | 5,850 | -86 | Offer filtering, parameter binding and response mapping |
| `spreadsheet-app` | `4ee1570` | `d733479` | 2,000 | 1,780 | -220 | Formula shifts, save and soft delete |
| `streaming-platform-app` | `6b93fd1` | `830841d` | 8,199 | 7,818 | -381 | Audio storage, metadata, playlists and series navigation |
| **Total** | | | **55,224** | **53,008** | **-2,216** | |

## Decisions

- The Budget entry controller went from 399 to 221 lines. Updates and deletes use scoped ID lookups. Tag resolution shares one lookup per request. Budget attachments, partial updates and validation remain explicit.
- Three asset controllers share valuation operations and seven investment strategies reuse workbook and report handling. Selection thresholds and date naming conventions stay with the appropriate strategies.
- The audio storage service went from 1,482 to 675 lines. The streaming configuration loader went from 639 to 397 lines. The largest production Java file across all modules now has 685 lines.
- Further consolidation would require reviewing different ownership, update, import, cascade and storage contracts. The refactor leaves these differences visible and keeps persistence models, repositories, schema and resources unchanged.

## Verification

- Built all 15 modules offline from fresh archives of the committed sources. Ran 243 tests with no failures, errors or skips. This includes unit tests, Spring MVC checks and isolated database tests. The E2E application module was excluded from test execution.
- Compared Spring MVC handler mappings on compiled baseline and final classes without starting the application. All 406 mappings across 57 REST controllers matched, including HTTP methods, paths, request conditions, parameter names, resolved parameter type names and parameter annotations. One commented-out ProductStats mapping was excluded. Matching mappings alone cannot prove identical responses or database behavior.
- Checked the module diffs for persistence annotations, model and repository paths, production resources and whitespace errors. No live data or migration was used.
- Frontend commit `29f89a4` adds three type-checked E2E cases for valuation history, asset edits and CSV export. E2E tests were not run.

## Task references

CORE-98842, CORE-98843, CORE-98844, INVEST-94000, INVEST-94001, STRM-77527, STRM-77528, COOK-94125, INTER-0005, PHOTO-0008 and PRSTAT-87211.

---
name: file-storage-manager
description: >-
  Implement or review managed file reads, uploads, edits, moves, deletion, metadata
  and library reloads across my-tools Java modules. Preserve ownership, originals
  and consistency between disk, database and indexes using existing storage services.
---

# Managed file operations

Read the relevant method in `file-storage-app/src/main/java/com/bervan/filestorage/service/FileServiceManager.java`, the module's caller and [storage notes](../../../file-storage-app/CLAUDE.md). Use the existing operation and inject only the required services. Keep ownership, collision handling, rollback and path resolution in the storage layer.

## Choose the operation

| Intent | Existing behavior to reuse |
|---|---|
| Upload a new file, create a directory, import a ZIP | `save(MultipartFile, description, path)`, `createEmptyDirectory`, `saveAndExtractZip` |
| Read an authorized original | `getMetadata` and `getFile` with permission checks. Keep the primary storage owner distinct from users with shared access. |
| Replace content of a known managed file | `updateFileContent` when its edit semantics fit. Check size metadata and the caller’s recovery requirements. |
| Rename, move or copy | `renameFile`, `moveFileToPath` and `copyFileToPath` handle permissions and destination logic. |
| Remove or recover | `delete` moves metadata to trash. `restoreFromTrash` restores it. Permanent deletion is a separate, explicitly authorized operation on trashed items. |
| Load existing library metadata | `StartupMetadataLoader.load` groups by `storageOwner` and checks disk existence. Use the rejection callback when per-record reporting is needed. |

- Use configured logical roots, leading `/` and trailing `/` for directory metadata paths. Resolve physical paths through `FileDiskStorageService` with the correct owner. Scope metadata queries by owner. Never infer the disk root from a collaborator's username or bypass permission checks to simplify a read.
- Keep upload and replacement distinct. Never pre-delete an original, remove a conflicting disk file or purge trash to make a save succeed. Stream large files and preserve their size. Read returned metadata for the stored ID, path and filename because collisions can rename uploads. Respect tracking policies and avoid treating directory metadata as the uploaded file.
- A library upload succeeds only after the required indexing step. Report storage, indexing and preview failures separately. Leave recoverable originals intact. Reuse the module's format rules for upload, reload and preview. For an example see [Photo Library](../../../photo-library-app/CLAUDE.md).
- Use the storage facade for managed writes. Direct filesystem access is limited to unsupported operations such as short-lived scratch files cleaned in `finally`, required in-place library edits on an authorized, resolved file with metadata reconciliation, or read-only enumeration in a dedicated synchronization flow. Use existing synchronization and tracking policies for registration. Ordinary startup reloads must follow their module's discovery contract.

## Verify the affected operation

Use temporary fixtures. Check permissions across two owners, conflicting names, storage or indexing failure, retry and reload when applicable. Assert original bytes and metadata identity where preservation is required. Check trash and restore separately from permanent deletion. Do not exercise destructive scenarios on user libraries.

# Najm Storage fix plan

**Proposed · 2026-12-20 · Based on `najm-storage@4.2.0` (`7ca62f7`)**

Prevent permanent data loss first. Then bring the database, filesystem, Studio and browser clients into agreement about what each operation does. A ticked box is built: see Status.

The review ran the package test script with **226 passes and zero failures**. Separate reproductions used temporary local files, SQLite with foreign keys enabled, in-memory PostgreSQL through PGlite and fake IndexedDB. MySQL was reviewed from source only. The cases below need permanent regression coverage.

## Status

Phase 1 was built on 2026-12-29 for the unsafe operations. Bucket renames were refused until they were built, last.

It was run on Windows and Linux, SQLite, PGlite, PostgreSQL 18 and MySQL 8.4.

Phase 2 was built on 2026-12-29. Its tests use the tables that drizzle-kit makes from the shipped schemas, on SQLite and PGlite, and on a MySQL server when `STORAGE_TEST_MYSQL_URL` names an empty database and `mysql2` is installed. They were run on MySQL 8.4 in `utf8mb4`, which the shortened tag id now allows, and many tag changes at once were run on PostgreSQL 18 and MySQL 8.4.

Phase 3 was built on 2026-12-29. Listings were compared with a plain JavaScript model over random names on local files, SQLite, PostgreSQL 18 (sorted as English) and MySQL 8.4, and a page among 20,000 files took at most 0.2 s. The browser stores were upgraded across tabs in Chromium; Firefox and Safari were not tried.

The bucket renames of 1.3 were built on 2026-12-29, after 5.0.0. What a rename of 4.2 left turned out to lose files on 5.0.0 too: a file written under the old name replaced the renamed one, because both had one id. That is refused now, and `checkBuckets` is the report; the repair is in the README, and the tests run it. Renames of a bucket in use were tried on PostgreSQL 18 and MySQL 8.4, 40 seconds each, with twelve connections saving, tagging, moving and deleting tags: over 600 renames on each and no file lost, changed or under a wrong id. The published 4.2.0 then renamed buckets in a database and on local files, and the packed 5.1.0 reported, repaired and renamed them. That run showed that the repair first written for local files was wrong: 4.2.0 moves the folder of a listed bucket and leaves the old name in the list. Studio has no screen for buckets, so none for this. Nothing of this plan is left.

Seen there, and older: moving a file while one of its tags is being deleted could fail with a server error and change nothing. Fixed after 5.1.0: the move holds the file's tags and leaves out one that is gone.

The two release checks were run on 2026-12-29 and asked for no change to the code:

- **Data of 4.2.0.** The published 4.2.0 wrote 1,114 files (nested, accented and Arabic names, pictures with the wrong extension, an empty folder, a labelled and protected bucket, tags with one renamed, a Trash with a folder and a name that is also live) on local files, SQLite with and without foreign keys, PostgreSQL 18 and MySQL 8.4. The new version changed nothing by starting, except to add the buckets it was configured with, and read everything back byte for byte. After it had moved, tagged, trashed, restored and deleted files, 4.2.0 opened the same data again with nothing missing, and could still write and tag. On MySQL this included the column change of the changelog.
- **The Studio of 4.2.0 on the new server**, in Chromium, on local and SQLite storage: browsing, preview, upload, folders, rename, cut, copy, paste, tags, deletion, Trash and sharing. It works, and what the new server refuses it refuses before any change. The same clicks on the 4.2.0 server replaced a file on rename, and deleted a live file for good from the Trash screen.

Not tried: MariaDB, and the old Studio in Firefox or Safari. Two limits are older than this plan and stay: a folder cannot be renamed or moved on database storage (404, it was a 500), and a file name with a bare `%` is refused (400).

The version is 5.0.0. The packed 5.0.0 was tried in a separate copy of School on 2026-12-29: types, safe tests, route security and the production build pass without a change to School. Photos, icons, homework files, receipts, teacher files and card backgrounds were added, replaced, read and deleted through its server on 4.2.0 and on 5.0.0. The answers differ only in the type of a picture whose extension is wrong, and each version works on the files of the other.

`najm-api` (it asks for `^4.1.0`) and `najm-rag` (`^4.0.1`) need a release that accepts 5.0.0. An application that overrides the version, as School does, can adopt it before.

## Delivery order

| Phase | Scope | Ready when |
| --- | --- | --- |
| 1 · P1 | Trash, move and rename safety | Failures and retries preserve unrelated files. Studio describes the actual outcome. |
| 2 · P2 | Tags, buckets and media types | Renames preserve relationships. Configured buckets appear. Headers match image bytes. |
| 3 · P2 | Listing, sharing and browser upgrades | All pages are reachable, link capabilities are accurate and existing stores upgrade cleanly. |

Ship the P1 protections independently if the schema work takes longer. Where a provider cannot guarantee a safe operation, reject it before any write and explain the limitation in Studio. Keep the existing service-only mode, guard configuration, custom validator, serve URLs and cache defaults intact.

## 1. Prevent irreversible changes

### 1.1 Separate live deletion, Trash and permanent removal

Work in [StorageService](src/StorageService.ts), [StorageStudioController](src/StorageStudioController.ts), [LocalStorageProvider](src/providers/LocalStorageProvider.ts), [DbStorageProvider](src/providers/DbStorageProvider.ts) and the [Studio explorer](src/studio/features/explorer/).

- [x] Keep the generic REST, MCP and service single-file delete operations scoped to the active file. Remove the local provider's fallback from an unsuccessful live unlink to unlinking the Trash path.
- [x] Give Studio a distinct purge operation that targets only a Trash entry. Update [TrashView](src/studio/features/trash/components/TrashView.tsx) and the controller together. Reject ambiguous legacy requests when a live file and a trashed copy coexist. Keep existing local `.trash` entries visible and recoverable.
- [x] Remove the automatic hard-delete fallback from both single and batch requests. A missing source, unsupported operation or failed rename must leave existing bytes intact. Return a conflict for restore into an occupied path and for a second move into an occupied Trash slot. Preserve both versions.
- [x] Honor `capabilities.trash` throughout Studio. The bundled SQLite, PostgreSQL and MySQL schemas lack `deletedAt`. For these schemas, offer only an explicitly confirmed permanent delete and hide restore. A request from an older client expecting Trash must fail safely. Keep custom schemas with Trash support working. Defer adding database Trash to a separately reviewed migration.
- [x] Check `failed`, `success` and `restored` before clearing selection or closing a dialog. Report failures per file. Audit only completed operations with the correct action.

**Regression cases** — Save A, trash A, save B at the same path. Purging A must leave B byte-for-byte intact. In a fresh run, restoring A must preserve both and return a conflict. Repeat a soft delete twice, simulate a filesystem error and submit a batch containing one missing path. Verify Trash contents, active bytes, UI feedback and audit entries. Run the unsupported case against each bundled schema.

### 1.2 Make moves safe on conflict and failure

- [x] Remove the preemptive destination delete in `StorageService.moveFile`. Pass overwrite intent through [IStorageProvider](src/types.ts) and apply it inside the provider. Reject collisions by default. Require explicit replacement from rename, drag, move and paste. Treat identical normalized paths as a no-op.
- [x] For local files, use a filesystem operation that fails if the destination exists for no-overwrite moves. Avoid a separate existence check followed by an unconditional rename. For replacement, use a same-volume atomic replace where available. Reject unsupported cases without removing either file. Cover directories and case-only renames separately.
- [x] For database moves, resolve source, destination, file ID changes and tag assignments in one transaction. Use the constraint-safe sequence in 2.1. Emit events and invalidate previews only after success.

**Regression cases** — Exercise omitted, false and true overwrite values. Test missing source, occupied destination, concurrent writers, forced failure during replacement and a tagged source. Check both paths, contents and tags after each attempt on Windows, Linux and the supported database dialects.

### 1.3 Keep bucket names and stored identities consistent

- [x] Until a complete rename is available, reject the rename before mutation. Check for an occupied destination including unregistered directories and namespaces containing files. Preserve simultaneous label and policy edits.
- [x] Locally, update the directory and the correct name in `.buckets.json` for registered and discovered buckets. Stage the registry update, serialize conflicting mutations and record enough state to recover after interruption. Test a failed registry write after the directory moved.
- [x] In the database, move the bucket row, file namespaces, derived `namespace/path` IDs, tag namespaces and file-tag links together. Preserve opaque tag IDs as described in 2.1. Reject collisions and roll back the full transaction on failure.
- [x] Before enabling renames on existing installations, provide a read-only report of mismatched file IDs, duplicate target identities and orphaned links. Refuse affected writes until reconciled. Never infer which of two conflicting files to discard. Document backup, explicit repair and post-repair checks.

**Regression cases** — Rename `reports` to `archive`, then write a different file at the original `reports/a.txt`. Verify independent contents, tags, counts and settings in both namespaces after restart. Inject a failure halfway through the rename and verify the original state survives.

## 2. Restore consistent provider behavior

### 2.1 Preserve tags across file moves, tag edits and retries

The [tag test fixture](test/tags.test.ts) omits the foreign keys in the [SQLite](src/schema/sqlite.ts), [PostgreSQL](src/schema/pg.ts) and [MySQL](src/schema/mysql.ts) schemas. Updating a referenced file ID before its links fails under the shipped constraints.

- [x] Run integration tests against tables generated from the exported schemas. Enable SQLite foreign keys and verify the constraints before testing. Include PGlite and an isolated MySQL instance.
- [x] Within one transaction, capture affected assignments, detach links, update file identities and restore links against the new IDs. Preserve assignment timestamps. Check affected rows using each driver's result shape. Reuse this sequence for bucket renames. Test rollback after detaching links.
- [x] Give newly created tags stable opaque IDs. Keep existing IDs valid and resolve tags by the unique namespace and normalized name. Share that lookup across create, set and patch. Validate the whole change before replacing assignments and make each file update transactional.

**Regression cases** — Move a tagged file and verify lookup in both directions. Rename tag `first` to `changed`, create `first` again and assign both. A failed assignment must preserve every prior link. Check counts after move, rename, rollback and delete.

### 2.2 Apply fixed bucket configuration

- [x] Forward `config.buckets` through [StoragePlugin](src/StoragePlugin.ts) to `seedFixedBuckets`. Make repeated startup idempotent without relying on database error messages. Preserve existing bucket metadata and surface real initialization failures.
- [x] Boot through the plugin with one string and one full bucket object. Check empty bucket visibility, restart twice and verify labels and protection flags. Include an existing directory missing from the registry.

### 2.3 Serve the correct media type

- [x] In [StorageService](src/StorageService.ts) and [fileUtils](src/fileUtils.ts), resolve supported raster image types from the actual bytes when extensions disagree. Use stored metadata where reliable and retain the conservative fallback for unknown data. Keep the upload validator and category checks in force.
- [x] Apply the same rules to file information, downloads and original-format previews. Converted previews must describe the output format. Avoid reading entire files just to list metadata.
- [x] Test a real JPEG uploaded through `processFile` as `a1_avatar.png`, plus PNG and WebP fixtures. Cover pre-existing local files and database rows. Verify unchanged URLs and bytes, accurate headers and the existing `private, no-store` default. This covers School's avatar convention without requiring a file rename or consumer change.

## 3. Complete listing, sharing and browser behavior

### 3.1 Make pagination reachable end to end

- [x] Define deterministic ordering and an opaque continuation cursor scoped to the namespace, prefix, delimiter and tag filter. Count each visible folder once. Apply the limit after collapsing folder entries and hiding placeholders. Handle literal SQL prefix characters consistently with local paths.
- [x] Implement continuation in both providers and `listFilesByTag`. Forward the cursor through the Studio controller and tag API. Add page loading to [useObjects](src/studio/features/explorer/hooks/useObjects.ts) and [useFilesByTag](src/studio/features/tags/hooks/useFilesByTag.ts). Reset pagination on filter changes.
- [x] Walk more than 1,000 files with nested folders, empty folders and tags. Compare the complete result with the expected set. Check first, middle and final pages, invalid cursors and folders spanning several pages.

### 3.2 Respect sharing capabilities

- [x] Both bundled providers report `presign: false`. Hide expiring-link controls when unavailable and offer a clearly labeled ordinary link using existing access rules. Remove the direct-URL fallback from the presign operation and return an explicit unsupported result. Keep ordinary links out of the expiring-link history.
- [x] Update [PresignModal](src/studio/features/presign/components/PresignModal.tsx), context menus, bulk actions, shared-link history and the [README](README.md). Correct the Studio route table, provider matrix and configuration example. Actual signed-link support is separate work.
- [x] Test both bundled providers and a test provider that supports presigning. Verify the latter receives the selected method and lifetime. Verify the UI never claims a direct URL expires.

### 3.3 Upgrade IndexedDB stores without losing data

- [x] In [idb.ts](src/client/idb.ts), compare declared indexes on existing stores during open. Create missing indexes during a version upgrade. Preserve records and unrelated stores. Report incompatible definitions or duplicate values for a new unique index without clearing data.
- [x] In [client/index.ts](src/client/index.ts), clear the cached connection on version change and failed open. Reopen lazily on the next request. Prevent an old connection's close handler from clearing a newer one.
- [x] Test an existing populated store gaining an index, two connections upgrading in turn, a blocked upgrade followed by retry and a failed unique-index upgrade. Verify old records and blobs after reopening.

## Verification and release

1. Add each failing regression before changing the implementation. The package test command enumerates backend files explicitly. Register new suites in [package.json](package.json) and keep Studio's real and mocked tests in their separate runs.
2. From the Najm repository root, run the package tests, build and public API check. Review any changes to exported types, especially provider methods, and document compatibility for third-party implementations.

```powershell
bun run --cwd packages/najm-storage test
bun run build:storage
bun run api:check
```

3. Record results for temporary local storage, SQLite, PGlite, MySQL and two browser tabs. Verify upgrade behavior with copies of 4.2.0 fixtures, including legacy Trash, bucket metadata and tagged files. Record any untested platform explicitly.
4. Update [CHANGELOG.md](CHANGELOG.md) and the upgrade guide with changed delete, overwrite and presign semantics. Check old Studio against the new server before rollout. Treat incompatible public behavior as a breaking change. If a migration is needed, rehearse backup and rollback on disposable copies before release.
5. Release only after all P1 reproductions pass or the unsafe operations are explicitly disabled. Keep package publication and downstream adoption separate from implementation of this plan.

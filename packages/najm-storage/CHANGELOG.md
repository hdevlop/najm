# Changelog

## 5.1.1 - 2026-12-29

- Fixed: moving a file of a database while one of its tags is deleted. The move
  was refused with a server error and changed nothing. The file now moves with
  the tags that are left.

## 5.1.0 - 2026-12-29

- `updateBucket` renames a bucket, with its files, Trash, tags, dates and
  settings, or changes nothing. It answered 409 in 5.0.0. A taken name, a bucket
  of the configuration and data that does not agree with its bucket are refused.
  The files' addresses change: `storage.bucket.renamed` says when.
- `checkBuckets` lists files, tags and buckets that do not agree, as the rename
  of 4.2 and earlier left them. The README has the repair.
- Fixed: in a database where 4.2 or earlier renamed a bucket, writing a file
  under the old name replaced the file of the same path in the renamed bucket.
  It answers 409. The renamed bucket's own files can be written again: on SQLite
  and PostgreSQL that failed.
- Deleting a bucket of a database deletes its tags. They came back with a bucket
  made later under that name.
- On MySQL and PostgreSQL, saving a file is tried again after a deadlock, as
  moving one is.
- A storage provider of your own needs no change. It may rename in
  `updateBucket` when `name` differs, or refuse, and may implement
  `checkBuckets`.

## 5.0.0 - 2026-12-29

No operation loses a file nobody asked to lose. Several answers change, so this
is a breaking release.

- Breaking: deleting a file only touches the live one. On local storage it used
  to delete the trashed copy when there was no live file of that name.
- Breaking: moving to the Trash never falls back to a permanent deletion. A
  storage without a Trash, such as every bundled database schema, answers 409;
  send `hard: true` to delete for good. `batchDelete` also returns `errors`,
  the reason each file in `failed` was left.
- Breaking: `moveFile` and `copyFile` refuse a taken destination (409) unless
  `{ overwrite: true }`. Copying used to replace it. Replacing happens in one
  step: the destination used to be deleted first, and was lost when the move
  then failed or the source did not exist.
- Breaking: restoring over a live file, and trashing a second file of the same
  name, answer 409 and keep both. Each used to replace the other version.
- Breaking: renaming a bucket answers 409. It left the files, their ids and
  their tags under the old name.
- `POST /storage-studio/trash/purge` and `StorageService.purgeFile` delete a
  trashed copy for good. `DELETE …?hard=true` still does so for an older Studio
  and answers 409 when a live file has the same name.
- A database move keeps the file's tags, works under the foreign keys of the
  bundled schemas, and no longer reports "Source not found" after moving on
  PostgreSQL. Moves that cross each other are tried again after a deadlock.
- Deleting a bucket checks its name, which could lead out of the storage
  folder. Changes to `.buckets.json` made together are all kept, and a file
  that cannot be read is no longer replaced by an empty list.
- A file whose name only begins with `.trash` is listed like any other.
- Studio shows why a file was not deleted, moved, restored or pasted and keeps
  it selected. Folders keep their name when moved or pasted. A rename, move or
  deletion is sent once in React's StrictMode.
- The Trash screen shows its Restore button, which the next column covered.
- New tags have an opaque id. An id used to be made from the name, so after
  renaming a tag, creating one with the old name returned the renamed tag, and
  assigning it failed. Existing ids stay valid; find a tag by its name.
- A file's tags change in one transaction: a failure leaves the earlier ones. A
  tag that stays keeps its date. Renaming a tag to a taken name answers 409, an
  unknown tag or file 404, and a name that is too long 400 before any change.
- A trashed file is not counted in its tags.
- Breaking for a configuration that never worked: `buckets` was ignored. The
  buckets are now made at the start, and one that cannot be made stops it.
- An image is described and served as the format its first bytes show, not the
  one its extension claims: in the `Content-Type` of files and previews, in
  `FileInfo` and in `storage.saved`. Paths and bytes stay as they are.
- Database storage serves a file whose extension it does not know with the type
  given at the upload, unless a browser could run it.
- The bundled MySQL tables can be created in `utf8mb4`: `storage_tags.id` and
  `storage_file_tags.tag_id` are `varchar(255)`, not 512. An existing database
  works without this change. To make it, drop the foreign key
  `storage_file_tags_tag_id_storage_tags_id_fk` first and add it again after:
  MySQL refuses to change the columns while it is there.
- Studio says which files could not be tagged.
- A listing can be read to its end. It stopped at 1000 files, and at fewer on
  database storage when folders took their place, with nothing to continue it.
  `listObjects` and `listFilesByTag` give a `nextCursor`, and Studio "Load more".
  Files come in one fixed order on every storage.
- Breaking for callers that count: `limit` counts folders too, each once.
- A prefix is taken letter for letter: on database storage `%` and `_` stood
  for any letters, and SQLite and MySQL ignored letter case.
- Breaking: `presign` answers 409 when the storage cannot make a link that
  expires, which is so for both bundled providers. It gave the ordinary address,
  which never expires. Studio offers that address as "Get link" instead, and no
  longer keeps it in the history of shared links.
- Studio's Shared and Tags pages show their contents: only their title did.
- Files listed by tag have their `url`, so that Studio can download them.
- `najm-storage/client`: an index declared for a store that already exists is
  created, with its records kept. One that they do not allow (a unique index over
  repeated values), or that exists with another definition, is an error that
  names it; it was ignored before. Nothing is ever cleared.
- `najm-storage/client`: a storage goes on after another tab upgraded the
  database, after `close()` and after an open that failed. It used to answer
  every later request with the same error. An upgrade that another tab blocks is
  a `BlockedError` after three seconds, and goes on once that tab lets go.
- For an own provider: `ensureBucket` is new, for `buckets`. One without
  `listObjects` gets prefixes, folders and pages, cut from its `list`.
- For an own provider: `move` and `copyFile` receive `{ overwrite }` and must
  refuse a taken destination without it; `purge` is new and optional.

### Upgrading from 4.2.0

- No migration is needed, and starting the new version changes no stored data
  apart from adding the buckets you configure. 4.2.0 can open the data again if
  you go back.
- A Studio page of 4.2.0 that is still open goes on working. On database storage
  its Delete is refused ("This storage has no Trash") until the page is reloaded:
  it promised a Trash, and the file was deleted for good. Its Share is refused on
  both bundled providers, and "Delete forever" does nothing, without saying why,
  while a live file has the same name.
- Pictures whose extension is wrong are served with another `Content-Type` than
  before, for example `image/jpeg` for a JPEG named `photo.png`.

## 4.2.0 - 2026-12-13

- Served files and previews are sent with `Cache-Control: private, no-store`
  by default. They used to be `public, max-age=31536000`, so a shared cache
  could keep a file fetched with credentials and a browser kept it for a year.
- `cacheControl`: the header to send instead, as a string or a function of
  `{ namespace, filePath }`. Public assets opt into caching here, for example
  `'public, max-age=31536000, immutable'`.
- `cacheMaxAge` is deprecated. When it is set and `cacheControl` is not, files
  and previews are still sent with `public, max-age=<cacheMaxAge>`. Previews
  used to ignore it.

## 4.1.0 - 2026-11-17

- `validator`: a `StorageValidator` subclass that replaces it wherever it is
  injected, for application upload rules such as per-namespace categories.
- A second `storage()` (another server, a test) replaces the guards the
  previous call put on the shared storage controllers instead of adding to them.

## 4.0.1 - 2026-11-16

- The studio keeps its emerald accent: `dark` is set on the theme provider
  element. A nested `.dark` wrapper re-declared every token and turned
  `text-primary` icons near-black.
- The studio mounts after hydration, so Next hosts no longer report
  "Hydration failed" for its client router.

## 4.0.0 - 2026-10-04

- Breaking: require Najm Kit 3 for the studio dependency; backend and storage APIs are unchanged.
- Require Hono ^4.13.12 and Sharp ^0.35.5.

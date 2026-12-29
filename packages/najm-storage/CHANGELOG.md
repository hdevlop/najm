# Changelog

## Unreleased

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
- For an own provider: `move` and `copyFile` receive `{ overwrite }` and must
  refuse a taken destination without it; `purge` is new and optional.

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

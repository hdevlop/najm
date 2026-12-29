# Changelog

## 6.0.0 - 2026-12-29

- Breaking: aggregate Storage 5. Deleting, moving, copying and restoring files
  no longer replace or lose another file: a taken name, and a move to the Trash
  on storage that has none, answer 409. `buckets` are made at the start, and
  `presign` is refused where a link cannot expire. No migration is needed; see
  "Upgrading from 4.2.0" in the najm-storage changelog.
- `createNajmServer` and its options are unchanged.

## 5.1.0 - 2026-11-17

- `createNajmServer(options)` (also `najm-api/server`) registers cors,
  database, cache, i18n, validation, rateLimit, events, email, guards, auth,
  mcp and storage in dependency order, then the app's `plugins`, from one
  options object. It holds the shared policy: sign-in by default with auth,
  registered before it; Redis when a URL is set and required in production,
  memory during a build; one trusted proxy in production and none, skipped,
  locally; email from the app's env reads. A slot takes options, `false`, or a
  function returning the plugin. The preset reads no environment variable.
- Adopt najm-storage 4.1.0 (`validator` option).

## 5.0.0 - 2026-10-04

- Breaking: aggregate Auth 6, Rate 3, Email 3, and Storage 4 with the production security fixes.
- Configure trustedProxyHops explicitly behind a controlled reverse proxy; SMTP uses Nodemailer 10.

## 3.1.1 - 2026-10-03

- Adopt najm-database 2.1.1, restoring `close: false` as the default.
  Existing `database(db)` configurations preserve caller ownership;
  use `database({ default: db, close: true })` to enable automatic cleanup.

## 3.1.0 - 2026-10-03

- Export `DatabasePluginOptions` from the root entry.
- Adopt najm-database 2.1.0 and najm-auth 4.2.4. `database(db)` now closes
  supported clients on stop; shared pools must use
  `database({ default: db, close: false })`. Auth seeding retains caller
  ownership of its database.

## 2.1.0 - 2026-09-28

- Export `Owned` and the `OwnedWhere` type from the root entry, alongside the
  existing ownership policy helpers. The `najm-api/auth` subpath continues to
  re-export the complete `najm-auth` API.

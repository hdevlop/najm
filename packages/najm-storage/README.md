# najm-storage

Storage plugin for Najm with local and database providers. Includes an optional **Storage Studio** admin UI (React) exposed via built-in REST routes, plus browser-side storage modules (`najm-storage/client` and `najm-storage/client-db`).

## Installation

```bash
bun add najm-storage
```

`zod` is a peer dependency and should be installed in the consuming app.

## Core Exports

- `storage(config)` plugin factory
- `StorageService`, `StorageValidator`
- `STORAGE_SERVICE` — resolution token for the application's one `StorageService`
- File helpers: `resolveStorageMimeType`, `analyzeFile`, `getReadableFileSize`
- Path helpers: `normalizeStoragePath`, `isSafeStoragePath`, `assertSafeStoragePath`
- Upload validation: `validateUploadInput`
- Schemas: `storageNamespaceSchema`, `storagePathSchema`, `storageUploadSchema`
- DTO mapper: `toStorageFileDto`

## StorageService Convenience Methods

- `getInfoOrThrow(namespace, filePath, message?)`
- `deleteOrThrow(namespace, filePath, message?)`
- `saveBase64(namespace, filePath, base64, mimeType?)`

## Resolving storage from another package

Inside an application, inject `StorageService` as usual. From **another
package**, resolve `STORAGE_SERVICE` instead:

```ts
const STORAGE_SERVICE = Symbol.for('najm:storage:service');

if (!container.has(STORAGE_SERVICE)) {
  throw new Error('register storage() before this plugin');
}
const storage = await container.resolve(STORAGE_SERVICE);
```

A class is only a working DI token while every caller holds the same
constructor. A package that ships as `dist` resolves `najm-storage` through its
own `node_modules`, while an application may map the specifier to `src` — two
module instances, two constructors. `container.resolve(StorageService)` given
the wrong one does not throw; it builds a **second** service with none of the
application's configuration, and files go somewhere nothing serves from.

`storage()` aliases `STORAGE_SERVICE` to its own class, and `Symbol.for` returns
the identical symbol in every copy, so the token always reaches the one service
the application booted. Declare the symbol locally, as above, rather than
importing it — that keeps `najm-storage` out of your module graph when the
feature that needs it is off.

## Service-only registration

Applications that own their upload and delivery controllers can disable the
generic storage REST routes while retaining `StorageService`,
`StorageValidator`, provider configuration, events, and the stable
`STORAGE_SERVICE` alias:

```ts
server.use(storage({
  provider: 'local',
  basePath: './storage',
  routes: false,
}));
```

This prevents the generic `/:namespace/files/*` routes from competing with
application-owned exact routes. `studio: true` remains an HTTP surface and
therefore still requires an explicit `guards` configuration. For a strictly
service-only plugin, leave `studio` and `mcp` disabled.

## Browser Storage (`najm-storage/client`)

Browser-only module persisting to IndexedDB — no dependencies, safe to import in SSR code (nothing touches IndexedDB until first use). Provides a **file store** (blobs by namespace/path, mirroring the server API) and **data stores** (JSON documents with indexed queries).

```ts
import { createClientStorage } from 'najm-storage/client';

const storage = createClientStorage({
  db: 'my-app',
  stores: [
    { name: 'products', indexes: [{ name: 'price', keyPath: 'price' }] },
    { name: 'drafts' },  // keyPath defaults to 'id'
  ],
});

// Files — same shape as the server-side provider API
await storage.files.save('avatars', 'me.png', file);           // File | Blob | ArrayBuffer | Uint8Array | string
const blob = await storage.files.get('avatars', 'me.png');     // Blob | null
const url = await storage.files.objectUrl('avatars', 'me.png'); // for <img src>
await storage.files.list('avatars');                            // ClientFileInfo[]
await storage.files.delete('avatars', 'me.png');
await storage.files.listNamespaces();

// Data — documents with indexed queries
await storage.data.put('products', { id: 'p1', name: 'Widget', price: 5 });
await storage.data.get('products', 'p1');
await storage.data.query('products', { index: 'price', range: { lte: 10 }, limit: 20 });
await storage.data.count('products');

await storage.close();    // close the IndexedDB connection; the next request opens it again
await storage.destroy();  // delete the whole database
```

Notes:
- Mime types are inferred from `File.type` or the path; categories reuse the server's `FileCategory` map.
- Browser storage is per-user, per-device and evictable — call `navigator.storage.persist()` for durability and treat the server as the source of truth.

## Postgres in the Browser (`najm-storage/client-db`)

Optional entry wrapping **PGlite** (real Postgres compiled to WASM) with drizzle, so the browser can run the *same pg-dialect schema* as the server. Requires the optional peer dependency:

```bash
bun add @electric-sql/pglite
```

```ts
import { createClientDb } from 'najm-storage/client-db';
import { schema } from './database/schema';  // same pg schema as the server

const { db, client, close } = createClientDb({
  name: 'my-app',
  schema,
  persistence: 'idb',   // 'idb' (default) | 'opfs' (Web Worker only) | 'memory'
});

await db.select().from(schema.products);
```

The ~3.7 MB WASM binary is only bundled by apps that import this entry. For multi-tab apps, see [PGlite's multi-tab worker](https://pglite.dev/docs/multi-tab-worker).

## Storage Studio (Admin UI)

When the `storage` plugin is registered with `studio: true`, a `StorageStudioController` is mounted at `/storage-studio`. This provides REST endpoints consumed by the `najm-storage/studio` React frontend.

## Security Defaults

Storage HTTP routes and MCP tools require an explicit access decision. Configure `guards`
with route guards such as `isAuth()`, or pass `guards: []` only when the file
routes are intentionally public.

```ts
import { isAuth } from 'najm-auth';
import { storage } from 'najm-storage';

server.use(storage({
  provider: 'local',
  basePath: './uploads',
  guards: [isAuth()],
}));
```

`storage()` without `guards` throws during plugin setup whenever generic REST,
Studio, or MCP endpoints are enabled. Public endpoints must be written as
`storage({ guards: [] })` so accidental unauthenticated upload, list, serve,
preview, or Studio APIs do not ship silently. A service-only registration with
`routes: false` and Studio disabled has no HTTP surface and does not require
route guards.

Other default protections:

- served files and previews are sent with `Cache-Control: private, no-store`,
  so neither a shared cache nor the browser keeps a copy. Public assets opt in
  with `cacheControl` (see Configuration)
- paths are normalized and reject traversal, null bytes, malformed encodings,
  absolute paths, and empty paths
- uploads default to 10 MB max size
- dangerous executable/script extensions are blocked unless security checks are
  explicitly bypassed in lower-level helper calls
- MCP tools are disabled by default and require both `mcp: true` and the MCP
  plugin. The server-path upload tool requires a separate opt-in.

Separate file serving from management with `manageGuards`. When omitted, it
uses `guards`. Management covers list, file information, upload, delete,
Studio, and MCP tools:

```ts
storage({
  guards: [isAuth()],
  manageGuards: [isAdmin()],
  mcp: false,
});
```

Application upload rules (per-namespace categories, for example) go in a
subclass of `StorageValidator`. `validator` registers it and every service that
injects `StorageValidator` receives it:

```ts
class AppStorageValidator extends StorageValidator { /* override validate* */ }
storage({ guards: [isAuth()], validator: AppStorageValidator });
```

Calling `storage()` again (a second server, a test) replaces the guards the
previous call put on the shared storage controllers instead of adding to them.

`storage_upload_from_path` is absent by default. To enable it, set
`mcpUploadFromPath: { allowedRoots: ['/srv/imports'] }` alongside `mcp: true`.
The source and allowed roots are resolved with `realpath` before reading, so a
link outside an allowed root is refused. Production additionally requires
`allowInProduction: true` in that option.

### Studio Routes

| Route | Method | Query / Body | Description |
|-------|--------|--------------|-------------|
| `/storage-studio/namespaces` | `GET` | — | List all buckets |
| `/storage-studio/:namespace/files` | `GET` | `?prefix=`, `?delimiter=/`, `?limit=`, `?cursor=` | One page of files and folders: `{ files, folders, nextCursor }` |
| `/storage-studio/:namespace/files-by-tag` | `GET` | `?tag=`, and the same | One page of the files of a tag |
| `/storage-studio/:namespace/files/presign` | `POST` | `{ path, method, ttlSeconds }` | A link that expires, or a 409 when the storage cannot make one |
| `/storage-studio/capabilities` | `GET` | — | What this storage can do: `{ tags, presign, trash, buckets }` |
| `/storage-studio/:namespace/files/*` | `DELETE` | `?hard=true` | Move the live file to Trash, or with `hard` delete it for good |
| `/storage-studio/:namespace/files/batch-delete` | `POST` | `{ paths, hard? }` | The same for several files: `{ deleted, failed, errors }` |
| `/storage-studio/:namespace/files/move`, `/copy` | `POST` | `{ from, to, overwrite? }` | Move or copy; a taken `to` is a 409 unless `overwrite` |
| `/storage-studio/trash` | `GET` | — | List soft-deleted files across namespaces |
| `/storage-studio/trash/restore` | `POST` | `{ namespace, path }` | Restore a file from trash; a 409 when a live file took its place |
| `/storage-studio/trash/purge` | `POST` | `{ namespace, path }` | Delete the trashed copy for good, never the live file |
| `/storage-studio/usage` | `GET` | — | Aggregated usage stats |
| `/storage-studio/activity` | `GET` | — | Recent audit log entries |

### Provider Capabilities

Not all providers support every Studio feature:

| Feature | Local | DB |
|---------|-------|-----|
| Upload / download / list | ✓ | ✓ |
| Soft delete / trash | ✓ | Only with a `deletedAt` column in your files table |
| Links that expire | No: own providers with `presign` only | No: own providers with `presign` only |
| Tags | No | ✓ |
| Serve path | ✓ | ✓ |

### Deleting, moving and the Trash

- Deleting a file through `StorageService`, REST or MCP is for good, and only
  ever touches the live file, never a trashed copy of the same name.
- Moving to the Trash never turns into a deletion. The bundled database schemas
  have no `deletedAt` column, so they have no Trash: `softDeleteFile` and
  `batchDelete` without `hard` answer 409, and Studio offers a permanent
  deletion, named as such.
- The Trash holds one file per path. Trashing a second one of the same name, or
  restoring over a live file, answers 409 and keeps both.
- `moveFile` and `copyFile` refuse a taken destination (409) unless
  `{ overwrite: true }`. A missing source is a 404 and leaves the destination.
- A file's tags follow it when it moves, and change all together or not at all.
  `patchFileTags` names the files it could not change in `failed`.
- Buckets cannot be renamed: `updateBucket` with another name answers 409.

A provider of your own receives `{ overwrite }` as the fourth argument of
`move` and `copyFile`, refuses a taken destination itself, and implements
`purge(namespace, path)` when it has a Trash.

### Long listings

`listObjects` and `listFilesByTag` give one page, 1000 files and folders
unless `limit` says otherwise. Give `nextCursor` back with the same prefix and
delimiter until it is `null`:

```ts
let cursor: string | null | undefined;
do {
  const page = await storage.listObjects('photos', { prefix: '2026/', delimiter: '/', cursor: cursor ?? undefined });
  // page.files, page.folders
  cursor = page.nextCursor;
} while (cursor);
```

The order is that of the paths' code points on every storage, and a prefix is
taken letter for letter. A cursor of another listing answers 400. A file added
or removed between two pages neither repeats nor hides the others.

### Links

`getServePath` gives a file's ordinary address: it does not expire, and your
guards stay in front of it. Neither bundled provider can make a link that
expires, so `presign` answers 409 and Studio offers "Get link", the ordinary
one. A provider of your own that implements `presign` gets the method and the
lifetime, and Studio then offers "Share" and keeps a history of those links.

### Fixed buckets

`buckets: ['photos', { name: 'papers', label: 'Papers', protected: true }]`
makes these buckets at the start of the server. One that exists already keeps
its own label and settings, so a later change belongs in `updateBucket` or
Studio. One that cannot be made (a missing table, an unreadable
`.buckets.json`) stops the start.

### Media types

An image is described and served as the format of its first bytes (JPEG, PNG,
GIF, WebP, AVIF, TIFF, BMP), whatever its name says: a JPEG kept as
`avatar.png` is `image/jpeg`, also when an earlier version stored it. Any
other file goes by its extension. For a name without a known one, database
storage uses the type given at the upload, unless a browser could run it (HTML,
XML, SVG, scripts): that is `application/octet-stream`. Uploads are still
checked against the declared type.

### Configuration

```ts
server.use(storage({
  provider: 'local',      // 'local' | 'database'
  guards: [isAuth()],     // required; use [] only for intentional public routes
  basePath: './uploads',  // local storage: the folder for the files
  // dialect: 'pg',       // database storage: 'pg' | 'mysql' | 'sqlite'
  maxFileSize: 10_000_000,
  allowedCategories: [FileCategory.IMAGE, FileCategory.DOCUMENT],
}));
```

`cacheControl` sets the `Cache-Control` of served files and previews. It
defaults to `'private, no-store'`. Opt public assets into caching with a string,
or decide per file:

```ts
storage({
  guards: [],
  cacheControl: ({ namespace }) =>
    namespace === 'logos' ? 'public, max-age=31536000, immutable' : 'private, no-store',
});
```

The deprecated `cacheMaxAge` still sends `public, max-age=<seconds>` when it is
set and `cacheControl` is not.

To use the React UI, import the studio from the parent package:

```bash
bun add najm-storage
```

```ts
import { StorageStudio, StorageStudioProvider } from 'najm-storage/studio';
import 'najm-storage/studio/styles.css';
```

## Example

```ts
import {
  resolveStorageMimeType,
  normalizeStoragePath,
  validateUploadInput,
} from 'najm-storage';

const path = normalizeStoragePath('icons%2Flogo.png');
const mimeType = resolveStorageMimeType(undefined, path);
const result = validateUploadInput({ filePath: path, mimeType, size: 2048 });

if (!result.valid) {
  throw new Error(result.error);
}
```

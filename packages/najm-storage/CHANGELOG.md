# Changelog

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

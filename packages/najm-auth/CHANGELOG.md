# Changelog

## 6.15.0 - 2026-12-13

- `auth({ accountAccess })` takes a subclass of `AccountAccessPolicy` that
  decides whether an active account may hold a session at all: for example,
  an application that closes one role's portal. It is asked when a session is
  established (password and OAuth sign-in), on every refresh and session
  recovery, and on every bearer request, MCP included. A refusal answers 403
  with the code `AUTH_ACCOUNT_ACCESS_REFUSED` and the policy's message key,
  translated in the `auth` namespace. A refused refresh also ends that session
  family. An OAuth sign-in returns to the sign-in page with
  `oauthError=oauth_account_refused`.
- The policy is resolved from the container, so it may inject application
  services. The default allows every active account, so nothing changes
  without the option. The signed session cookie is not re-checked: as with a
  status change, the application ends the sessions a policy change affects
  (`SessionInvalidationService.invalidateUser`).

## 6.14.0 - 2026-11-16

- `auth({ cookies })` configures the `cookies()` plugin auth registers when the
  application has none, like `cache`, `rateLimit` and `email`. Config passed
  here while the application registers its own `cookies()` is ignored with the
  usual startup warning.
- Without it, an explicitly configured plain-HTTP loopback `frontendUrl` or
  `FRONTEND_URL` (`localhost`, `127.0.0.0/8`, `[::1]`) drops `Secure` from auth
  cookies. WebKit stores Secure cookies from such an origin but never sends
  them, so a production build served on `http://localhost` signed WebKit out on
  its next request. The `http://localhost:3000` fallback for an unset frontend
  does not count, and every other frontend keeps najm-cookies' defaults.
- The credential-setup cookie takes `Secure` from the cookie plugin defaults
  instead of reading `NODE_ENV` itself. An application whose `cookies()` config
  differs from `NODE_ENV` now sees that cookie follow it, like the refresh and
  session cookies.

## 6.13.0 - 2026-11-10

- An invited account that has not set its password yet accepts its invitation
  by signing in with Google or GitHub under the invited email: it becomes
  active with a verified email, and the emailed link is used up. Only a live
  invitation counts (not expired, not replaced by a reset or a newer link,
  issued for the current credential), so a self-registered account waiting for
  approval stays pending and is still refused with `oauth_account_inactive`.
- `TokenService.consumeLiveInvitation(userId)` accepts that invitation for a
  sign-in that verified the email another way.

## 6.12.0 - 2026-11-09

- `auth({ passwordSchema })` sets the policy every new password must meet:
  invitation and reset links, change password, registration, admin-created
  accounts and the admin seed. The default, `defaultPasswordSchema` (exported),
  keeps the previous rule: 8 characters, an uppercase letter, a lowercase
  letter and a number. bcrypt's 72-byte limit applies whatever the policy. The
  first-login replacement of a temporary credential keeps its own
  `credentialSetup.password.passwordSchema`.
- Request bodies carrying a new password now check bounds only (not empty, at
  most 72 bytes); the policy is applied by `UserValidator.validatePasswordStrength`,
  so a password the policy refuses answers 400 with the rule's message instead
  of a 422 validation error.

## 6.11.0 - 2026-11-05

- `bootRefreshScript({ url })` (`najm-auth/client`) returns an inline script
  that starts a signed-in page's first `POST {auth}/refresh` while the HTML is
  still being read. The client sent it only after all of its JavaScript had
  loaded and run, and every data request waited behind it: 1.3 to 1.9 seconds
  into a phone's page load. The client's first refresh now takes that answer
  instead of sending its own, so the refresh token still turns once per load.
  A request that got no answer, or a 5xx, falls back to an ordinary refresh; a
  401, 403 or 429 is final as before; an answer for another endpoint or older
  than a minute is dropped. Render the script, with the page's CSP nonce, only
  on pages whose client is hydrated signed in without an access token.
- `FetchClient.read(response)` reads the answer to a request the client did
  not send as it reads its own.

## 6.10.0 - 2026-10-24

- `sessionExpired` now carries a `SessionExpiredEvent` (exported from
  `najm-auth/client`) instead of `null`: `reason` is `'refused'` when the
  server answered the refresh with 401 or 403, `'rate-limited'` for 429 and
  `'unavailable'` when refreshes kept failing without either (network errors,
  5xx), with the last response's `status` when there was one. An app keeping
  data for offline use can revoke that access when the server refuses the
  session, and keep it when the device only lost its connection. Listeners
  that ignore the payload are unaffected.

## 6.9.0 - 2026-10-21

- `auth({ accountInviteTheme })` passes najm-email's `AccountInviteEmailTheme`
  to the account invitation email, next to `accountInviteLogo`: page, header,
  button, panel and note colors, a `logoBackground` plate and a `logoHeight`.
  A dark logo on a transparent background disappeared into the dark green
  header; the plate keeps it readable. Omitted, the invitation is unchanged.
- Requires najm-email 3.3.0.

## 6.8.0 - 2026-10-20

- Cached account access accepts an opt-in `mode: 'automatic-read'` enrollment
  after authenticated sign-in with `read:offline` and each domain `read:*`
  grant. It cannot enroll a write capability or replace an available command
  entitlement. Existing explicit-consent `use:offline` enrollment is unchanged.
  Wildcard role grants follow the client's normal permission matching.

## 6.6.0 - 2026-10-17

- `NajmAuthClient.setRequestHeaders(source)` adds headers to every request
  the client sends, read as each one starts; a request's own headers still
  win, and the call returns the unbind. Auth operations (forgot and reset
  password, register, login) carried no page language, so a reset requested
  from a sign-in page was answered and emailed in the server's default
  language even when 6.5.0's translations existed.

## 6.5.0 - 2026-10-17

- The password reset email (self-service and administrative) and the account
  invitation are written in the request's language. Their words come from
  `emails.passwordReset.*` (`documentTitle`, `heading`, `greeting`, `intro`,
  `button`, `expiry`, `ignore`, `singleUse`, `fallback`) and
  `emails.accountInvite.*` (`documentTitle`, `preheader`, `eyebrow`,
  `heading`, `greeting`, `intro`, `stepsTitle`, `stepsBody`, `button`,
  `expiry`, `expiryNote`, `fallbackPrefix`, `fallbackLink`, `footerIgnore`,
  `footerAutomated`), with `{{name}}`, `{{appName}}` and, for invitations,
  `{{accountLabel}}`. Only the subject was translated before.
- A field the app's catalog lacks keeps najm-email's English default, and the
  email is still sent when the language cannot be resolved.
- Requires najm-email 3.2.0.

## 6.4.1 - 2026-10-15

- User reads (`UserService.getById`, `getAll` and the lookups built on the
  same selection) include `phone` and `phoneVerified`. A phone-only account
  showed no way to reach it in a user list or profile.

## 6.4.0 - 2026-10-14

- An account is reached by its email, its phone, or both, and never by
  neither. `users.email` is nullable, and a `users_email_or_phone` check
  constraint requires one of the two. Email used to be NOT NULL, so every
  account created without one was stored as `""`, and the second such account
  failed the unique index with "User identity already exists".
- `UserService.create` stores a blank email as `null` and treats a blank
  phone as no phone. It refuses an account with neither with a 400 naming
  `users.errors.emailOrPhoneRequired`. `update` clears an email or phone
  sent as blank or `null`, but only while the other one remains.
- Signing in by phone reads the account by its phone
  (`UserService.findCredentialsByPhone`). It used to re-read the account by
  its email, so a phone-only account could not sign in.
- The session cookie accepts a user whose email is `null`. `AuthUser.email`
  is `string | null` on the server and the client, and
  `ProvisionUserInput.email` is optional.
- The admin `/users` route accepts `phone`, with `email` optional.
  Registration, invitation and password reset still take an email.
- Migration: make `users.email` nullable, store `NULL` where it is `""`,
  then add the check. An existing row with neither fails the check; add it
  `NOT VALID` on PostgreSQL to enforce it only for new writes.

## 6.3.1 - 2026-10-14

- `inviteUser` creates an account without an email address without minting an
  invite token or sending a mail, and returns `emailSent: false`. It used to
  send the invitation to `""`, which a console mailer reported as sent.
  Re-sending an invitation already refused such an account.

## 6.3.0 - 2026-10-10

- `OwnershipToken.for(role, ...steps)` accepts `when(...rules)` row conditions,
  each rule a SQL condition or `(userId, role) => SQL`. After a join chain they
  narrow the rows it reaches; on their own they are the whole rule. A chain
  must still end with `where()`.
- `ownedIds(token, role, userId)` returns the subquery of ids a user owns
  through a token, for pg and sqlite tables: every id for an admin role, none
  for a role without a rule.
- `own(table, { name })` sets the token's resource name.

## 6.2.0 - 2026-10-10

- Auth builds its `cache`, `validation`, `rate-limit` and `email` dependencies
  only when the application has not registered a plugin of that name before
  `auth()`. An application that registers `email()` itself no longer needs
  `EMAIL_PROVIDER`, or email config forwarded to `auth()`, for auth to start.
- Config passed to `auth()` for one of those plugins that the application
  also registered is ignored, as before, but the server now warns once at
  startup naming the option. Remove the forwarded config to silence it.
- Requires najm-core 3.1.0 (`lazyPlugin`).

## 6.1.0 - 2026-10-09

- `useRedirectOnSessionExpired(loginRoute = '/login')` sends the user to sign
  in when the session ends while a page is open, with `from` set to the
  current page as the auth middleware does. A server page checks the session
  only when it renders, so without it a revoked or expired session left the
  page up and every list read empty. A normal sign-out does not redirect.

## 6.0.0 - 2026-10-04

- Breaking: adopt najm-rate 3 and najm-email 3; unconfigured rate limits use the socket peer and SMTP requires Nodemailer 10.
- Require Hono ^4.13.12 and patched Next ^15.5.24 || ^16.3.6 for optional Next integrations.
- Keep the existing Auth 5 revocation, recovery, and caller-owned database contracts.

## 4.2.4 - 2026-10-03

- Keep caller-owned databases open after `seedAuthData()` stops its temporary
  server. This preserves seed scripts with najm-database 2.1.0, which closes
  owned connections on shutdown by default. The explicit opt-out remains
  compatible with older database releases.

## 4.2.3 - 2026-09-29

- Serve every refresh that presents the same cookie at once without revoking
  the session. Browser tabs share one refresh cookie and hidden-tab timers
  fire together, so three tabs refreshing at once revoked the family (the
  third token matched neither hash), and a tab that lost the rotation got a
  401 and then called `/auth/logout` with the winner's live cookie.
- A rotated refresh token is now rebuilt from the token it replaced. Inside
  the grace window, presenting the replaced token rotates nothing and returns
  a new access token and that same successor, any number of times, so the
  cookie jar ends up with the current token whichever response lands last. A
  rotation whose response never reached the browser recovers the same way.
  Reuse after the window, or of a token the family never issued, still
  revokes the family.
- `NajmAuthClient` no longer calls `/auth/logout` after a refresh refused
  with 401; the server clears its own cookies for a final 401.
- `AuthService.refreshTokens()` may return no `refreshToken` when a family
  rotated by an earlier release presents its replaced token; its return type
  says so.

## 4.2.2 - 2026-09-29

- Read PostgreSQL `timestamp without time zone` values as UTC. najm-auth
  writes them with `toISOString()`, and `new Date()` read them back as the
  server's local time, so on a server ahead of UTC the refresh grace window
  and login lockouts ended early by the offset. In UTC+1 the grace window had
  closed before it opened: two refreshes with the same token (two tabs
  reloading, a restored browser session) revoked the session family, and a
  lockout never held. SQLite values and `Date` objects are unchanged.

## 4.2.0 - 2026-09-28

- Support `@Owned(Token, ...alternatives)` on an instance property with the
  exported `OwnedWhere` function type, allowing `ownedWhere!: OwnedWhere`
  without repeating a method declaration or introducing a base repository.
- Install property predicates during context injection, including native class
  field output. Resolve ownership per call and retain independent, inherited,
  and symbol-named properties without sharing actors between requests.
- Preserve the existing class decorator and read helpers. Add SQLite execution,
  emitted-field, container, concurrent-request, and compatibility coverage.

## 4.1.0 - 2026-09-26

- Add exported `ownershipCondition(db, tokens, context)` and the equivalent
  `@Owned` repository method for composing row ownership and domain filters in
  a single Drizzle WHERE. App-specific roles stay in consumer configuration.
- Support same-table alternative ownership tokens in `@Owned`, including its
  existing read helpers. Reject mixed-table alternatives; unknown roles deny
  access even when their names match JavaScript object prototype properties.
- Preserve single-token legacy helpers, metadata, and trusted out-of-request
  seed/job behavior. Document explicit migration from unsafe
  `scope(query).where(filter)` chains; upgrading does not repair those call sites
  automatically. Clarify permission versus record-ownership checks.
- Add in-memory SQLite execution, PostgreSQL SQL generation, request-container
  isolation, compatibility, and built public-surface regression coverage.

## 4.0.6 - 2026-09-19

- fix(auth): accept a 7-character Moroccan CIN. `isMoroccanCin` required 8
  characters, but the issued card formats are one or two letters followed by
  five or six digits, so real CINs such as `BB46123` and `A123456` were
  refused. `moroccanCinTemporaryCredential` and the `ma-cin` credential kind
  follow, so a family provisioned with a 7-character guardian CIN can now sign
  in with it. The 20-character ceiling and the `1-3 letters + 5-17 digits`
  shape are unchanged.

This only widens what is accepted, so no stored hash, kind, or session changes
meaning. A consumer that mirrors the floor in its own validation should relax
it to 7 as well.

## 4.0.5 - 2026-09-19

- fix(auth): make role names unique database identities. `roles.name` now carries
  a `roles_name_unique` index in both the PostgreSQL and SQLite schemas, so two
  rows can no longer share a name under concurrent, legacy, manual, or repeated
  seeding.
- fix(auth): seed roles **by name** instead of by the proposed primary key. A
  role that already exists under a legacy or random ID is reused, and downstream
  admin users and role-permission rows reference the live ID rather than an ID
  that was skipped on conflict. Role primary keys are never rewritten, because
  `users.role_id` has no `ON UPDATE CASCADE` contract.
- fix(auth): answer a lost role create/rename race with the existing
  role-exists conflict (409) instead of leaking the raw uniqueness violation as
  a 500. `RoleValidator.checkNameUnique()` remains for the friendly message, but
  the database is now the concurrency-safe authority.
- Accept frozen route policy arrays directly in `defineAuth`, and allow its
  `rememberCookieName` to become the default for all generated route handlers.

**Consumers must clean duplicate role names before adopting this schema.** This
is a persistence invariant change even though it ships as a patch: a migration
that adds the unique index fails while duplicates remain, and consumer
migrations are application-owned.

## 4.0.4 - 2026-09-13

- Support an optional CID-backed inline logo for account invitation emails and
  report the provider's actual send result without changing best-effort
  provisioning semantics.

## 4.0.3 - 2026-09-13

- Return the existing throwing auth error helper explicitly from refresh
  rejection paths so strict Next.js TypeScript builds preserve the declared
  `never` contract without changing runtime behavior.

## 4.0.1 - 2026-09-06

- fix(auth): treat successful one-time account-invite acceptance as proof of
  email ownership and activate a pending invite, while ordinary password resets
  preserve account verification and lifecycle status

## 4.0.0 - 2026-09-05

- security(auth): bind signed session snapshots and bearer tokens to a
  positively live refresh family, reject inactive users on every authorization
  path, and centralize session invalidation for security-relevant user, role,
  permission, password, and deletion changes
- security(auth): consume reset and invite tokens through Najm Cache's atomic
  compare-and-delete primitive so only one concurrent password mutation can
  win; custom cache drivers without the primitive fail closed
- security(rate): key forgot-password and registration throttles only from the
  normalized email their DTOs accept, so ignored request fields cannot select
  a fresh bucket
- fix(oauth): map expected OAuth start failures through the framework error
  boundary, returning 400 for invalid return paths, 404 for disabled providers,
  and 403 for inactive account linking instead of generic 500 responses
- security(auth): persist revoked refresh families as database tombstones and
  require active status for lookup, rotation, grace claims, and conflicting
  issuance, so later Redis loss cannot revive a logged-out session
- feat(client/server): let `auth.proxy(request, { requestHeaders })` merge
  request-scoped headers into every successful Next.js render, including the
  session-recovery path, so consumers can adopt nonce-based CSP without
  depending on private middleware response headers; identity-bearing cookie
  and authorization overrides fail closed
- test(auth): add a loopback-only HTTP, Redis, and Mailpit acceptance runner
  proving ignored reset-request fields and spoofed forwarding headers cannot
  buy more emails, while distinct and unknown recipients preserve their
  intended response and delivery behavior
- feat(auth): add GitHub OAuth App login and account linking with provider-scoped
  state cookies, PKCE, verified-primary-email resolution, and stable GitHub user
  IDs; expose matching client and React helpers

**Breaking:** `SessionCookieClaims.tokenFamily` and
`SessionCookieData.tokenFamily` are required. Cookies written by older releases
recover through a valid refresh session or require sign-in, and access tokens
without a live family no longer authorize. Consumers that construct session
claims or mint standalone access tokens must migrate to the family-aware
contract. Password reset/invite flows using a custom cache driver must provide
atomic `compareAndDelete()` support.

## 3.3.1 - 2026-09-04

- fix(auth): clear terminal refresh and signed-session cookies when a refresh
  session is missing, invalid, revoked, or belongs to an inactive/deleted user,
  preventing stale SSR hydration from looping between protected and login
  routes; keep recognized concurrent refresh losers non-clearing so they cannot
  erase a winning rotation

## 3.3.0 - 2026-09-04

- security(rate): resolve the client address through `najm-rate`'s trusted-hop
  boundary instead of reading `x-forwarded-for` / `x-real-ip` directly, so a
  spoofed left-side forwarding value can no longer rotate a login, registration,
  cookie-fingerprint, or OAuth-callback rate-limit bucket
- feat(auth): add `cache` to `AuthPluginConfig` and forward it to the
  package-owned `cache()` dependency, so the rate-limit store can be a shared
  durable backend without relying on consumer plugin ordering

  The exported `authIdentityRateLimitKey` gains an optional second argument,
  `(ctx, keyContext?)`. `najm-rate` always supplies it; a direct caller that
  omits it still compiles and fails closed into the shared unresolved bucket
  rather than reaching for a spoofable header. Custom `KeyStrategy` callbacks
  are likewise unaffected, so this release is additive for every caller.

## 3.2.1 - 2026-09-03

- security(auth): return the same 401 response and perform a password-hash
  comparison for unknown, newly locked, and already locked identities
- feat(auth): add `publicRegistration: false` to omit the unauthenticated
  `POST /auth/register` controller without disabling internal provisioning

## 3.1.3 - 2026-08-12

- fix(client): keep authenticated transport available during ordinary anonymous
  hydration so credential-setup and other pre-authentication flows can run,
  while preserving the explicit post-logout transport latch

## 3.1.2 - 2026-08-12

- security(tokens): rotate refresh families with a conditional update instead
  of an upsert, so a concurrent logout cannot be undone by recreating its
  deleted token-family row
- fix(client): abort and drain an in-flight refresh before the final logout
  request, ignore refresh results from an older auth generation, and block
  late 401 interceptors from starting a new refresh until authentication is
  explicitly established again; abort authenticated requests that were still
  in flight when logout began and suspend new authenticated transport until a
  later login or authoritative authenticated hydration

## 3.1.1 - 2026-08-09

- docs: explain the App Router auth boundary in prose — why `auth.ts` and
  `session.ts` cannot be merged, why a protected layout needs
  `export const dynamic = 'force-dynamic'`, and why a strict guard must not
  be silenced with `.catch(() => null)`
- docs: add a per-app checklist rooted at the real Next.js production
  boundary rather than mocks
- chore(najm-cli): `najm init next` now offers to scaffold `src/lib/auth.ts`,
  `src/lib/session.ts`, and `src/proxy.ts` (with `najm-auth` and
  `server-only` as dependencies) and prints the protected-layout snippet

## 3.1.0 - 2026-08-09

- feat(client/server): add the `najm-auth/client/server/react` subpath exporting
  `createReactServerAuth(auth)`, which wraps session resolution in React's
  `cache()` so a root layout, nested layouts, and a page share one lookup and
  one recovery round trip per request instead of one each
- feat(client/server): resolve a session into a single classified outcome
  (`authenticated`, `unauthenticated`, `failed`) that both the optional
  `getSession()` view and the strict guards interpret, so the two can no longer
  duplicate work or diverge on what counts as unauthenticated
- feat(exports): the new subpath is opt-in and is not re-exported from the root,
  `client`, `client/react`, `client/edge`, or `client/server` entries; the Edge
  and proxy bundles stay free of React, and the `browser` export condition
  resolves to a module that throws so a Client Component or Edge import fails at
  build time
- docs: document the canonical `auth.ts` / `session.ts` / `proxy.ts` App Router
  structure, and that the adapter is for React Server Components only

## 3.0.0 - 2026-08-08

- feat(identity): normalize login identifiers through a configurable country
  preset, defaulting to Morocco, and use the same resolved identity for lookup,
  lockout accounting, and rate-limit bucketing
- fix(identity): scope the resolved identity policy to each Najm server and its
  request context, so multiple auth configurations in one process cannot
  replace each other's country preset
- feat(credential-setup): add durable `credential_setup_requirements` storage
  keyed on `(user_id, purpose)` for PostgreSQL and SQLite
- feat(credential-setup): mount a built-in `password` setup flow with
  `GET/POST /auth/credential-setup/{setup,change,cancel}` — always registered,
  inert until a user owes the purpose, and configurable only for policy
- feat(auth): accept `temporaryCredential` plus `requireCredentialSetup` on
  `provisionUser()`, marking the requirement in the same transaction and
  rejecting a permanent password in the same call
- feat(auth): accept an optional normalized `phone` on `provisionUser()`
- fix(auth): reject email-shaped phone values, preserve phone on invite-based
  provisioning, validate typed temporary credentials, and enforce bcrypt's
  72-byte boundary even when strength checks are intentionally skipped
- feat(auth): return a discriminated `LoginResult` — `authenticated`, or
  `credential_setup` with no usable tokens
- fix(auth): validate the login credential with login-only bounds instead of
  creation-time strength rules, which rejected valid stored passwords at the
  edge before authentication ran
- security(auth): refuse a normal session for a required user on every path —
  `establish()`, Google OAuth, refresh, and signed-session recovery — and revoke
  existing sessions when a requirement is marked
- security(auth): fail closed on an unknown stored temporary-credential kind
  rather than falling back to a different normalizer
- feat(client): `login()` and `useLogin()` accept `identifier`/`rememberMe`,
  return `LoginResult`, and apply tokens only for `authenticated`
- fix(client): recognize credential-setup responses in both top-level and
  standard `{ data }` response shapes
- feat(client/server): `withAuthCookiePersistence` recognizes Najm's own setup
  response without configuration and clears the remembered preference once
  setup completes
- feat(exports): add the `najm-auth/identity/ma` subpath with
  `moroccanCinTemporaryCredential` and `moroccoIdentityPreset`

**Breaking:** `NajmAuthClient.login()` and `useLogin().login()` now resolve to
`LoginResult` instead of `AuthUser`; branch on `nextStep`. A custom `AuthSchema`
must supply `credentialSetupSessions` and `credentialSetupRequirements`.

## 2.0.7

- fix(client): support an explicit loopback-only recovery endpoint for
  self-hosted Next.js deployments that cannot hairpin through their public
  reverse-proxy origin
- feat(client): expose a secret-free recovery diagnostic hook with distinct
  fetch, HTTP, Set-Cookie, parsing, HMAC, and payload failure categories
- test(client): build and run a real Next.js 16 production proxy under Bun,
  then verify login and protected navigation with `verifyAlways: true`

## 2.0.6

- security(client): restrict server-side signed-session recovery to relative or
  exact same-origin endpoints before forwarding the configured refresh cookie
- security(client): reject recovery URL credentials, scheme/host/port changes,
  hostname and username lookalikes, and invalid cookie header input before
  `fetch()`
- test(client): cover same-origin recovery, pre-fetch rejection, isolated
  refresh-cookie forwarding, and secret-free logs
- chore(security): update vulnerable runtime and test dependency paths; the
  release gate now passes `bun audit` without exclusions

## 2.0.5

- fix(client): recover missing, expired, or tampered signed sessions through a
  non-rotating `POST /auth/session/recover` validation path
- fix(client): forward recovered signed sessions into the current Next.js RSC
  request and browser response while preserving the five-minute staleness bound
- fix(auth): reject recovery and refresh for inactive/deleted users without
  weakening refresh-family reuse detection
- fix(client): give `verifyAlways` authoritative, tested behavior instead of
  silently ignoring it
- test(auth): cover exact expiry boundaries, malformed claims, recovery,
  concurrency, prefetch, role checks, and Edge-only Web Crypto

## 2.0.4

- fix(client): verify the HMAC-signed `najm.session` cookie locally in Next.js
  middleware instead of forwarding cookie-only requests to bearer-only
  `/auth/me`
- fix(client): reject missing, malformed, expired, or tampered sessions; use
  verified role claims for route authorization; clear auth cookies on invalid
  protected navigation
- fix(client): share Edge-safe Web Crypto verification and claim/expiration
  validation with server `getSession()` and backend cookie reads
- test(client): cover Kafil login/refresh cookie preservation and protected
  dashboard/operator navigation

## 2.1.0

- feat(oauth): add Google OpenID Connect authorization-code flow with state,
  nonce, PKCE, JWKS ID-token verification, hosted-domain policy, and safe
  frontend redirects
- feat(auth): add provider-account schemas for PostgreSQL and SQLite plus
  explicit/default-safe account linking
- feat(client): expose Google login/link/completion methods, React hooks,
  `GoogleLoginButton`, and `OAuthCallback`
- refactor(auth): share Najm session issuance between password and Google login

## 1.1.32

- fix(resolver): make cookie-based auth read-only in middleware (no token rotation). Rotation is now reserved for `/auth/refresh`. Prevents a race between concurrent requests where middleware rotation could invalidate the refresh token mid-flight, triggering 401 on `/auth/refresh` and causing "redirect to login after a few reloads".

## 1.1.31

- fix(resolver): fall back to refresh cookie when bearer token fails (fixes logout with expired access token + valid cookies)
- feat(react): AuthProvider now auto-refreshes access token on hydrate without gating render
- feat(react): add AuthBoundary for opt-in loading fallbacks

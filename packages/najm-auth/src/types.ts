// ============================================================================
// types.ts - Auth Plugin Type Definitions
// ============================================================================

import type { ZodType } from 'zod';
import type { ValidationPluginConfig } from 'najm-validation';
import type { RateLimitPluginConfig } from 'najm-rate';
import type { CachePluginConfig } from 'najm-cache';
import type { CookiePluginConfig } from 'najm-cookies';
import type { AccountInviteEmailTheme, EmailPluginConfig } from 'najm-email';
import type { IdentityConfig, ResolvedIdentityConfig } from './identity/types';
import type {
  CredentialSetupConfig,
  ResolvedCredentialSetupConfig,
} from './credentialSetup/types';
import type { AccountAccessPolicyClass } from './tokens/AccountAccessPolicy';

/**
 * JWT configuration for token generation and verification
 */
export interface JwtConfig {
  /** Secret key for access token signing */
  accessSecret: string;
  /** Access token expiration time (e.g., '15m', '1h') */
  accessExpiresIn: string;
  /** Secret key for refresh token signing */
  refreshSecret: string;
  /** Refresh token expiration time (e.g., '7d', '30d') */
  refreshExpiresIn: string;
}

export interface LockoutConfig {
  /** Failed attempts before the account is temporarily locked */
  maxAttempts: number;
  /** Lockout duration (e.g. '15m') */
  duration: string;
}

/**
 * Session cookie cache configuration.
 * A short-lived, HMAC-signed cookie that caches user/roles/permissions for
 * instant SSR reads (skips the /auth/me round-trip).
 */
export interface SessionCookieConfig {
  /** Cookie name (default: 'najm.session') */
  name: string;
  /** Max age in seconds (default: 300 = 5 min) */
  maxAge: number;
  /** HMAC secret. Falls back to NAJM_SESSION_SECRET, then jwt.accessSecret. */
  secret?: string;
}

export type OAuthProvider = 'google' | 'github';

export interface GoogleOAuthConfig {
  /** Google OAuth web client ID. Falls back to GOOGLE_CLIENT_ID. */
  clientId?: string;
  /** Google OAuth web client secret. Falls back to GOOGLE_CLIENT_SECRET. */
  clientSecret?: string;
  /**
   * Absolute backend callback URL registered in Google Cloud. Falls back to
   * GOOGLE_CALLBACK_URL, then `${frontendUrl}/api/auth/oauth/google/callback`.
   */
  callbackUrl?: string;
  /** Frontend route that completes the Najm client session. */
  frontendCallbackPath?: string;
  /** Frontend route that receives stable OAuth errors. */
  errorRedirectPath?: string;
  /** Create a Najm user for a new Google identity (default: true). */
  allowSignup?: boolean;
  /** Link an existing user by verified email (default: false). */
  autoLinkVerifiedEmail?: boolean;
  /** Optional Google Workspace hosted-domain allowlist. */
  allowedHostedDomains?: string[];
}

export interface GitHubOAuthConfig {
  /** GitHub OAuth App client ID. Falls back to GITHUB_CLIENT_ID. */
  clientId?: string;
  /** GitHub OAuth App client secret. Falls back to GITHUB_CLIENT_SECRET. */
  clientSecret?: string;
  /**
   * Absolute backend callback URL registered in GitHub. Falls back to
   * GITHUB_CALLBACK_URL, then `${frontendUrl}/api/auth/oauth/github/callback`.
   */
  callbackUrl?: string;
  /** Frontend route that completes the Najm client session. */
  frontendCallbackPath?: string;
  /** Frontend route that receives stable OAuth errors. */
  errorRedirectPath?: string;
  /** Create a Najm user for a new GitHub identity (default: true). */
  allowSignup?: boolean;
  /** Link an existing user by verified email (default: false). */
  autoLinkVerifiedEmail?: boolean;
}

export interface OAuthConfig {
  /**
   * Enable Google with environment defaults (`google: true`), or override
   * individual settings for split-origin deployments and policy changes.
   */
  google?: true | GoogleOAuthConfig;
  /** Enable GitHub with environment defaults, or override provider settings. */
  github?: true | GitHubOAuthConfig;
}

export interface ResolvedGoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  frontendCallbackPath: string;
  errorRedirectPath: string;
  allowSignup: boolean;
  autoLinkVerifiedEmail: boolean;
  allowedHostedDomains: string[];
}

export interface ResolvedGitHubOAuthConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  frontendCallbackPath: string;
  errorRedirectPath: string;
  allowSignup: boolean;
  autoLinkVerifiedEmail: boolean;
}

export interface ResolvedOAuthConfig {
  google?: ResolvedGoogleOAuthConfig;
  github?: ResolvedGitHubOAuthConfig;
}

/**
 * Complete auth plugin configuration (internal)
 */
export interface AuthConfig {
  /** JWT configuration */
  jwt: JwtConfig;
  /** Refresh token cookie name (default: 'refreshToken') */
  refreshCookieName: string;
  /** Database name to use (default: 'default') */
  database: string;
  /** Cache key prefix for blacklist (default: 'auth:blacklist:') */
  blacklistPrefix: string;
  /** Default role name for new user registration (default: null - no role assigned) */
  defaultRole: string | null;
  /** Frontend URL for password reset links (default: 'http://localhost:3000') */
  frontendUrl: string;
  /** Product name used in security email subjects and templates. */
  appName: string;
  /** Optional inline logo embedded in account invitation emails. */
  accountInviteLogo?: {
    alt?: string;
    contentBase64: string;
    contentType: string;
    filename: string;
  };
  /** Optional colors and logo treatment of account invitation emails. */
  accountInviteTheme?: Partial<AccountInviteEmailTheme>;
  /** Registration mode: 'active' auto-activates, 'pending' requires admin approval (default: 'active') */
  registrationMode: 'active' | 'pending';
  /** Whether the unauthenticated POST /auth/register route is mounted. */
  publicRegistration: boolean;
  /** When true, users with emailVerified=false are blocked from logging in (default: false) */
  requireVerifiedEmail: boolean;
  /** Cookie path for the refresh token. Scope to the refresh endpoint to limit exposure (default: '/') */
  refreshCookiePath: string;
  /** Per-account lockout settings */
  lockout: LockoutConfig;
  /** Bcrypt work factor (default: 10) */
  bcryptRounds: number;
  /** Server-scoped login and phone identity policy. */
  identity: ResolvedIdentityConfig;
  /** Session cookie cache settings */
  session: SessionCookieConfig;
  /** Policy every new password must meet (invitation, reset, change, admin-created). */
  passwordSchema: ZodType<string>;
  /** Resolved credential-setup policy for the built-in `password` flow. */
  credentialSetup: ResolvedCredentialSetupConfig;
  /** Resolved external identity-provider configuration. */
  oauth?: ResolvedOAuthConfig;
}

/**
 * Auth plugin configuration options
 * Cache is provided by najm-cache plugin (auto-dependency)
 */
/**
 * Auth schema shape (dialect-agnostic)
 * Import from 'najm-auth/pg' or 'najm-auth/sqlite'.
 */
export interface AuthSchema {
  users: any;
  tokens: any;
  /** Durable one-time browser sessions used by CredentialSetupService. */
  credentialSetupSessions?: any;
  /** Durable "this user still owes a setup purpose" rows. */
  credentialSetupRequirements?: any;
  roles: any;
  permissions: any;
  rolePermissions: any;
  /** Required when an OAuth provider is enabled. */
  oauthAccounts?: any;
}

export type AuthPluginConfig = {
  /**
   * Database dialect (default: 'pg'). Auto-selects the correct schema.
   * Only RETURNING-capable engines are supported — the auth data layer
   * relies on `.returning()` for every write. MySQL is not supported.
   */
  dialect?: 'pg' | 'sqlite';
  /**
   * Database schema tables (optional, overrides dialect). Use authSchema
   * from 'najm-auth/pg' or 'najm-auth/sqlite'. A custom schema must still be
   * backed by a RETURNING-capable engine (Postgres or SQLite).
   */
  schema?: AuthSchema;
  /** JWT configuration (secrets can be set via env vars) */
  jwt?: Partial<JwtConfig>;
  /** Refresh token cookie name (default: 'refreshToken') */
  refreshCookieName?: string;
  /** Database name to use (default: 'default') */
  database?: string;
  /** Cache key prefix for blacklist (default: 'auth:blacklist:') */
  blacklistPrefix?: string;
  /** Default role name for new user registration (default: null - no role assigned). Set to 'user' for auto-assignment. */
  defaultRole?: string | null;
  /** Frontend URL for password reset links. Falls back to FRONTEND_URL env var, then 'http://localhost:3000' */
  frontendUrl?: string;
  /** Product name used in account invitation emails (default: 'Your app'). */
  appName?: string;
  /** Optional inline logo embedded in account invitation emails. */
  accountInviteLogo?: {
    alt?: string;
    contentBase64: string;
    contentType: string;
    filename: string;
  };
  /**
   * Colors and logo treatment of account invitation emails; a field left out
   * keeps najm-email's default. Set `logoBackground` when the logo is drawn
   * for a light background and the header is dark.
   */
  accountInviteTheme?: Partial<AccountInviteEmailTheme>;
  /** Registration mode: 'active' auto-activates new users, 'pending' requires admin approval (default: 'active') */
  registrationMode?: 'active' | 'pending';
  /**
   * Mount the unauthenticated POST /auth/register route (default: true for
   * backwards compatibility). Set false when onboarding belongs to an
   * application-owned approval flow. Internal AuthService provisioning stays
   * available.
   */
  publicRegistration?: boolean;
  /** Block login for users whose email is not verified (default: false) */
  requireVerifiedEmail?: boolean;
  /** Cookie path for the refresh token (default: '/'). Set e.g. '/auth' to keep it off unrelated routes. */
  refreshCookiePath?: string;
  /** Per-account lockout settings */
  lockout?: Partial<LockoutConfig>;
  /** Bcrypt work factor (default: 10, valid range: 4-31) */
  bcryptRounds?: number;
  /** Session cookie cache settings (optional — sensible defaults applied) */
  session?: Partial<SessionCookieConfig>;
  /**
   * Login identifier normalization. Defaults to the Moroccan preset; pass
   * another preset to replace it, or `extend` for project-specific
   * identifiers.
   */
  identity?: IdentityConfig;
  /**
   * Policy for every new password: invitation and reset links, change
   * password, registration and admin-created accounts. Defaults to
   * `defaultPasswordSchema` (8 characters, an uppercase letter, a lowercase
   * letter and a number). bcrypt's 72-byte limit applies whatever the policy.
   * The first-login replacement of a temporary credential keeps its own
   * `credentialSetup.password.passwordSchema`.
   */
  passwordSchema?: ZodType<string>;
  /**
   * Policy overrides for the built-in credential-setup flow. The flow itself
   * is always mounted — there is no activation switch — and does nothing until
   * a user has a durable setup requirement.
   */
  credentialSetup?: CredentialSetupConfig;
  /**
   * Who may hold a session beyond account status: a subclass of
   * `AccountAccessPolicy`, asked at sign-in, at every refresh and on every
   * bearer request. It is resolved from the container, so it may inject
   * application services. The default allows every active account.
   */
  accountAccess?: AccountAccessPolicyClass;
  /*
   * Auth depends on the cache, cookies, validation, rate-limit and email
   * plugins. The first plugin of a name to register wins, and auth builds its
   * own only when the application has not registered one before `auth()`. The
   * five options below configure that auth-built plugin. An application that
   * registers the plugin itself configures it there instead: config passed
   * here as well is ignored, and the server warns once at startup naming it.
   */

  /**
   * Config for the cookies() plugin auth registers when the application has
   * none; it sets the defaults of every auth cookie. When omitted, cookies
   * keep najm-cookies' defaults (Secure when NODE_ENV is production), except
   * that a plain-HTTP loopback `frontendUrl` (localhost, 127.0.0.0/8, [::1])
   * drops Secure, because WebKit never sends Secure cookies to such an origin.
   */
  cookies?: CookiePluginConfig;

  /** Config for the validation() plugin auth registers when the application has none. */
  validation?: ValidationPluginConfig;
  /** Config for the rateLimit() plugin auth registers when the application has none. */
  rateLimit?: RateLimitPluginConfig;

  /**
   * Config for the cache() plugin auth registers when the application has
   * none. Select a shared, durable backend — here or on the application's own
   * `cache()` — in production wherever the cache backs rate limiting, since a
   * per-process memory bucket resets on every restart.
   */
  cache?: CachePluginConfig;
  /**
   * Email transport for password reset and verification flows, used when the
   * application registers no email() plugin. Auth builds its email plugin only
   * in that case, so an application with its own needs no `EMAIL_PROVIDER`
   * for auth to start.
   */
  email?: EmailPluginConfig;
  /** AES-256-GCM key for reversible encryption (e.g. API keys). Falls back to NAJM_ENCRYPTION_KEY env var. */
  encryptionKey?: string;
  /** External identity providers. */
  oauth?: OAuthConfig;
};

/**
 * JWT payload structure
 */
export interface JwtPayload {
  userId: string;
  /** Unique token ID for blacklist-based revocation */
  jti: string;
  /**
   * Refresh-token session/family identifier. Present on both refresh tokens
   * (required) and access tokens (so a single family's revocation can reject
   * every access token minted for that session, not just the presented one).
   */
  tokenFamily?: string;
  /** Per-user access token generation version for mass invalidation */
  sessionVersion?: number;
  /** User roles (included for client-side RBAC) */
  roles?: string[];
  /** User permissions (included for client-side PBAC) */
  permissions?: string[];
  exp?: number;
  iat?: number;
}

/**
 * Token pair returned after authentication
 */
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt?: number;
  refreshTokenExpiresAt?: number;
}

/**
 * User data structure for authentication.
 *
 * This is the minimal contract the `USER` ALS token is guaranteed to satisfy
 * on every resolution path (Bearer token, refresh cookie, and the signed
 * session-cookie hot path). Guards and handlers must not rely on fields
 * outside this contract — the DB-backed paths include more, the session
 * cookie does not.
 */
export interface AuthUser {
  id: string;
  /** Null for an account reached by phone only. */
  email: string | null;
  name?: string | null;
  role?: string;
  status?: string;
  permissions?: string[];
}

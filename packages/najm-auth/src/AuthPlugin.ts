// ============================================================================
// AuthPlugin.ts - Auth Plugin Factory (Fluent API)
// ============================================================================

import { Err, lazyPlugin, plugin, type NajmPlugin } from 'najm-core';
import { cache } from 'najm-cache';
import { AUTH_CONFIG, AUTH_ENCRYPTION_KEY, AUTH_SCHEMA } from './auth.tokens';
import type { AuthPluginConfig, AuthConfig, AuthSchema } from './types';
import { authSchema as pgSchema } from './schema/pg';
import { authSchema as sqliteSchema } from './schema/sqlite';

import * as AuthModule from './auth';
import * as UserModule from './users';
import * as RoleModule from './roles';
import * as PermissionModule from './permissions';
import * as TokenModule from './tokens';
import { AccountAccessPolicy } from './tokens/AccountAccessPolicy';
import { ScopeContext } from './ownership';
import { cookies, type CookiePluginConfig } from 'najm-cookies';
import { i18n, I18N_CONTRIBUTIONS } from 'najm-i18n';
import { guards } from 'najm-guard';
import { validation } from 'najm-validation';
import { rateLimit } from 'najm-rate';
import { email } from 'najm-email';
import { AUTH_LOCALES } from './locales';
import { OAUTH_MODULE } from './oauth';
import { CREDENTIAL_SETUP_MODULE } from './credentialSetup';
import {
  DEFAULT_CREDENTIAL_SETUP_COOKIE_NAME,
  DEFAULT_CREDENTIAL_SETUP_TTL_MS,
} from './credentialSetup/CredentialSetupService';
import { defaultCredentialSetupPasswordSchema } from './credentialSetup/CredentialSetupDto';
import { defaultPasswordSchema } from './users/UserDto';
import type { ResolvedCredentialSetupConfig } from './credentialSetup/types';
import { createIdentityResolver } from './identity/resolver';

const DEFAULT_JWT = {
  accessSecret: process.env.JWT_ACCESS_SECRET || '',
  accessExpiresIn: process.env.ACCESS_EXPIRES_IN || '1h',
  refreshSecret: process.env.JWT_REFRESH_SECRET || '',
  refreshExpiresIn: process.env.REFRESH_EXPIRES_IN || '7d',
};

const validateFrontendPath = (value: string, name: string): string => {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    throw new Error(`${name} must be a same-origin path starting with a single '/'`);
  }
  return value;
};

const validateCallbackUrl = (value: string, name: string): string => {
  let callback: URL;
  try {
    callback = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL`);
  }
  const local = callback.hostname === 'localhost'
    || callback.hostname === '127.0.0.1'
    || callback.hostname === '[::1]'
    || callback.hostname === '::1';
  if (callback.protocol !== 'https:' && !(local && callback.protocol === 'http:')) {
    throw new Error(`${name} must use HTTPS (HTTP is allowed only for localhost)`);
  }
  return callback.toString();
};

const resolveAppName = (value?: string): string => {
  const appName = value?.trim() || 'Your app';
  if (appName.length > 80 || /[\u0000-\u001f\u007f]/.test(appName)) {
    throw new Error('auth.appName must be at most 80 characters without control characters');
  }
  return appName;
};

const resolveGoogleConfig = (config?: AuthPluginConfig) => {
  const configuredGoogle = config?.oauth?.google;
  if (!configuredGoogle) return undefined;
  const google = configuredGoogle === true ? {} : configuredGoogle;

  const clientId = google.clientId ?? process.env.GOOGLE_CLIENT_ID ?? '';
  const clientSecret = google.clientSecret ?? process.env.GOOGLE_CLIENT_SECRET ?? '';
  if (!clientId) throw Err.configRequired('auth.oauth.google', 'GOOGLE_CLIENT_ID');
  if (!clientSecret) throw Err.configRequired('auth.oauth.google', 'GOOGLE_CLIENT_SECRET');

  const frontendUrl = config?.frontendUrl ?? process.env.FRONTEND_URL ?? 'http://localhost:3000';
  const callbackUrl = google.callbackUrl
    ?? process.env.GOOGLE_CALLBACK_URL
    ?? `${frontendUrl.replace(/\/$/, '')}/api/auth/oauth/google/callback`;

  return {
    clientId,
    clientSecret,
    callbackUrl: validateCallbackUrl(callbackUrl, 'auth.oauth.google.callbackUrl'),
    frontendCallbackPath: validateFrontendPath(
      google.frontendCallbackPath ?? '/auth/oauth/callback',
      'auth.oauth.google.frontendCallbackPath',
    ),
    errorRedirectPath: validateFrontendPath(
      google.errorRedirectPath ?? '/login',
      'auth.oauth.google.errorRedirectPath',
    ),
    allowSignup: google.allowSignup ?? true,
    autoLinkVerifiedEmail: google.autoLinkVerifiedEmail ?? false,
    allowedHostedDomains: [...new Set((google.allowedHostedDomains ?? [])
      .map((domain) => domain.trim().toLowerCase())
      .filter(Boolean))],
  };
};

const resolveGitHubConfig = (config?: AuthPluginConfig) => {
  const configuredGitHub = config?.oauth?.github;
  if (!configuredGitHub) return undefined;
  const github = configuredGitHub === true ? {} : configuredGitHub;

  const clientId = github.clientId ?? process.env.GITHUB_CLIENT_ID ?? '';
  const clientSecret = github.clientSecret ?? process.env.GITHUB_CLIENT_SECRET ?? '';
  if (!clientId) throw Err.configRequired('auth.oauth.github', 'GITHUB_CLIENT_ID');
  if (!clientSecret) throw Err.configRequired('auth.oauth.github', 'GITHUB_CLIENT_SECRET');

  const frontendUrl = config?.frontendUrl ?? process.env.FRONTEND_URL ?? 'http://localhost:3000';
  const callbackUrl = github.callbackUrl
    ?? process.env.GITHUB_CALLBACK_URL
    ?? `${frontendUrl.replace(/\/$/, '')}/api/auth/oauth/github/callback`;

  return {
    clientId,
    clientSecret,
    callbackUrl: validateCallbackUrl(callbackUrl, 'auth.oauth.github.callbackUrl'),
    frontendCallbackPath: validateFrontendPath(
      github.frontendCallbackPath ?? '/auth/oauth/callback',
      'auth.oauth.github.frontendCallbackPath',
    ),
    errorRedirectPath: validateFrontendPath(
      github.errorRedirectPath ?? '/login',
      'auth.oauth.github.errorRedirectPath',
    ),
    allowSignup: github.allowSignup ?? true,
    autoLinkVerifiedEmail: github.autoLinkVerifiedEmail ?? false,
  };
};

const resolveCredentialSetupConfig = (
  config?: AuthPluginConfig,
): ResolvedCredentialSetupConfig => {
  const password = config?.credentialSetup?.password ?? {};
  const ttlMs = password.ttlMs ?? DEFAULT_CREDENTIAL_SETUP_TTL_MS;
  if (!Number.isInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 24 * 60 * 60 * 1_000) {
    throw new Error('auth.credentialSetup.password.ttlMs must be an integer between 1000 and 86400000');
  }

  return {
    password: {
      ttlMs,
      cookieName: password.cookieName?.trim() || DEFAULT_CREDENTIAL_SETUP_COOKIE_NAME,
      passwordSchema: password.passwordSchema ?? defaultCredentialSetupPasswordSchema,
    },
  };
};

export const resolveAuthConfig = (config?: AuthPluginConfig): AuthConfig => {
  const bcryptRounds = config?.bcryptRounds ?? 10;
  if (!Number.isInteger(bcryptRounds) || bcryptRounds < 4 || bcryptRounds > 31) {
    throw new Error('auth.bcryptRounds must be an integer between 4 and 31');
  }

  const finalConfig: AuthConfig = {
    jwt: {
      ...DEFAULT_JWT,
      ...config?.jwt,
    },
    refreshCookieName: config?.refreshCookieName ?? 'refreshToken',
    database: config?.database ?? 'default',
    blacklistPrefix: config?.blacklistPrefix ?? 'auth:blacklist:',
    defaultRole: config?.defaultRole ?? null,
    frontendUrl: config?.frontendUrl ?? process.env.FRONTEND_URL ?? 'http://localhost:3000',
    appName: resolveAppName(config?.appName),
    accountInviteLogo: config?.accountInviteLogo,
    accountInviteTheme: config?.accountInviteTheme,
    registrationMode: config?.registrationMode ?? 'active',
    publicRegistration: config?.publicRegistration ?? true,
    requireVerifiedEmail: config?.requireVerifiedEmail ?? false,
    refreshCookiePath: config?.refreshCookiePath ?? '/',
    lockout: {
      maxAttempts: config?.lockout?.maxAttempts ?? 5,
      duration: config?.lockout?.duration ?? '15m',
    },
    bcryptRounds,
    identity: {
      resolve: createIdentityResolver(config?.identity),
    },
    session: {
      name: config?.session?.name ?? 'najm.session',
      maxAge: config?.session?.maxAge ?? 300,
      // Keep Edge/server readers aligned with the documented secret order.
      // CookieManager falls back to jwt.accessSecret when this is undefined.
      secret: config?.session?.secret ?? process.env.NAJM_SESSION_SECRET,
    },
    passwordSchema: config?.passwordSchema ?? defaultPasswordSchema,
    credentialSetup: resolveCredentialSetupConfig(config),
    oauth: {
      google: resolveGoogleConfig(config),
      github: resolveGitHubConfig(config),
    },
  };

  if (!finalConfig.jwt.accessSecret) {
    throw Err.configRequired('auth', 'JWT_ACCESS_SECRET');
  }
  if (!finalConfig.jwt.refreshSecret) {
    throw Err.configRequired('auth', 'JWT_REFRESH_SECRET');
  }

  return finalConfig;
};

/**
 * Select auth schema based on dialect
 */
export const selectAuthSchema = (config?: AuthPluginConfig): AuthSchema => {
  // Explicit schema takes precedence
  if (config?.schema) {
    if ((config.oauth?.google || config.oauth?.github) && !config.schema.oauthAccounts) {
      throw new Error('auth.schema.oauthAccounts is required when OAuth is enabled');
    }
    // The credential-setup flow is always mounted, so its two tables are part
    // of the contract rather than an opt-in. Failing at startup beats failing
    // at the first provisioned user's login.
    if (!config.schema.credentialSetupSessions) {
      throw new Error('auth.schema.credentialSetupSessions is required — re-export it from najm-auth/pg or najm-auth/sqlite');
    }
    if (!config.schema.credentialSetupRequirements) {
      throw new Error('auth.schema.credentialSetupRequirements is required — re-export it from najm-auth/pg or najm-auth/sqlite');
    }
    return config.schema;
  }

  // Auto-select based on dialect
  const dialect = config?.dialect ?? 'pg';
  switch (dialect) {
    case 'sqlite':
      return sqliteSchema;
    case 'pg':
    default:
      return pgSchema;
  }
};

/**
 * A dependency auth registers only when the application has not registered a
 * plugin of that name itself. Building it is deferred so its config is never
 * validated when the application's own plugin is used — `email()` throws
 * without a provider. Config forwarded through auth() for a plugin the
 * application registered is ignored, and the server warns about it.
 */
const configurableDependency = <K extends 'cache' | 'cookies' | 'validation' | 'rateLimit' | 'email'>(
  config: AuthPluginConfig | undefined,
  option: K,
  name: string,
  create: (options: AuthPluginConfig[K]) => NajmPlugin,
) => lazyPlugin(name, () => create(config?.[option]), {
  forwardedConfig: config?.[option] === undefined ? undefined : `auth({ ${option} })`,
});

const isLoopbackHost = (hostname: string) =>
  hostname === 'localhost' || hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(hostname);

/**
 * Cookie config for the cookies() plugin auth builds when `auth({ cookies })`
 * is not given. najm-cookies makes cookies Secure whenever NODE_ENV is
 * production. Browsers disagree about Secure cookies on plain-HTTP loopback:
 * Chromium and Firefox send them, WebKit stores them but never sends them, so
 * a production build served on http://localhost signs WebKit out on its next
 * request. Only an explicitly configured plain-HTTP loopback `frontendUrl`
 * (or FRONTEND_URL) drops the attribute. The `http://localhost:3000` fallback
 * for an unset frontend does not, so an unconfigured deployment keeps the
 * production default.
 */
export const defaultAuthCookieConfig = (config?: AuthPluginConfig): CookiePluginConfig => {
  const frontendUrl = config?.frontendUrl ?? process.env.FRONTEND_URL;
  if (!frontendUrl || !URL.canParse(frontendUrl)) return undefined;
  const { protocol, hostname } = new URL(frontendUrl);
  return protocol === 'http:' && isLoopbackHost(hostname) ? { secure: false } : undefined;
};

export const auth = (config?: AuthPluginConfig) => {
  const accountAccess = config?.accountAccess ?? AccountAccessPolicy;
  const builder = plugin('auth')
    .version('1.0.0')
    .depends(
      configurableDependency(config, 'cache', 'cache', cache),
      configurableDependency(config, 'cookies', 'cookies', (options) =>
        cookies(options ?? defaultAuthCookieConfig(config)),
      ),
      i18n(),
      guards(),
      configurableDependency(config, 'validation', 'validation', validation),
      configurableDependency(config, 'rateLimit', 'rate-limit', rateLimit),
      configurableDependency(config, 'email', 'email', email),
    )
    .requires('database')
    .contributes(I18N_CONTRIBUTIONS, AUTH_LOCALES)
    .services(
      AuthModule.AUTH_CORE_MODULE,
      config?.publicRegistration === false ? [] : AuthModule.PUBLIC_REGISTRATION_MODULE,
      OAUTH_MODULE,
      UserModule,
      RoleModule,
      PermissionModule,
      TokenModule,
      CREDENTIAL_SETUP_MODULE,
      ScopeContext,
      accountAccess,
    )
    .config(AUTH_CONFIG, resolveAuthConfig(config))
    .set(AUTH_SCHEMA, selectAuthSchema(config))
    .set(AUTH_ENCRYPTION_KEY, config?.encryptionKey ?? null);

  // TokenService injects AccountAccessPolicy by class; the alias hands it the replacement.
  if (accountAccess !== AccountAccessPolicy) builder.alias(AccountAccessPolicy, accountAccess);
  return builder.build();
};

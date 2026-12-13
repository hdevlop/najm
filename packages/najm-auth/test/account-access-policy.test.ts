import 'reflect-metadata';
import { beforeEach, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { CacheService } from 'najm-cache';
import { authSchema } from '../src/schema/sqlite';
import { TokenRepository } from '../src/tokens/TokenRepository';
import { TokenService } from '../src/tokens/TokenService';
import { SessionInvalidationService } from '../src/tokens/SessionInvalidationService';
import { AuthSessionService } from '../src/auth/AuthSessionService';
import {
  ACCOUNT_ACCESS_REFUSED,
  AccountAccessPolicy,
  type AccountAccessSubject,
} from '../src/tokens/AccountAccessPolicy';
import { auth } from '../src/AuthPlugin';

/**
 * An application's account-access policy refuses an otherwise active account
 * at every point a session is made or used: establishment, refresh and each
 * bearer request. Every case goes through the real TokenService.
 */

const authConfig = {
  jwt: {
    accessSecret: 'access-secret-access-secret-access-secret',
    accessExpiresIn: '1h',
    refreshSecret: 'refresh-secret-refresh-secret-refresh-secret',
    refreshExpiresIn: '7d',
  },
  refreshCookieName: 'refreshToken',
  database: 'default',
  blacklistPrefix: 'auth:blacklist:',
  defaultRole: null,
  frontendUrl: 'http://localhost:3000',
  registrationMode: 'active' as const,
  lockout: { maxAttempts: 5, duration: '15m' },
  bcryptRounds: 10,
  session: { name: 'najm.session', maxAge: 300 },
};

const TOKENS_DDL = `
  CREATE TABLE tokens (
    id text PRIMARY KEY,
    created_at text,
    updated_at text,
    user_id text NOT NULL,
    token text NOT NULL,
    token_family text NOT NULL UNIQUE,
    previous_hash text,
    previous_valid_until text,
    previous_used_at text,
    type text DEFAULT 'refresh',
    status text DEFAULT 'active',
    expires_at text NOT NULL
  );
`;

/** Refuses every account whose role is in `closed`, which a test changes at will. */
class ClosedRoles extends AccountAccessPolicy {
  closed = new Set<string>();
  asked: AccountAccessSubject[] = [];
  async refusal(account: AccountAccessSubject) {
    this.asked.push(account);
    return account.role && this.closed.has(account.role) ? 'errors.roleClosed' : null;
  }
}

function harness() {
  const sqlite = new Database(':memory:');
  sqlite.exec(TOKENS_DDL);
  const db = drizzle(sqlite, { schema: authSchema });

  const users = new Map<string, Record<string, unknown>>([
    ['parent-1', { id: 'parent-1', email: 'parent@example.test', status: 'active', role: 'parent', permissions: [] }],
    ['admin-1', { id: 'admin-1', email: 'admin@example.test', status: 'active', role: 'admin', permissions: [] }],
  ]);

  const repo = new TokenRepository();
  (repo as any).db = db;
  (repo as any).schema = authSchema;
  (repo as any).getRoleAndPermissions = async (id: string) => ({
    roleName: users.get(id)?.role ?? null,
    permissions: [],
  });
  (repo as any).getUser = async (id: string) => users.get(id) ?? null;

  const cookie = {
    value: undefined as string | undefined,
    cleared: 0,
    getRefreshToken() { return this.value; },
    clearRefreshToken() { this.value = undefined; this.cleared++; },
    clearSessionCookie() { /* unused here */ },
  };

  const cache = new CacheService({ driver: 'memory', required: false, memory: {} } as any);
  const invalidation = new SessionInvalidationService(cache, repo);
  (invalidation as any).config = authConfig;

  const policy = new ClosedRoles();
  const tokens = new TokenService(repo as any, cookie as any, cache as any, undefined, invalidation, policy);
  (tokens as any).config = authConfig;
  (tokens as any).t = (key: string) => `t:${key}`;

  return { repo, tokens, users, cookie, policy };
}

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error as { code?: string; status?: number; message?: string };
  }
}

describe('an account-access policy refuses sessions', () => {
  let h: ReturnType<typeof harness>;
  beforeEach(() => { h = harness(); });

  test('a bearer request is refused with the policy\'s localized message and code', async () => {
    const session = await h.tokens.generateTokens('parent-1');
    expect(await h.tokens.getUser(`Bearer ${session.accessToken}`)).toMatchObject({ id: 'parent-1' });

    h.policy.closed.add('parent');

    expect(await refusal(h.tokens.getUser(`Bearer ${session.accessToken}`))).toMatchObject({
      code: ACCOUNT_ACCESS_REFUSED, status: 403, message: 't:errors.roleClosed',
    });
    expect(h.policy.asked.at(-1)).toEqual({ id: 'parent-1', role: 'parent' });
  });

  test('an account the policy allows keeps its access', async () => {
    h.policy.closed.add('parent');
    const session = await h.tokens.generateTokens('admin-1');
    expect(await h.tokens.getUser(`Bearer ${session.accessToken}`)).toMatchObject({ id: 'admin-1' });
  });

  test('a refused refresh ends the session family and clears its cookies', async () => {
    const session = await h.tokens.generateTokens('parent-1');
    h.cookie.value = session.refreshToken;
    h.policy.closed.add('parent');

    expect(await refusal(h.tokens.refreshTokens())).toMatchObject({ code: ACCOUNT_ACCESS_REFUSED, status: 403 });
    expect(await h.repo.getByFamily(session.tokenFamily)).toBeNull();
    expect(h.cookie.cleared).toBeGreaterThan(0);
  });

  test('reopening lets the account sign in again, but not resume the ended session', async () => {
    const session = await h.tokens.generateTokens('parent-1');
    h.cookie.value = session.refreshToken;
    h.policy.closed.add('parent');
    await refusal(h.tokens.refreshTokens());

    h.policy.closed.delete('parent');
    h.cookie.value = session.refreshToken;
    expect(await refusal(h.tokens.refreshTokens())).not.toBeNull();
    await expect(h.tokens.assertAccountAccess('parent-1')).resolves.toBeUndefined();
  });

  test('assertAccountAccess refuses before any session exists', async () => {
    h.policy.closed.add('parent');
    expect(await refusal(h.tokens.assertAccountAccess('parent-1'))).toMatchObject({ code: ACCOUNT_ACCESS_REFUSED, status: 403 });
    await expect(h.tokens.assertAccountAccess('admin-1')).resolves.toBeUndefined();
  });

  test('establishment mints no tokens and sets no cookie for a refused account', async () => {
    h.policy.closed.add('parent');
    const calls: string[] = [];
    const sessions = new AuthSessionService(
      h.tokens,
      {
        getAuthRecordById: async (id: string) => h.users.get(id),
        updateLastLogin: async () => { calls.push('last-login'); },
      } as any,
      {
        setRefreshToken: () => { calls.push('refresh-cookie'); },
        setSessionCookie: () => { calls.push('session-cookie'); },
      } as any,
    );

    const error = await refusal(sessions.establish(h.users.get('parent-1') as any));
    expect(error).toMatchObject({ code: ACCOUNT_ACCESS_REFUSED, status: 403 });
    expect(calls).toEqual([]);

    const allowed = await sessions.establish(h.users.get('admin-1') as any);
    expect(allowed).toMatchObject({ user: { id: 'admin-1' } });
  });

  test('without a policy every active account may hold a session', async () => {
    const plain = new TokenService(h.repo as any, h.cookie as any, new CacheService({ driver: 'memory', required: false, memory: {} } as any) as any);
    (plain as any).config = authConfig;
    (plain as any).t = (key: string) => key;
    await expect(plain.assertAccountAccess('parent-1')).resolves.toBeUndefined();
  });
});

describe('the accountAccess option', () => {
  const jwt = { accessSecret: 'a'.repeat(40), refreshSecret: 'r'.repeat(40) };

  test('registers the default policy when none is given', () => {
    const plugin = auth({ jwt });
    expect((plugin.services ?? []).flat()).toContain(AccountAccessPolicy);
    expect(plugin.aliases ?? []).toEqual([]);
  });

  test('a replacement stands in wherever AccountAccessPolicy is injected', () => {
    const plugin = auth({ jwt, accountAccess: ClosedRoles });
    const services = (plugin.services ?? []).flat();
    expect(services).toContain(ClosedRoles);
    expect(services).not.toContain(AccountAccessPolicy);
    expect(plugin.aliases).toEqual([[AccountAccessPolicy, ClosedRoles]]);
  });
});

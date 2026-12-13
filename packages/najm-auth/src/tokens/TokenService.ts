// TokenService.ts
import { Injectable, Inject } from 'najm-core';
import { I18n, type TFn } from 'najm-i18n';
import { CacheService } from 'najm-cache';
import { createHash, createHmac } from 'crypto';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { TokenRepository } from './TokenRepository';
import { SessionInvalidationService } from './SessionInvalidationService';
import timestring from 'timestring';
import { AUTH_CONFIG } from '../auth.tokens';
import type { AuthConfig, JwtPayload } from '../types';
import { CookieManager } from '../auth/CookieManager';
import { CredentialSetupRequirementRepository } from '../credentialSetup/CredentialSetupRequirementRepository';
import { PASSWORD_SETUP_PURPOSE } from '../credentialSetup/types';
import { storedTimeMs } from '../shared/storedTime';
import { Err } from 'najm-core';
import { credentialFingerprint } from '../auth/credentialState';
import { AccountAccessPolicy, accountAccessRefused } from './AccountAccessPolicy';

export type SetPasswordTokenType = 'reset' | 'invite';

export interface ConsumedSetPasswordToken {
  userId: string;
  type: SetPasswordTokenType;
  credentialState: string;
}

/**
 * A freshly minted one-time set-password token. `jti` identifies this exact
 * token so a caller that fails to deliver it can discard it again without
 * touching a newer one.
 */
export interface SetPasswordToken {
  token: string;
  userId: string;
  jti: string;
}

/**
 * The outcome of a refresh. `refreshToken` is absent only when the request
 * presented a token that a release before 4.2.3 had just replaced: that
 * rotation's token cannot be rebuilt, and its own response set the cookie.
 */
export interface RefreshedSession {
  userId: string;
  tokenFamily: string;
  roles: string[];
  permissions: string[];
  sessionVersion: number;
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshToken?: string;
  refreshTokenExpiresAt?: number;
}

@Injectable()
export class TokenService {
  @Inject(AUTH_CONFIG) private config!: AuthConfig;
  @I18n("auth") private t!: TFn;

  constructor(
    private tokenRepository: TokenRepository,
    private cookieManager: CookieManager,
    private cache: CacheService,
    // The repository, not the service: CredentialSetupRequirementService
    // depends on TokenService, and this side of the pair only needs a read.
    private credentialSetupRequirements?: CredentialSetupRequirementRepository,
    // Optional so existing direct constructions keep compiling; the fallback
    // below builds the same service over the same cache and repository, so
    // there is exactly one implementation of invalidation either way.
    private sessions?: SessionInvalidationService,
    // Optional for the same reason; without one, every active account may
    // hold a session.
    private accountAccess?: AccountAccessPolicy,
  ) { }

  /**
   * The application's account-access policy on a loaded account record:
   * null to allow, or the localized refusal. Asked at session establishment,
   * refresh, recovery and every bearer request; see AccountAccessPolicy.
   */
  private async accountRefusal(user: { id: string; role?: unknown }): Promise<string | null> {
    if (!this.accountAccess) return null;
    const role = typeof user.role === 'string' ? user.role : null;
    const key = await this.accountAccess.refusal({ id: user.id, role });
    return key ? this.t(key) : null;
  }

  /**
   * Refuses, with 403 and ACCOUNT_ACCESS_REFUSED, an account the policy does
   * not let hold a session. Called before a session is established.
   */
  async assertAccountAccess(userId: string): Promise<void> {
    const user = await this.tokenRepository.getUser(userId);
    if (!user) return Err(this.t('errors.tokenVerificationFailed'), 401);
    const refusal = await this.accountRefusal(user);
    if (refusal) accountAccessRefused(refusal);
  }

  /** The shared invalidation contract — see SessionInvalidationService. */
  private get invalidation(): SessionInvalidationService {
    if (!this.sessions) {
      this.sessions = new SessionInvalidationService(this.cache, this.tokenRepository);
      (this.sessions as unknown as { config: AuthConfig }).config = this.config;
    }
    return this.sessions;
  }

  /**
   * Get blacklist key prefix
   */
  private get blacklistPrefix(): string {
    return this.config.blacklistPrefix ?? 'auth:blacklist:';
  }

  private get resetTokenPrefix(): string {
    return 'auth:reset:';
  }

  /**
   * Which set-password link was an invitation. A reset and an invitation share
   * one live slot per user, and the slot holds only the link's `jti`.
   */
  private get invitationPrefix(): string {
    return 'auth:invite:';
  }

  private sessionVersionKey(userId: string): string {
    return this.invalidation.sessionVersionKey(userId);
  }

  private expiresAt(expiresIn: string): number {
    return Math.floor((Date.now() + timestring(expiresIn, 'ms')) / 1000);
  }

  private async getCacheValues(keys: string[]): Promise<Array<string | null>> {
    const cache = this.cache as CacheService & { getMany?: (keys: string[]) => Promise<Array<string | null>> };
    if (cache.getMany) return cache.getMany(keys);
    return Promise.all(keys.map((key) => cache.get(key)));
  }

  private parseSessionVersion(raw: string | null): number {
    return this.invalidation.parseSessionVersion(raw);
  }

  // ============ TOKEN VALIDATION ============

  extractAccessToken(authorization: string): string {
    if (authorization?.startsWith('Bearer ')) {
      return authorization.split(' ')[1];
    }
    Err(this.t('errors.tokenMissing'), 401);
  }

  /**
   * Verify access token and check blacklist
   * Throws error if token is invalid, expired, or blacklisted
   */
  async verifyAccessToken(token: string): Promise<JwtPayload> {
    let payload: JwtPayload;

    try {
      payload = jwt.verify(token, this.config.jwt.accessSecret, { algorithms: ['HS256'] }) as JwtPayload;
    } catch {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }

    // A refresh/reset JWT can share the signing key with access JWTs. Its
    // valid signature must never grant the access-token purpose. Access JWTs
    // issued by earlier releases have no type claim, so keep that shape.
    if (!payload || typeof payload !== 'object'
      || ('type' in payload && payload.type !== 'access')
      || typeof payload.userId !== 'string' || !payload.userId
      || typeof payload.tokenFamily !== 'string' || !payload.tokenFamily
      || !Number.isFinite(payload.exp)
      || (payload.sessionVersion !== undefined
        && (!Number.isSafeInteger(payload.sessionVersion) || payload.sessionVersion < 0))) {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }

    // A bearer token has to be *positively* vouched for, not merely
    // unaccused. Every other signal here is an absence — no blacklist entry,
    // no revocation marker, and a session version that defaults to zero — so
    // an empty cache made a revoked token verify again. The family's liveness
    // marker is the one signal whose absence is itself a refusal, which is
    // what makes losing the cache fail closed: the token is denied and the
    // client re-establishes through the database-backed refresh session.
    const sessionKey = this.sessionVersionKey(payload.userId);
    const blacklistKey = payload.jti ? `${this.blacklistPrefix}${payload.jti}` : null;
    const revokedKey = payload.tokenFamily ? this.revokedFamilyKey(payload.tokenFamily) : null;
    const liveKey = payload.tokenFamily ? this.invalidation.familyKey(payload.tokenFamily) : null;

    // Single batched cache read: blacklist (if jti), session version, and the
    // family's revocation and liveness markers (if the token carries a family).
    const keys = [
      ...(blacklistKey ? [blacklistKey] : []),
      sessionKey,
      ...(revokedKey ? [revokedKey] : []),
      ...(liveKey ? [liveKey] : []),
    ];
    const values = await this.getCacheValues(keys);
    const valueByKey = new Map(keys.map((key, i) => [key, values[i]]));

    if (blacklistKey && valueByKey.get(blacklistKey) != null) {
      Err(this.t('errors.tokenRevoked'), 401);
    }
    if (revokedKey && valueByKey.get(revokedKey) != null) {
      Err(this.t('errors.tokenRevoked'), 401);
    }

    // No family, or a family the cache cannot vouch for, or one belonging to
    // somebody else: all refused. A token minted without a family can never
    // satisfy this — see generateAccessToken.
    if (!liveKey || valueByKey.get(liveKey) !== payload.userId) {
      Err(this.t('errors.tokenRevoked'), 401);
    }

    const activeSessionVersion = this.parseSessionVersion(valueByKey.get(sessionKey) ?? null);
    const tokenSessionVersion = payload.sessionVersion ?? 0;
    if (tokenSessionVersion !== activeSessionVersion) {
      Err(this.t('errors.tokenRevoked'), 401);
    }

    return payload;
  }

  verifyRefreshToken(token: string): { userId: string; tokenFamily: string } {
    let decoded: JwtPayload & { type?: string };
    try {
      decoded = jwt.verify(token, this.config.jwt.refreshSecret, { algorithms: ['HS256'] }) as JwtPayload & { type?: string };
    } catch {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }
    if (!decoded || typeof decoded !== 'object' || decoded.type !== 'refresh'
      || typeof decoded.userId !== 'string' || !decoded.userId
      || !Number.isFinite(decoded.exp)) {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }
    // Pre-multi-session refresh tokens carry no family — reject so the user
    // re-authenticates into the family-aware model (see MULTI_SESSION_PLAN.md
    // migration notes).
    if (typeof decoded.tokenFamily !== 'string' || !decoded.tokenFamily) {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }
    return { userId: decoded.userId, tokenFamily: decoded.tokenFamily };
  }

  private static readonly PREVIOUS_GRACE_SECONDS = 120;

  private clearRefreshSessionCookies(): void {
    this.cookieManager.clearRefreshToken();
    this.cookieManager.clearSessionCookie();
  }

  private rejectRefreshSession(messageKey = 'errors.refreshTokenInvalid'): never {
    this.clearRefreshSessionCookies();
    return Err(this.t(messageKey), 401);
  }

  private async assertRefreshFamilyAllowed(tokenFamily: string, userId: string): Promise<void> {
    // Cache loss may recover through a valid database row. A known revocation
    // must never do so: logout can record it before its database delete fails.
    if (await this.invalidation.familyStatus(tokenFamily, userId) === 'revoked') {
      this.rejectRefreshSession();
    }
  }

  private readRefreshSessionCookie(): {
    refreshToken: string;
    userId: string;
    tokenFamily: string;
  } {
    const refreshToken = this.cookieManager.getRefreshToken();
    if (!refreshToken) {
      this.rejectRefreshSession('errors.refreshTokenMissing');
    }

    try {
      return { refreshToken, ...this.verifyRefreshToken(refreshToken) };
    } catch (error) {
      // A malformed, expired, or legacy refresh cookie cannot become valid on
      // retry. Remove the signed snapshot with it so SSR hydration cannot keep
      // sending the browser back into refresh.
      this.clearRefreshSessionCookies();
      throw error;
    }
  }

  /**
   * Read the refresh cookie and return the userId it belongs to.
   * Validates against current/previous token state with bounded recovery.
   * Throws if the cookie is missing, invalid, or outside the grace window.
   *
   * Intentionally does not revoke on a mismatch: unlike refreshTokens(), this
   * is a read path (e.g. GET /auth/me), so a stray stale cookie must not be
   * able to destroy server-side session state. Definitively invalid browser
   * cookies are still cleared so a signed snapshot cannot cause a redirect
   * loop.
   */
  private async resolveRefreshSessionFromCookie(): Promise<{
    userId: string;
    tokenFamily: string;
  }> {
    const { refreshToken, userId, tokenFamily } = this.readRefreshSessionCookie();

    const stored = await this.tokenRepository.getByFamily(tokenFamily);
    await this.assertRefreshFamilyAllowed(tokenFamily, userId);
    if (!stored || stored.userId !== userId) {
      this.rejectRefreshSession();
    }

    const presentedHash = this.hashToken(refreshToken);

    if (presentedHash === stored.token || this.withinGraceWindow(stored, presentedHash)) {
      return { userId, tokenFamily };
    }

    this.rejectRefreshSession();
  }

  async resolveUserFromCookie(): Promise<string> {
    return (await this.resolveRefreshSessionFromCookie()).userId;
  }

  /**
   * Resolve authoritative claims for signed-session recovery.
   *
   * This deliberately bypasses the 30-second user cache so status, role, and
   * permission changes are reflected when the short session snapshot expires.
   * It validates but never rotates or consumes the refresh token.
   */
  async recoverSessionFromCookie() {
    const { userId, tokenFamily } = await this.resolveRefreshSessionFromCookie();
    const sessionVersion = await this.getUserSessionVersion(userId);
    const user = await this.requireActiveRefreshUser(userId, tokenFamily);
    await this.assertSessionVersion(userId, sessionVersion);

    return {
      user,
      roles: user.role ? [user.role] : [],
      permissions: Array.isArray(user.permissions) ? user.permissions : [],
      sessionVersion,
      tokenFamily,
    };
  }

  // ============ USER RETRIEVAL (MAIN METHOD) ============

  async getUser(auth: string) {
    if (!auth) return null;

    const token = this.extractAccessToken(auth);
    const { userId } = await this.verifyAccessToken(token);

    const user = this.requireActiveUser(await this.getUserById(userId));
    const refusal = await this.accountRefusal(user);
    if (refusal) accountAccessRefused(refusal);
    return user;
  }

  /**
   * A user record is only an authorization if the account is still usable.
   *
   * A valid signature and an unrevoked version say the *token* is intact; they
   * say nothing about whether the account behind it was since deactivated or
   * deleted. Session invalidation is what normally ends such a token, but this
   * check is what makes a truthy cached record insufficient on its own — so a
   * missed invalidation, or a record filled into cache moments before the
   * change, still cannot authorize a request.
   */
  private requireActiveUser<T extends { status?: unknown } | null | undefined>(user: T): T {
    if (!user) {
      Err(this.t('errors.tokenVerificationFailed'), 401);
    }
    // `undefined` means the projection does not carry status; only an
    // explicitly non-active status is a rejection.
    if (user.status !== undefined && user.status !== 'active') {
      Err(this.t('errors.accountInactive'), 403);
    }
    return user;
  }

  async getUserById(userId: string) {
    const version = await this.getUserSessionVersion(userId);
    // An in-flight cache fill can finish after invalidation deletes the old
    // key. Version the key so it cannot overwrite the current principal.
    const cacheKey = `auth:user:${userId}:${version}`;
    if (typeof (this.cache as any).getOrSet === 'function') {
      const user = await this.cache.getOrSet(cacheKey, () => this.tokenRepository.getUser(userId), 30_000);
      await this.assertSessionVersion(userId, version);
      return user;
    }

    const cached = await this.cache.get(cacheKey);
    const user = cached ? JSON.parse(cached) : await this.tokenRepository.getUser(userId);
    if (!cached && user) await this.cache.set(cacheKey, JSON.stringify(user), 30_000);
    await this.assertSessionVersion(userId, version);
    return user;
  }

  // ============ TOKEN GENERATION ============

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  getTokenExpire(token: string): number | undefined {
    return (jwt.decode(token) as JwtPayload | null)?.exp;
  }

  decodeAccessToken(token: string): JwtPayload | null {
    return jwt.decode(token) as JwtPayload | null;
  }

  private async signAccessToken(data: {
    userId: string;
    roles?: string[];
    permissions?: string[];
    tokenFamily?: string;
  }, capturedVersion?: number): Promise<{ token: string; expiresAt: number; sessionVersion: number }> {
    const jti = nanoid(16);
    const sessionVersion = capturedVersion ?? await this.getUserSessionVersion(data.userId);
    const expiresAt = this.expiresAt(this.config.jwt.accessExpiresIn);
    if (sessionVersion > 0) {
      // Extend the marker's life, never rewrite its value: an invalidation
      // landing between the read above and this line must not be undone by it.
      await this.invalidation.touchSessionVersion(data.userId);
    }
    const token = jwt.sign(
      { ...data, jti, sessionVersion, exp: expiresAt },
      this.config.jwt.accessSecret,
    );
    return { token, expiresAt, sessionVersion };
  }

  /**
   * Current per-user session version (0 when never invalidated). The signed
   * session cookie stamps this so a fast-path reader can reject a cookie whose
   * session was invalidated after it was written.
   */
  async getSessionVersion(userId: string): Promise<number> {
    return this.getUserSessionVersion(userId);
  }

  /**
   * Whether one session family is positively known to be live.
   *
   * `false` means "not proven live" — logged out, or simply not in cache — and
   * is a reason to fall back to an authoritative check, never on its own a
   * reason to treat a session as valid.
   */
  async isSessionFamilyLive(tokenFamily: string | undefined, userId?: string): Promise<boolean> {
    return (await this.invalidation.familyStatus(tokenFamily, userId)) === 'live';
  }

  /**
   * Generate access token with unique jti for blacklist support.
   * Includes roles/permissions for client-side RBAC/PBAC.
   *
   * The token only verifies while its `tokenFamily` is a live session — see
   * verifyAccessToken. A token minted without one, or for a family that has
   * been revoked, is refused by design rather than trusted on its signature.
   * Use generateTokens() to establish a family.
   */
  async generateAccessToken(data: { userId: string; roles?: string[]; permissions?: string[]; tokenFamily?: string }): Promise<string> {
    return (await this.signAccessToken(data)).token;
  }

  /**
   * Generate refresh token with unique jti. The token carries its session's
   * family so rotation/revocation can target a single session.
   */
  private signRefreshToken(data: { userId: string; tokenFamily: string }): { token: string; expiresAt: number } {
    const jti = nanoid(16);
    const expiresAt = this.expiresAt(this.config.jwt.refreshExpiresIn);
    const token = jwt.sign(
      { ...data, jti, type: 'refresh', exp: expiresAt },
      this.config.jwt.refreshSecret,
    );
    return { token, expiresAt };
  }

  /**
   * The refresh token that replaces `replaced`. Its jti is derived from the
   * replaced token and its lifetime is the one the family row records, so a
   * request that presents the replaced token inside the grace window can
   * rebuild the token its rotation issued and hand the browser that one.
   */
  private successorRefreshToken(
    replaced: string,
    data: { userId: string; tokenFamily: string },
    expiresAt: number,
  ): { token: string; expiresAt: number } {
    const jti = createHmac('sha256', this.config.jwt.refreshSecret)
      .update(`successor:${replaced}`)
      .digest('base64url')
      .slice(0, 16);
    const iat = expiresAt - Math.floor(timestring(this.config.jwt.refreshExpiresIn, 's'));
    const token = jwt.sign(
      { ...data, jti, type: 'refresh', iat, exp: expiresAt },
      this.config.jwt.refreshSecret,
    );
    return { token, expiresAt };
  }

  generateRefreshToken(data: { userId: string; tokenFamily?: string }): string {
    return this.signRefreshToken({ userId: data.userId, tokenFamily: data.tokenFamily ?? nanoid(16) }).token;
  }

  private async createTokenPair(userId: string, family: string, replaced?: string, capturedVersion?: number) {
    const sessionVersion = capturedVersion ?? await this.getUserSessionVersion(userId);
    const { roleName, permissions } = await this.tokenRepository.getRoleAndPermissions(userId);

    const accessTokenData = {
      userId,
      roles: roleName ? [roleName] : [],
      permissions: permissions ?? [],
      tokenFamily: family,
    };
    await this.assertSessionVersion(userId, sessionVersion);
    const access = await this.signAccessToken(accessTokenData, sessionVersion);
    const refresh = replaced
      ? this.successorRefreshToken(
        replaced,
        { userId, tokenFamily: family },
        this.expiresAt(this.config.jwt.refreshExpiresIn),
      )
      : this.signRefreshToken({ userId, tokenFamily: family });

    return {
      userId,
      tokenFamily: family,
      roles: accessTokenData.roles,
      permissions: accessTokenData.permissions,
      sessionVersion: access.sessionVersion,
      accessToken: access.token,
      refreshToken: refresh.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshTokenExpiresAt: refresh.expiresAt,
    };
  }

  async generateTokens(userId: string, tokenFamily?: string, capturedVersion?: number) {
    const family = tokenFamily ?? nanoid(16);
    const generated = await this.createTokenPair(userId, family, undefined, capturedVersion);
    await this.storeRefreshToken(userId, generated.refreshToken, family);
    await this.assertSessionVersion(userId, generated.sessionVersion, family);
    return generated;
  }

  private async assertSessionVersion(userId: string, expected: number, issuedFamily?: string): Promise<void> {
    if (await this.getUserSessionVersion(userId) !== expected) {
      // A fresh family may have been inserted after revokeAllForUser finished.
      // Withdraw it too; retaining only an invalid bearer would leave refresh
      // recovery able to mint a new credential for the failed login.
      if (issuedFamily) await this.revokeFamily(issuedFamily);
      Err(this.t('errors.tokenRevoked'), 401);
    }
  }

  // ============ TOKEN BLACKLIST (Cache) ============

  /**
   * Blacklist an access token by its jti
   * Token will be rejected until it naturally expires
   */
  async blacklistToken(jti: string, expiresInSeconds: number): Promise<void> {
    const key = `${this.blacklistPrefix}${jti}`;
    await this.cache.set(key, '1', expiresInSeconds * 1000); // Convert to ms
  }

  /**
   * Check if a token is blacklisted
   */
  async isTokenBlacklisted(jti: string): Promise<boolean> {
    const key = `${this.blacklistPrefix}${jti}`;
    return this.cache.exists(key);
  }

  /**
   * Blacklist the current access token (for logout)
   * Extracts jti and remaining TTL from the token
   */
  async blacklistCurrentToken(token: string): Promise<void> {
    try {
      // Decode without verification to get jti and exp
      const decoded = jwt.decode(token) as JwtPayload | null;

      if (!decoded?.jti) {
        // Token doesn't have jti (old token format), skip blacklisting
        return;
      }

      // Calculate remaining TTL
      const now = Math.floor(Date.now() / 1000);
      const exp = decoded.exp ?? (now + 60);
      const ttl = Math.max(60, exp - now);

      await this.blacklistToken(decoded.jti, ttl);
    } catch {
      // If we can't decode the token, just skip blacklisting
      // The token is likely already invalid
    }
  }

  // ============ REFRESH TOKEN ============

  /**
   * Store hashed refresh token in database for security
   * This prevents token theft in case of database breach
   */
  async storeRefreshToken(userId: string, refreshToken: string, tokenFamily: string): Promise<void> {
    await this.assertRefreshFamilyAllowed(tokenFamily, userId);
    const expireInSecond = timestring(this.config.jwt.refreshExpiresIn, 's');
    const hashedToken = this.hashToken(refreshToken);

    // Carry over the *current* hash of THIS family as the grace-window
    // previous. Reading by family (not userId) keeps a fresh login on device B
    // from inheriting device A's previous hash / grace window.
    const existing = await this.tokenRepository.getByFamily(tokenFamily);
    const previousHash = existing?.token ?? null;
    const previousValidUntil = previousHash
      ? new Date(Date.now() + TokenService.PREVIOUS_GRACE_SECONDS * 1000).toISOString()
      : null;

    const stored = await this.tokenRepository.storeRefreshToken({
      userId,
      token: hashedToken,
      tokenFamily,
      expiresAt: new Date(Date.now() + expireInSecond * 1000).toISOString(),
      previousHash,
      previousValidUntil,
      previousUsedAt: null,
    });

    // A conflict with a durable revoked-family tombstone returns no row. Do
    // not mark that family live or hand its already-created tokens to the
    // caller, even if Redis lost the revocation marker.
    if (!stored?.length) {
      this.rejectRefreshSession();
    }

    if (!await this.invalidation.markFamilyIssued(tokenFamily, userId)) {
      this.rejectRefreshSession();
    }
  }

  /**
   * Rotate only the family row observed by refreshTokens(). This conditional
   * update returns null if logout deleted the family or another refresh won.
   * The row records the new token's own expiry, which serveReplacedToken
   * reads back to rebuild it.
   */
  private async rotateTokens(
    userId: string,
    tokenFamily: string,
    replaced: string,
    expectedCurrentHash: string,
  ): Promise<RefreshedSession | null> {
    const generated = await this.createTokenPair(userId, tokenFamily, replaced);
    const rotated = await this.tokenRepository.rotateRefreshToken({
      userId,
      token: this.hashToken(generated.refreshToken),
      tokenFamily,
      expiresAt: new Date(generated.refreshTokenExpiresAt * 1000).toISOString(),
      previousHash: expectedCurrentHash,
      previousValidUntil: new Date(
        Date.now() + TokenService.PREVIOUS_GRACE_SECONDS * 1000,
      ).toISOString(),
      previousUsedAt: null,
    }, expectedCurrentHash);

    if (!rotated?.length) return null;

    if (!await this.invalidation.markFamilyIssued(tokenFamily, userId)) {
      this.rejectRefreshSession();
    }
    await this.assertSessionVersion(userId, generated.sessionVersion);
    return generated;
  }

  /**
   * Rotate the refresh token the cookie presents.
   *
   * Browser tabs share one cookie jar, so several requests can present the
   * same token at once: tabs whose access tokens were issued together, or a
   * tab and a server render. The first rotates it and sets the new cookie.
   * The others present the token it replaced within the grace window and get
   * that same new token back without a second rotation, so however many there
   * are, and in whatever order their responses land, the browser ends up with
   * the one current token and none is mistaken for a stolen one. The same path
   * recovers a rotation whose response never reached the browser. Reuse after
   * the window, or of a token the family never issued, revokes the family.
   */
  async refreshTokens(): Promise<RefreshedSession> {
    const { refreshToken, userId, tokenFamily } = this.readRefreshSessionCookie();
    let stored = await this.tokenRepository.getByFamily(tokenFamily);
    await this.assertRefreshFamilyAllowed(tokenFamily, userId);

    if (!stored || stored.userId !== userId) {
      this.rejectRefreshSession();
    }

    const presentedHash = this.hashToken(refreshToken);
    await this.requireActiveRefreshUser(userId, tokenFamily);

    if (presentedHash === stored.token) {
      const rotated = await this.rotateTokens(userId, tokenFamily, refreshToken, stored.token);
      if (rotated) return rotated;
      // Another request rotated this token between the read and the write. It
      // was current a moment ago, so it is served, never treated as stolen.
      stored = await this.tokenRepository.getByFamily(tokenFamily);
      if (stored?.userId === userId && this.withinGraceWindow(stored, presentedHash)) {
        return this.serveReplacedToken(userId, tokenFamily, refreshToken, stored);
      }
      return Err(this.t('errors.refreshTokenInvalid'), 401);
    }

    if (this.withinGraceWindow(stored, presentedHash)) {
      return this.serveReplacedToken(userId, tokenFamily, refreshToken, stored);
    }

    // Reuse outside the grace window: revoke only this suspect family.
    await this.revokeSuspectRefreshFamily(userId, tokenFamily);
    this.rejectRefreshSession();
  }

  /** Whether `presentedHash` is the token this family replaced less than the grace window ago. */
  private withinGraceWindow(
    stored: { previousHash?: string | null; previousValidUntil?: string | null },
    presentedHash: string,
  ): boolean {
    return Boolean(
      stored.previousHash
      && presentedHash === stored.previousHash
      && stored.previousValidUntil
      && storedTimeMs(stored.previousValidUntil) > Date.now(),
    );
  }

  /**
   * Serve a request that presented the token another request just replaced.
   * It rotates nothing: it returns a new access token and the refresh token
   * that rotation issued, rebuilt from the replaced one. A current token that
   * is not that successor (a rotation by an earlier release) is left alone and
   * only the access token is returned.
   */
  private async serveReplacedToken(
    userId: string,
    tokenFamily: string,
    replaced: string,
    stored: { token: string; expiresAt: string },
  ): Promise<RefreshedSession> {
    const successor = this.successorRefreshToken(
      replaced,
      { userId, tokenFamily },
      Math.floor(storedTimeMs(stored.expiresAt) / 1000),
    );
    const refresh = this.hashToken(successor.token) === stored.token ? successor : undefined;
    const sessionVersion = await this.getUserSessionVersion(userId);
    const { roleName, permissions } = await this.tokenRepository.getRoleAndPermissions(userId);
    const roles = roleName ? [roleName] : [];
    await this.assertSessionVersion(userId, sessionVersion);
    const access = await this.signAccessToken({ userId, roles, permissions: permissions ?? [], tokenFamily }, sessionVersion);
    if (!await this.invalidation.markFamilyIssued(tokenFamily, userId)) {
      this.rejectRefreshSession();
    }
    await this.assertSessionVersion(userId, sessionVersion);
    return {
      userId,
      tokenFamily,
      roles,
      permissions: permissions ?? [],
      sessionVersion: access.sessionVersion,
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      ...(refresh && { refreshToken: refresh.token, refreshTokenExpiresAt: refresh.expiresAt }),
    };
  }

  private async requireActiveRefreshUser(userId: string, tokenFamily: string) {
    const user = await this.tokenRepository.getUser(userId);
    if (!user || user.status !== 'active') {
      await this.revokeFamily(tokenFamily);
      this.rejectRefreshSession();
    }

    // The policy ends the session the same way, but says why.
    const refusal = await this.accountRefusal(user);
    if (refusal) {
      await this.revokeFamily(tokenFamily);
      this.clearRefreshSessionCookies();
      accountAccessRefused(refusal);
    }

    // Covers refresh and signed-session recovery alike: a requirement marked
    // after a session was minted must end that session, not ride along on it.
    const requirement = await this.credentialSetupRequirements
      ?.find(userId, PASSWORD_SETUP_PURPOSE);
    if (requirement?.required) {
      await this.revokeFamily(tokenFamily);
      this.clearRefreshSessionCookies();
      Err(this.t('errors.credentialSetupRequired'), 403);
    }

    return user;
  }

  /** Revoke every refresh session for a user (password change/reset, logout-all). */
  async revokeAllForUser(userId: string) {
    return this.invalidation.revokeAllForUser(userId);
  }

  /** Revoke a single refresh session (one family). */
  async revokeFamily(tokenFamily: string) {
    await this.invalidation.markFamilyRevoked(tokenFamily);
    return this.tokenRepository.revokeFamily(tokenFamily);
  }

  /**
   * Opportunistic cleanup of expired/abandoned sessions. With one row per
   * family (no unique userId), expired live rows and revocation tombstones
   * would otherwise accumulate.
   * Best-effort — never let cleanup failure break the calling flow.
   */
  async deleteExpiredSessions(): Promise<void> {
    try {
      await this.tokenRepository.deleteExpired();
    } catch {
      // non-fatal
    }
  }

  async invalidateUserAccessTokens(userId: string): Promise<number> {
    return this.invalidation.invalidateAccessTokens(userId);
  }

  async getUserFromCookie() {
    const userId = await this.resolveUserFromCookie();
    const user = await this.getUserById(userId);
    if (!user) {
      Err(this.t('errors.refreshTokenInvalid'), 401);
    }
    return this.requireActiveUser(user);
  }

  private revokedFamilyKey(tokenFamily: string): string {
    return this.invalidation.revokedFamilyKey(tokenFamily);
  }

  /**
   * Revoke only the suspect family — NOT the whole user. Bumping the global
   * per-user session version here would kill every device's access tokens on a
   * single family's reuse detection. Instead durably mark the family revoked
   * so database recovery and its access tokens both stop verifying.
   */
  private async revokeSuspectRefreshFamily(userId: string, tokenFamily: string | null): Promise<void> {
    if (tokenFamily) {
      await this.revokeFamily(tokenFamily);
      return;
    }
    // No family context — fall back to revoke-all for safety.
    await this.invalidateUserAccessTokens(userId);
    await this.revokeAllForUser(userId);
  }

  /**
   * Logout the CURRENT session only — blacklist the presented access token,
   * mark its family revoked in cache and durably in the token row. Other
   * devices/sessions for the same user keep working. Use a password change or
   * reset (revoke-all) to terminate every session.
   *
   * The family is resolved from, in order: a verified Bearer access token's
   * `tokenFamily` claim, then a verified refresh cookie whose hash still
   * matches the current family row. If neither is available, fall back to
   * revoke-all.
   */
  async logout(userId: string, authorization?: string): Promise<void> {
    let tokenFamily: string | null = null;

    // A presented Bearer token is authoritative for this request. Use its
    // verified family first so a stray cookie cannot revoke a different session.
    if (authorization) {
      let accessToken: string | null = null;
      try {
        accessToken = this.extractAccessToken(authorization);
      } catch {
        // Token extraction failed, skip blacklisting/family resolution.
      }

      if (accessToken) {
        try {
          const decoded = await this.verifyAccessToken(accessToken);
          if (decoded.userId === userId && decoded.tokenFamily) {
            tokenFamily = decoded.tokenFamily;
          }
        } catch {
          // Invalid/expired/revoked access token — fall through to refresh cookie.
        }

        await this.blacklistCurrentToken(accessToken);
      }
    }

    if (!tokenFamily) {
      tokenFamily = await this.resolveRefreshCookieFamily(userId);
    }

    if (tokenFamily) {
      await this.revokeFamily(tokenFamily);
      return;
    }

    // No family resolvable — revoke every session for safety.
    await this.invalidateUserAccessTokens(userId);
    await this.revokeAllForUser(userId);
  }

  /**
   * Resolve a logout target from the refresh cookie only if the cookie maps to
   * the user's current/valid family row. This mirrors resolveUserFromCookie()
   * without throwing, because logout can still fall back to revoke-all.
   */
  private async resolveRefreshCookieFamily(userId: string): Promise<string | null> {
    const refreshToken = this.cookieManager.getRefreshToken();
    if (!refreshToken) return null;

    try {
      const decoded = this.verifyRefreshToken(refreshToken);
      if (decoded.userId !== userId) return null;

      const stored = await this.tokenRepository.getByFamily(decoded.tokenFamily);
      if (!stored || stored.userId !== userId) return null;

      const presentedHash = this.hashToken(refreshToken);
      return presentedHash === stored.token || this.withinGraceWindow(stored, presentedHash)
        ? decoded.tokenFamily
        : null;
    } catch {
      return null;
    }
  }

  // ============ PASSWORD RESET TOKENS ============

  /**
   * Generate a one-time set-password token (used by both password reset and
   * account invites). Stores the jti in cache so the token can only be used
   * once, with a TTL matching the JWT expiry.
   */
  private async generateSetPasswordToken(
    userId: string,
    type: SetPasswordTokenType,
    expiresIn: string,
    expectedEmail?: string,
  ): Promise<SetPasswordToken> {
    const user = await this.tokenRepository.getCredentialState(userId);
    if (!user || (expectedEmail !== undefined
      && (user.email ?? '').trim().toLowerCase() !== expectedEmail.trim().toLowerCase())) {
      Err(this.t('errors.invalidResetToken'), 401);
    }
    const credentialState = credentialFingerprint(this.config.jwt.refreshSecret, user);
    const jti = nanoid(16);
    const data = {
      userId,
      type,
      jti,
      timestamp: Date.now(),
      credentialState,
    };

    const token = jwt.sign(data, this.config.jwt.refreshSecret, {
      expiresIn
    } as any);

    // Cache TTL mirrors the token expiry so a consumed/expired token can't be reused.
    await this.cache.set(`${this.resetTokenPrefix}${userId}`, jti, timestring(expiresIn, 'ms'));
    if (type === 'invite') {
      await this.cache.set(`${this.invitationPrefix}${userId}`, JSON.stringify({ jti, credentialState }), timestring(expiresIn, 'ms'));
    }

    const current = await this.tokenRepository.getCredentialState(userId);
    if (!current || credentialFingerprint(this.config.jwt.refreshSecret, current) !== credentialState) {
      await this.discardSetPasswordToken(userId, jti);
      Err(this.t('errors.invalidResetToken'), 401);
    }

    return { token, userId, jti };
  }

  /**
   * Generate secure password reset token
   * Returns both the plain token (to send via email) and userId for identification
   */
  async generateResetToken(userId: string, expectedEmail?: string): Promise<SetPasswordToken> {
    // Short expiry (1h): the user is actively waiting for the email.
    return this.generateSetPasswordToken(userId, 'reset', '1h', expectedEmail);
  }

  /**
   * Generate secure account-invite token.
   * Longer expiry (3d) than reset because an invited user may not check
   * their email immediately. Consumed via the same reset-password endpoint.
   */
  async generateInviteToken(userId: string, expectedEmail?: string): Promise<SetPasswordToken> {
    return this.generateSetPasswordToken(userId, 'invite', '3d', expectedEmail);
  }

  /**
   * Accept the invitation a user was sent without its link, for a sign-in that
   * has proven the invited email another way (a provider-verified email).
   *
   * True only when the invitation is still the user's live set-password link —
   * not expired, not used, not superseded by a reset or a newer link — and
   * the account's credential is still the one it was issued for. The link is
   * consumed exactly as accepting it would, so it cannot be used afterwards.
   */
  async consumeLiveInvitation(userId: string): Promise<boolean> {
    const invitationKey = `${this.invitationPrefix}${userId}`;
    const stored = await this.cache.get(invitationKey);
    if (!stored) return false;
    let invitation: { jti?: unknown; credentialState?: unknown };
    try {
      invitation = JSON.parse(stored);
    } catch {
      return false;
    }
    if (typeof invitation?.jti !== 'string' || typeof invitation.credentialState !== 'string') return false;

    const current = await this.tokenRepository.getCredentialState(userId);
    if (!current || credentialFingerprint(this.config.jwt.refreshSecret, current) !== invitation.credentialState) {
      return false;
    }
    const consume = (this.cache as Partial<CacheService>).compareAndDelete;
    if (typeof consume !== 'function') {
      Err.invalidOperation('Accepting an invitation requires a cache with atomic compare-and-delete');
    }
    if (!(await consume.call(this.cache, `${this.resetTokenPrefix}${userId}`, invitation.jti))) return false;
    await this.cache.del(invitationKey);
    return true;
  }

  /**
   * Discard a set-password token this process just minted, identified by the
   * `jti` its generator returned. For the caller whose email send failed:
   * minting already superseded any earlier link for that user, so leaving the
   * fresh one live would keep a link alive that nobody received.
   *
   * Compare-and-delete, never a blind delete — a newer link minted in the
   * meantime must survive a late failure from an older send. Returns whether
   * this exact token was still the live one.
   */
  async discardSetPasswordToken(userId: string, jti: string): Promise<boolean> {
    const consume = (this.cache as Partial<CacheService>).compareAndDelete;
    if (typeof consume !== 'function') {
      Err.invalidOperation(
        'Discarding a set-password token requires a cache with atomic compare-and-delete',
      );
    }
    return consume.call(this.cache, `${this.resetTokenPrefix}${userId}`, jti);
  }

  /**
   * Verify and CONSUME a password reset or invite token.
   *
   * Consumption is a single atomic compare-and-delete, so exactly one of any
   * number of concurrent callers holding the same link is told to proceed. The
   * earlier `get()` then `del()` pair left a window in which two callers both
   * read the same jti, both passed, and both went on to set a password.
   *
   * The comparison also means a stale token cannot delete the jti of a newer
   * one that superseded it — the newer link keeps working.
   *
   * Callers must finish validating the replacement password BEFORE calling
   * this: consumption is deliberately irreversible, so a token burned by a
   * request that then failed validation would cost the user their link for
   * nothing.
   */
  async consumeSetPasswordToken(token: string): Promise<ConsumedSetPasswordToken> {
    let decoded: JwtPayload & { type?: string; jti?: string; credentialState?: string };

    try {
      decoded = jwt.verify(token, this.config.jwt.refreshSecret, { algorithms: ['HS256'] }) as JwtPayload & { type?: string; jti?: string };
    } catch {
      Err(this.t('errors.resetTokenExpired'));
    }

    // Accept both reset and invite tokens — both grant a one-time password set.
    if (!decoded || typeof decoded !== 'object'
      || (decoded.type !== 'reset' && decoded.type !== 'invite')
      || typeof decoded.userId !== 'string' || !decoded.userId
      || typeof decoded.jti !== 'string' || !decoded.jti
      || typeof decoded.credentialState !== 'string' || !decoded.credentialState
      || !Number.isFinite(decoded.exp)) {
      Err(this.t('errors.invalidResetToken'));
    }

    const consume = (this.cache as Partial<CacheService>).compareAndDelete;
    if (typeof consume !== 'function') {
      // A cache that cannot consume indivisibly must not be worked around: a
      // get/del emulation is exactly the defect this path closes. The message
      // stays value-free — it names the missing contract, not the backend.
      Err.invalidOperation(
        'Password reset requires a cache with atomic compare-and-delete',
      );
    }

    const key = `${this.resetTokenPrefix}${decoded.userId}`;
    const matches = async () => {
      const current = await this.tokenRepository.getCredentialState(decoded.userId);
      return current && credentialFingerprint(this.config.jwt.refreshSecret, current) === decoded.credentialState;
    };
    if (!(await matches())) Err(this.t('errors.invalidResetToken'));
    if (!(await consume.call(this.cache, key, decoded.jti))) {
      Err(this.t('errors.invalidResetToken'));
    }
    if (!(await matches())) Err(this.t('errors.invalidResetToken'));

    return {
      userId: decoded.userId,
      type: decoded.type as SetPasswordTokenType,
      credentialState: decoded.credentialState,
    };
  }

  /**
   * Backward-compatible user-id-only reset/invite token consumption.
   * Prefer `consumeSetPasswordToken()` when the caller must distinguish an
   * account invitation from an ordinary password reset.
   */
  async verifyResetToken(token: string): Promise<string> {
    return (await this.consumeSetPasswordToken(token)).userId;
  }

  private async getUserSessionVersion(userId: string): Promise<number> {
    return this.invalidation.getSessionVersion(userId);
  }
}

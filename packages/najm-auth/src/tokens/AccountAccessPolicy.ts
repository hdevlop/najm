import { BaseError, Injectable } from 'najm-core';

/** The account a session is being made or used for, as a policy sees it. */
export interface AccountAccessSubject {
  id: string;
  /** The account's role name as stored, or null when it has none. */
  role: string | null;
}

/** Stable code of a refusal by the account-access policy. Clients branch on it. */
export const ACCOUNT_ACCESS_REFUSED = 'AUTH_ACCOUNT_ACCESS_REFUSED';

/** The code an OAuth sign-in redirects with when the policy refuses the account. */
export const OAUTH_ACCOUNT_REFUSED = 'oauth_account_refused';

/**
 * Decides whether an active account may hold a session at all. najm-auth asks
 * it when a session is established (password and OAuth sign-in), on every
 * refresh and session recovery, and on every bearer request, MCP included.
 * A refusal therefore ends an open session at its next request or refresh,
 * whichever comes first.
 *
 * The default allows every account. An application replaces it with
 * `auth({ accountAccess: MyPolicy })`. The replacement is resolved from the
 * container, so it may inject the application's own services. `refusal`
 * returns null to allow, or a message key in the `auth` namespace to refuse
 * with 403. It is on the request path, so cache what it reads.
 *
 * The signed session cookie is not re-checked on every read: like a status
 * change, a change in policy should end the sessions it affects
 * (`SessionInvalidationService.invalidateUser`). The checks here are what
 * keep a missed invalidation from authorizing anything.
 */
@Injectable()
export class AccountAccessPolicy {
  async refusal(_account: AccountAccessSubject): Promise<string | null> {
    return null;
  }
}

export type AccountAccessPolicyClass = new (...args: any[]) => AccountAccessPolicy;

export const accountAccessRefused = (message: string): never => {
  throw new BaseError(ACCOUNT_ACCESS_REFUSED, message, 403);
};

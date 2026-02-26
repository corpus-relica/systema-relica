# ADR-015: Refresh Token Rotation for Session Management and Idle Logout

**Date**: 2026-02-18
**Status**: Accepted
**Context**: Need for session lifecycle management — idle logout, server-side revocation, and stolen token protection
**Decision**: Implement OAuth2-style refresh token rotation with reuse detection across Shutter, Portal, and Viewfinder

## Context

Prior to this change, Shutter issued a single long-lived JWT access token on login. There was no mechanism for:

- **Idle logout**: Sessions persisted indefinitely until the token expired or the user manually logged out
- **Server-side revocation**: Compromised tokens couldn't be invalidated without restarting services or changing the JWT secret (nuclear option)
- **Token theft detection**: A stolen JWT was indistinguishable from a legitimate one for its entire lifetime

The system relied entirely on client-side token expiration. This is a well-documented antipattern for any application handling persistent user data, and it was becoming a blocker as we moved toward multi-user deployments.

We needed a session management strategy that:
1. Provides automatic idle logout without explicit client-side timers
2. Enables server-side session revocation (logout, admin actions, breach response)
3. Detects token theft and responds defensively
4. Works across our architecture: Shutter (auth), Portal (gateway), Viewfinder (frontend)
5. Doesn't require a session store lookup on every API request (preserving stateless JWT benefits for access tokens)

## Decision

Adopt OAuth2-style refresh token rotation:

- **Short-lived access tokens** (configurable, default 15m) — stateless JWTs verified without database lookups
- **Long-lived refresh tokens** (configurable, default 1h) — opaque tokens stored server-side as SHA-256 hashes, used solely to obtain new token pairs
- **Token rotation on every refresh** — each refresh invalidates the old token and issues a new pair
- **Reuse detection** — presenting a revoked refresh token triggers revocation of ALL user sessions (theft indicator)
- **Server-side logout** — `POST /auth/logout` revokes specific or all refresh tokens for a user

Idle logout emerges naturally: when the refresh token expires (because the user hasn't interacted within the TTL window), the next 401 triggers a refresh attempt that fails, and the client redirects to login. No explicit idle timer needed.

## Consequences

### Positive

1. **Implicit idle logout**: Session lifetime is governed by refresh token TTL — no client-side timers to maintain or synchronize
2. **Server-side revocation**: Compromised sessions can be killed instantly via `revokeAllUserTokens(userId)`
3. **Theft detection and containment**: Refresh token reuse (the original holder and the attacker both try to refresh) revokes all sessions, forcing re-authentication
4. **Stateless hot path preserved**: Access token validation remains a pure JWT verify — no database hit per API request
5. **Configurable security posture**: `ACCESS_TOKEN_TTL` and `REFRESH_TOKEN_TTL` can be tuned per deployment (tighter for sensitive environments, looser for development)
6. **Guest sessions unaffected**: Guest tokens (setup wizard) bypass refresh entirely — no unnecessary complexity for ephemeral sessions

### Negative

1. **Database writes on every refresh**: Each token rotation requires a write to `refresh_tokens` (revoke old, insert new). Acceptable at current scale but worth monitoring.
2. **Token table growth**: Revoked tokens accumulate. Mitigated by startup cleanup (tokens older than 30 days are purged) but may need periodic maintenance at scale.
3. **Frontend complexity**: All HTTP clients must handle 401 → refresh → retry. Centralized in `authFetch.ts` but any new HTTP client must use it.
4. **Refresh token in localStorage**: Browser localStorage is accessible to XSS. Acceptable tradeoff for V1.0 (HttpOnly cookies would require significant Portal changes). See Future Considerations.

## Technical Analysis

### Token Lifecycle

```
Login:
  Client → POST /auth/login → Shutter
  Shutter → generates access_token (JWT, 15m) + refresh_token (opaque, 1h)
  Shutter → stores SHA-256(refresh_token) in refresh_tokens table
  Client ← { access_token, refresh_token, expires_in }

API Request:
  Client → Authorization: Bearer <access_token> → Portal
  Portal → JWT verify (stateless, no DB hit)
  Portal → route to business service

Token Refresh (on 401):
  Client → POST /auth/refresh { refresh_token } → Portal → Shutter
  Shutter → SHA-256(refresh_token) → lookup in refresh_tokens
  Shutter → verify: not revoked, not expired, user still active
  Shutter → revoke old token, generate new pair, link via replaced_by_token_hash
  Client ← { access_token (new), refresh_token (new), expires_in }

Logout:
  Client → POST /auth/logout { refresh_token } → Portal → Shutter
  Shutter → revoke token (or all user tokens)
  Client → clear localStorage, disconnect WebSocket

Theft Detection:
  Attacker → POST /auth/refresh { stolen_refresh_token (already rotated) }
  Shutter → finds token is revoked → REUSE DETECTED
  Shutter → revokes ALL tokens for that user
  Shutter → 401 "Refresh token reuse detected"
  (Both attacker and legitimate user must re-authenticate)
```

### Database Schema

```sql
-- refresh_tokens table (managed by TypeORM)
CREATE TABLE refresh_tokens (
  id              SERIAL PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      VARCHAR(255) NOT NULL UNIQUE,
  expires_at      TIMESTAMP NOT NULL,
  created_at      TIMESTAMP DEFAULT NOW(),
  revoked_at      TIMESTAMP,              -- NULL = active
  replaced_by_token_hash VARCHAR(255)      -- links rotation chain
);

CREATE UNIQUE INDEX idx_refresh_tokens_token_hash ON refresh_tokens(token_hash);
CREATE INDEX idx_refresh_tokens_user_id ON refresh_tokens(user_id);
```

### Frontend Refresh Architecture

```
┌──────────────────────────────────────────────────┐
│                  authFetch.ts                     │
│  (single module, shared mutex, used everywhere)  │
├──────────────────────────────────────────────────┤
│                                                  │
│  authFetch(url, opts)     ← drop-in for fetch()  │
│  setupAuthInterceptors()  ← for Axios instances  │
│                                                  │
│  On 401:                                         │
│    1. Acquire mutex (prevent concurrent refresh)  │
│    2. POST /auth/refresh { refresh_token }        │
│    3. Update localStorage + notify WebSocket      │
│    4. Retry original request with new token       │
│    5. Release mutex                               │
│                                                  │
│  If refresh fails:                               │
│    → clearAuthAndRedirect() → /#/login            │
│                                                  │
│  Guest sessions (no refresh_token):              │
│    → Skip refresh, go straight to login redirect  │
└──────────────────────────────────────────────────┘

Consumers:
  - PortalClient (Axios)  → setupAuthInterceptors()
  - CCClient (Axios)      → setupAuthInterceptors()
  - RLCBaseClient (Axios) → setupAuthInterceptors()
  - Settings, Collections, Users pages → authFetch()
```

### Key Design Choice: SHA-256 over bcrypt

Refresh tokens are 40 random bytes (320 bits of entropy), generated via `crypto.randomBytes(40)`. At this entropy level, SHA-256 is the correct choice over bcrypt:

- **bcrypt** is designed for low-entropy inputs (passwords) where brute-force is feasible — it's intentionally slow
- **SHA-256** on a 320-bit random token is computationally infeasible to reverse — the search space is astronomically large
- SHA-256 hashing is ~10,000x faster than bcrypt, which matters when every refresh requires a hash computation + database lookup
- This follows the same pattern used by GitHub, Auth0, and most OAuth2 implementations

### Key Design Choice: Revoke-All on Reuse

When a revoked refresh token is presented, ALL sessions for that user are revoked — not just the compromised chain. This is the aggressive-but-safe approach:

- In a token theft scenario, we can't know which active sessions belong to the attacker vs. the legitimate user
- Forcing re-authentication on all sessions is an acceptable inconvenience vs. the risk of leaving an attacker's session active
- The `replaced_by_token_hash` column enables forensic chain tracing after the fact

## Alternatives Considered

### Option 1: Extend Access Token Lifetime
- **Pros**: Zero implementation effort, no new infrastructure
- **Cons**: No server-side revocation, no idle logout, no theft detection. A stolen token with a 24h TTL is a 24h vulnerability window.
- **Why rejected**: Doesn't address any of the core requirements

### Option 2: Explicit Client-Side Idle Timer
- **Pros**: Simple to implement, no server changes needed
- **Cons**: Easily bypassed (JavaScript manipulation), no server-side enforcement, timer synchronization issues across tabs, doesn't address revocation or theft
- **Why rejected**: Security theater — it looks like idle logout but isn't enforceable

### Option 3: Server-Side Session Store (Redis) with Opaque Tokens
- **Pros**: Full server-side control, immediate revocation, no JWT at all
- **Cons**: Every API request requires a session store lookup (latency), Redis becomes a critical-path dependency for all requests, horizontal scaling requires shared session state
- **Why rejected**: Trades stateless scalability for capabilities we can achieve with refresh token rotation. Overkill for our current scale and architecture.

### Option 4: HttpOnly Cookie-Based Refresh Tokens
- **Pros**: Better XSS protection (JavaScript can't access HttpOnly cookies)
- **Cons**: Requires significant Portal changes (cookie handling, CSRF protection, SameSite policy), complicates the WebSocket auth flow, cross-origin issues with our architecture
- **Why rejected**: Correct long-term direction but too much scope for V1.0. See Future Considerations.

## Lessons Learned

1. **Idle logout doesn't need a timer**: Refresh token expiry provides implicit idle timeout — the absence of interaction IS the signal
2. **Centralize auth client logic early**: The `authFetch.ts` mutex pattern prevented what would have been extremely subtle race conditions (multiple concurrent 401s all triggering refresh)
3. **Guest sessions are a special case**: They must explicitly opt out of refresh flows — generic "all requests get refresh" logic breaks setup wizard

## Future Considerations

1. **HttpOnly Cookies**: Migrate refresh token storage from localStorage to HttpOnly cookies for XSS hardening. Requires Portal cookie handling, CSRF tokens, and SameSite policy. Priority: post-V1.0.
2. **Token Table Maintenance**: Current cleanup runs on Shutter startup (purges tokens > 30 days). At scale, add a scheduled job or database-level TTL policy.
3. **Multi-Device Session Management**: The `refresh_tokens` table already supports multiple active sessions per user. A "manage sessions" UI could let users see and revoke individual sessions.
4. **Sliding Window Refresh**: Current implementation uses absolute expiry. A sliding window (reset TTL on each refresh) would keep continuously active users logged in indefinitely. Consider if user behavior warrants this.
5. **WebSocket Token Refresh**: Currently, `authFetch.ts` notifies the WebSocket client of new tokens via `portalWs.updateJwtToken()`. If WebSocket connections become long-lived (hours), consider a dedicated WebSocket re-auth mechanism.

## References

- [PR #477: Implement refresh token rotation](https://github.com/corpus-relica/systema-relica/pull/477)
- [Issue #474: Session management and idle logout](https://github.com/corpus-relica/systema-relica/issues/474)
- [PR #476: Standardize auth token response to OAuth2 access_token](https://github.com/corpus-relica/systema-relica/pull/476) (prerequisite)
- [OWASP: JSON Web Token Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_for_Java_Cheat_Sheet.html)
- [Auth0: Refresh Token Rotation](https://auth0.com/docs/secure/tokens/refresh-tokens/refresh-token-rotation)
- [RFC 6749: OAuth 2.0 Authorization Framework](https://datatracker.ietf.org/doc/html/rfc6749)

## Decision

We adopt OAuth2-style refresh token rotation as the session management strategy for Relica. All authenticated HTTP clients must use `authFetch` (or Axios with `setupAuthInterceptors`) to participate in the refresh flow. New services that expose authenticated endpoints inherit this behavior through Portal's gateway. The refresh token is the single source of truth for session validity — access tokens are ephemeral and stateless.

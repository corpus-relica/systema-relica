# ADR-022: JWT Signing Authority — Portal Delegates to Shutter

**Date**: 2026-02-25
**Status**: Accepted
**Context**: Portal acquired JWT signing capability during multi-tenancy work, violating service boundaries
**Decision**: Portal will delegate token signing back to Shutter via a new REST endpoint, preserving Shutter as the sole JWT authority

## Context

During the implementation of collection-based multi-tenancy (#481, #517, #521, #524), Portal gained the ability to mint JWTs. The `ScopedTokenService` (introduced in commit `6e84c3ac`) resolves a user's collection scope and environment from Aperture and Archivist, then signs a new "enriched" JWT embedding `visibleCollections`, `defaultCollectionId`, and `environmentId` as token claims.

This was a pragmatic shortcut: Portal already has WebSocket clients to Aperture and Archivist, while Shutter — the designated authentication service — does not. Rather than extending Shutter's connectivity, the signing was placed where the data was already available.

The consequence: Portal now requires `JWT_SECRET` in its environment, and that secret must match Shutter's. This was discovered as a deployment failure when the secrets diverged in staging. More fundamentally, it means two services can mint JWTs, blurring the architectural boundary between "The Gateway" (Portal) and "The Gatekeeper" (Shutter).

### Architectural principles at stake

- **Single authority for token signing**: Only one service should hold cryptographic signing secrets
- **Service layer discipline**: Shutter is Layer 1 (Foundation, zero dependencies); Portal is Layer 5 (Gateway). Signing tokens is a foundation concern, not a gateway concern
- **Deployment independence**: Services should not require coordinated secrets beyond their domain

## Decision

Portal will continue to orchestrate scope resolution (querying Aperture and Archivist), but will delegate the actual JWT signing to Shutter via a new REST endpoint. Shutter remains the sole holder of `JWT_SECRET` and the sole token-signing authority.

### Target flow

```
Client → Portal (login proxy) → Shutter (authenticates, returns base JWT)
  → Portal resolves scope from Aperture + Archivist
  → Portal calls Shutter POST /auth/mint-scoped-token with resolved claims
  → Shutter signs enriched JWT and returns it
  → Portal returns enriched token to client
```

## Consequences

### Positive

1. **Single signing authority** — Only Shutter holds `JWT_SECRET`; no secret coordination across services
2. **Preserved service layers** — Shutter stays Layer 1 (Foundation, REST-only, no service dependencies); Portal stays Layer 5 (Gateway, orchestration)
3. **Simpler deployment** — Portal no longer requires `JWT_SECRET` in its environment
4. **Auditability** — All token minting flows through one service, simplifying security auditing
5. **Failure isolation** — If Portal has a bug, it cannot produce malformed JWTs; Shutter validates the signing payload

### Negative

1. **Extra network hop** — Login/refresh flows gain one additional Portal → Shutter REST call for signing
2. **New endpoint to secure** — `POST /auth/mint-scoped-token` must be restricted to internal service callers only
3. **Slight latency increase** — The additional round-trip adds ~1-2ms on a local network; negligible for auth flows that already involve multiple service calls

## Technical Analysis

### Current implementation (to be refactored)

Portal's `ScopedTokenService` (`packages/portal/src/shared/services/scoped-token.service.ts`) currently:

1. Receives Shutter's auth response (base JWT + user info)
2. Resolves `visibleCollections` and `defaultCollectionId` via `CollectionScopeService`
3. Resolves `environmentId` via `ApertureWebSocketClientService`
4. Signs a new JWT locally via `JwtService.signAsync()` — **this is the problem**
5. Replaces Shutter's `access_token` with the locally-signed enriched token

### Refactored implementation

**Shutter** — New endpoint:

```typescript
// POST /auth/mint-scoped-token (internal only)
@Post('mint-scoped-token')
@UseGuards(InternalServiceGuard)
async mintScopedToken(@Body() payload: MintScopedTokenDto) {
  const { userId, email, admin, defaultCollectionId, visibleCollections, environmentId } = payload;
  const token = await this.jwtService.signAsync({
    sub: userId.toString(),
    userId,
    email,
    admin,
    defaultCollectionId,
    visibleCollections,
    ...(environmentId != null && { environmentId }),
  });
  return { access_token: token };
}
```

**Portal** — Updated `ScopedTokenService`:

```typescript
// Instead of:
const enrichedToken = await this.jwtService.signAsync(enrichedPayload);

// Becomes:
const { access_token: enrichedToken } =
  await this.shutterClient.mintScopedToken(enrichedPayload);
```

Portal's `JwtModule` dependency and `JWT_SECRET` environment variable are removed entirely.

## Alternatives Considered

### Option A: Give Shutter WebSocket clients to Aperture and Archivist

Make Shutter fully self-contained for scope resolution and token enrichment — no Portal involvement in token minting at all.

- **Pros**: Fully self-contained auth service; no multi-service orchestration for login; conceptually clean ("Shutter handles everything auth")
- **Cons**:
  - **Breaks Layer 1 independence** — Shutter currently has zero service dependencies; adding WebSocket clients to Aperture (Layer 3) and Archivist (Layer 2) creates upward dependencies
  - **Circular startup** — Boot order is Databases → Shutter → Archivist → Aperture → Portal. If Shutter depends on Aperture, it cannot fully function until Layer 3 is up
  - **Failure blast radius** — Aperture outage would degrade login (currently auth works independently of business services)
  - **Scope creep** — Shutter becomes a WebSocket-connected service with connection lifecycle management, reconnection logic, and health monitoring; it starts resembling a mini-Portal
  - **Testing complexity** — Shutter's currently simple test suite would require mocked WebSocket service connections for every auth flow
- **Why rejected**: The architectural cost of breaking Shutter's Layer 1 independence outweighs the conceptual benefit of full self-containment. Shutter's value comes precisely from being the simplest, most reliable service in the stack.

### Option C: Keep the status quo (Portal signs JWTs)

Accept that Portal holds `JWT_SECRET` and signs enriched tokens.

- **Pros**: Already implemented; no additional work; one fewer network hop
- **Cons**:
  - Two services can mint JWTs — unclear signing authority
  - `JWT_SECRET` must be coordinated across Portal and Shutter deployments
  - Violates "Gateway routes, Gatekeeper authenticates" separation
  - Harder to audit token provenance
- **Why rejected**: The deployment coupling and blurred responsibility are ongoing costs that compound over time. The refactor is modest in scope.

## Future Considerations

- **Internal service authentication**: The `POST /auth/mint-scoped-token` endpoint needs proper internal-only access control. Options include network-level restriction (service mesh / firewall rules), a shared internal API key, or mTLS between services.
- **Token introspection**: If we later need to determine which service minted a token, having a single signing authority simplifies this significantly.
- **Scope claim evolution**: As scope claims grow (roles, permissions, tenant metadata), having a single signing path makes schema evolution easier to manage.

## References

- [Issue #528](https://github.com/corpus-relica/systema-relica/issues/528) — Implementation tracking
- [Issue #524](https://github.com/corpus-relica/systema-relica/issues/524) — Original enrichment implementation
- Commit `6e84c3ac` — feat(portal): enrich JWT access tokens with scope claims
- `packages/portal/src/shared/services/scoped-token.service.ts` — Current enrichment implementation
- [SERVICE_DEPENDENCY_DIAGRAMS.md](../../../SERVICE_DEPENDENCY_DIAGRAMS.md) — Service layer definitions

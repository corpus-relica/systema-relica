# SERVICE: PORTAL - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: portal
- **Package Path**: packages/portal/
- **Namespace**: @relica/portal
- **Primary Role**: API Gateway and auth orchestration - central entry point for external requests
- **Mental Model**: "The Gateway" - Smart proxy that routes requests to internal services with authentication

## INTEGRATION POINTS
- **WebSocket Actions**: 
  - PortalUserActions.SELECT_ENTITY -> src/gateways/portal.gateway.ts:handleSelectEntity (line 214)
  - PortalUserActions.LOAD_ENTITY -> src/gateways/portal.gateway.ts:handleLoadEntity (line 299)
  - PortalUserActions.EXECUTE_QUERY -> src/gateways/portal.gateway.ts:handleExecuteQuery (line 739)
  - PortalUserActions.CHAT_USER_INPUT -> src/gateways/portal.gateway.ts:handleChatUserInput (line 703)
  - "auth" -> src/gateways/portal.gateway.ts:handleAuth (line 135)
  - "guest-auth" -> src/gateways/portal.gateway.ts:handleGuestAuth (line 176)
- **REST Endpoints**: Full REST API with controllers for all major operations
- **Dependencies**: All other services (Archivist, Aperture, Clarity, Prism, Shutter, NOUS)
- **Dependents**: Frontend applications, external API consumers
- **Data Stores**: No direct database connections - delegates to other services

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 7)
- **Key Controllers**: 
  - AuthController: src/auth/auth.controller.ts
  - FactsController: src/facts/facts.controller.ts
  - EntitiesController: src/entities/entities.controller.ts
  - SearchController: src/search/search.controller.ts
  - EnvironmentController: src/environment/environment.controller.ts
- **Key Services**: 
  - PortalGateway: src/gateways/portal.gateway.ts:PortalGateway (line 61)
  - ApertureWebSocketClientService: src/shared/services/aperture-websocket-client.service.ts
  - ShutterRestClientService: src/shared/services/shutter-rest-client.service.ts
  - NousWebSocketClientService: src/shared/services/nous-websocket-client.service.ts
- **WebSocket Handlers**: 
  - user:selectEntity -> src/gateways/portal.gateway.ts:handleSelectEntity (line 214)
  - user:loadEntity -> src/gateways/portal.gateway.ts:handleLoadEntity (line 299)
  - user:executeQuery -> src/gateways/portal.gateway.ts:handleExecuteQuery (line 739)
  - auth -> src/gateways/portal.gateway.ts:handleAuth (line 135)
- **Database Models**: None (stateless gateway pattern)
- **Types/Interfaces**: 
  - PortalUserActions, ConnectedClient in websocket-contracts and portal.gateway.ts
  - REST DTOs in individual controller directories

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - Request Routing: Portal receives client requests and forwards to appropriate services
  - Authentication Flow: JWT validation via Shutter service before processing requests
  - WebSocket Proxying: Maintains client connections and routes messages bidirectionally
  - Error Aggregation: Collects and standardizes errors from downstream services
- **State Management**: Stateless service - no persistence, maintains only connection state
- **Error Handling**: NestJS exception filters with service-specific error forwarding
- **Testing Approach**: Integration tests with all service clients mocked
- **Debugging Tips**: 
  - Check service client connections (Aperture, Archivist, NOUS, Prism, Shutter)
  - Monitor authentication flow through Shutter integration
  - Verify WebSocket message routing and client connection management

## UIDS ARE TEXT (#32)

Portal holds every UID as the one `Uid` type of `@relica/types` (#26): digits (`"730000"`) or `#` and a number as written (`"#34E-1"`, #28). It converts none and passes them on as they came; what isn't one is refused, never turned into one. Rules and predicates: [`docs/dev/uid-predicates.md`](../../docs/dev/uid-predicates.md). The UID lint rule is an error here.

- **REST: a malformed UID is a real 400, naming the field** (`uidRefusalMessage`: `rootUid must be a UID: digits ("730000") or # and a number ("#34E-1")`), before the handler runs, so a handler that catches its own errors and answers 200 `{success: false}` never sees one. Route and query params go through the pipes in `src/shared/pipes/`: `UidPipe` (required), `OptionalUidPipe`, `UidListPipe` (a comma list or repeated param); a body field through `readUid(name, value, required?)` / `readUidList`, or `@IsUid({each?})` on a DTO (the global `ValidationPipe` in `main.ts` answers 400). A JSON number, `"0"`, `"007"` and padded text are all refused.
- **A `#` in a path is sent encoded**: `GET /model/%2334E-1`. Express decodes the param; nginx's `proxy_pass` passes `%23` through untouched (checked against the repo's config, #32 live check). An unencoded `#` starts the URL's fragment, so the request leaves the client with the UID cut off and nothing fails.
- **The session's scope is text.** `ConnectedClient.visibleCollections`, `defaultCollectionId`, `ownedCollections`, `personUid`, `req.user` and the minted token's claims are `Uid`. `AuthGuard`, `AuthMiddleware` and the gateway read claims through `uidsOf` / `uidOrNull` (`src/shared/uids.ts`): a claim that isn't UID text (a token minted before #32 carries numbers) is dropped, never converted, and `CollectionScopeInterceptor` re-resolves the scope from Shutter on every request anyway. Before #32 several places rebuilt the scope with `.map(Number).filter(isFinite)`, which turned text into numbers Archivist matched against nothing and dropped every `#` number: the GEL query route answered empty, and the text search widened to every collection.
- **A fact's UID columns are text on create and update** (`describeFactCreate`, `describeFactUpdate`): `lh_object_uid`, `rel_type_uid`, `rh_object_uid`, the roles, the unit, the contexts, the language, `creator_uid`, `fact_uid` (and `collection_uid` on an update) are UID text, or null or `""` for not given; anything else is refused (400 / WS bad request). Archivist's fact writes don't refuse a JSON number themselves, and its temp check takes text, so a number `1` was stored as the thing itself (the live check found every signup's person stored as `"1"`).
- **Global is a marker, never `0`** (#32): a create with no `collection_uid` (absent, null or `""`) goes to the session's default; `global: true` asks for a global fact (no collection; Archivist allows admins only), and can't come with a `collection_uid` (400). An update moves a fact with a `collection_uid` and makes it global with `collection_uid: null`. `0` and `"0"` are no UID anywhere (400).
- **A hidden collection is refused, not searched around**: `search:hybrid` and `GET /generalSearch/text` narrowed with a `collectionUID` outside the session's scope answer `{success: false, error: "collectionUID N is not one of your collections"}` (200, as #1217's hybrid route did); the text route used to search every collection instead.
- **Not UIDs**: environment ids are UUID text, passed on as they are (`Number(environmentId)` was NaN, and Aperture quietly fell back to the user's default environment); user ids are Shutter's integers and stay numbers (`Number(clientData.userId)`); page, size and limit are numbers.
- **Tests**: the controller specs drive a real Nest app over HTTP (`supertest`; `GET /model/%2334E-1` answers the number), and `portal.gateway.spec.ts` "UIDs are text (#32)" pins the environment id, a `#` number in the scope and a numeric scope entry being dropped. The live check runs Shutter, Archivist, Clarity2, Aperture and Portal on a text copy of dev, with nginx in front.

## API SURFACE
### WebSocket API
- **Port**: 2204 (configurable via PORTAL_PORT)
- **Actions**: See [websocket-contracts documentation](../websocket-contracts/README.md#portal-actions)
- **Message Patterns**: Client ↔ Portal ↔ Service routing with authentication context

### REST API
- **Endpoints**: Complete CRUD operations for all domain objects (facts, entities, search, etc.)
- **Authentication**: JWT Bearer token validation via Shutter service
- **Documentation**: Swagger UI available at http://localhost:2204/api/docs
- **Owned collections** (#1288, docs/dev/owned-collections.md): `CollectionsService` (shared) creates a collection in Archivist and records its owner in Shutter (deleting it again if that fails), drops it and forgets the owner, empties it, and reports what a drop would leave dangling; WS `entity:collection-create|-delete|-references|-empty`, REST `/api/collections` (under `/api` because `/collections` is a Viewfinder page; 409 when a drop is still referenced and not confirmed). The session's scope carries `ownedCollections` (visible and writable; `toDeleteScope` names the default apart), and every open socket of the owner is updated after a create or drop.
- **Method scripts** (#1264): `POST /method/dry-run-script` and WS `method:dry-run-script` take `{steps, collectionUid?}` (`MethodDryRunScriptInputSchema`) and forward them to Archivist with the session's scope, never the payload's. A failed step is data (`{success: true, data: {ok: false, failedStep, …}}`, HTTP 201 like every Portal POST); a malformed script is 400 (WS: validation error), a denial 403 (WS: forbidden), a script Archivist refuses before running 422. WS refuses guests, as for invoke. Unlike `POST /method/dry-run`, which has no WS handler. Both dry runs' answers carry Archivist's `validation` verdict (#1265: what Submit would say about `wouldCreate`), passed through untouched; report only, so it never changes the status. Portal waits up to 120 s for either (`DRY_RUN_TIMEOUT_MS`, every other Archivist request 30 s), and nginx's `location /method` allows 150 s on stage and prod.
- **API tokens and user settings** (#6): REST `/api/tokens` (`POST create`, `GET`, `DELETE :id`) and `/api/user-settings` (`GET`, `PUT`) serve Viewfinder's Settings and Collections pages, which used to call Shutter on `localhost:3004`, a port nginx doesn't forward. Each refuses a guest session and a session signed in with an API token (403, `userSessionJwt` in `shared/user-session.ts`), then calls Shutter on loopback with the caller's own JWT, so Shutter still authenticates and decides (a default must be a collection the user owns); Shutter's body and status come back as they are, and 502 when it doesn't answer (`ShutterRestClientService.relay`). Shutter's `validate-token` has no Portal route. Both live under `/api`, which nginx already forwards.

- **Sign-in** (#138): `POST /auth/login` forwards the username and password to Shutter with the client's address in `X-Client-Address`, which Shutter writes in its sign-in log. The address is `X-Real-IP` only when the direct peer is loopback (nginx on the same host, which overwrites any value the client sent), else the socket's own address (`shared/client-address.ts`); `X-Forwarded-For` is never read and `trust proxy` is not set. When Shutter refuses a sign-in for too many failed attempts on that username, Portal answers 429 with a `Retry-After` header and `{success: false, message, retryAfterSeconds}` (`SignInLimitedError`); every other failure stays 401 "Invalid credentials". Shutter owns the limit and its numbers (see its AODF). A failed sign-in logs Shutter's status only, never the request, which holds the password. Viewfinder shows the wait (`signInFailure.ts`).

- **Method callers** (#1454): every method call says who runs it. WS `method:invoke`, `method:dry-run-script`, `method:commit-script` and the two library edit actions add the session's username and person UID (`methodCaller` in the gateway); REST `POST /method/invoke`, `/dry-run`, `/dry-run-script` and `/commit-script` do the same (`describeMethodCallerForRest`, `collection-scope.service.ts`), and `MethodService` forwards it to the Archivist client. Archivist writes them as each fact's `author` and `author_uid`. A session with no username is refused (WS unauthorized, REST 401) before Archivist is asked, never falling back to the email; that includes REST guest tokens, which used to reach these routes with the public collections as their scope. A payload's own `author` is never read. `CollectionScopeInterceptor` sets `personUid` from the resolved scope when the token carries none, so an `srt_` token (relica-mcp, the SDK) writes `author_uid` too, on fact creates as well.
- **Modelling submit** (#1261): `POST /model/submit` and WS `modelling/submit` take the preview's body plus an optional `previewKey` (the preview's `key`) and forward it to Clarity2 with the caller described as for any fact create (#1102): author = the session's username (401 without one), the payload's `meta.collection.uid` (400 if not a UID), the session's caller scope; a payload's own claims are ignored. REST runs `CollectionScopeInterceptor` and refuses an empty scope (403). Written, refused and uncertain all answer 201 with `outcome` (read it, not the status); Archivist's denial of the collection is 403. Portal waits up to 120 s (`SUBMIT_TIMEOUT_MS`) and answers `uncertain` on a timeout; nginx's `location /model` allows 150 s.
- **Fact updates** (#1051): WS `fact:update`, `PATCH /fact/:uid` and `POST /model/persist`'s existing-fact drafts send the session's caller description and leave the decision to Archivist, which checks the fact's stored collection (and the target of a move): a user changes facts in their default and owned collections, an admin also global ones. `describeFactUpdate` (`shared/services/collection-scope.service.ts`) drops a client's own `callerScope`/`deleteScope`/`collection_name` and fills nothing in, so an update without `collection_uid` leaves the fact where it is (the old check filled in the default, which moved every edited fact). Guests are refused before Archivist; its denial is 403 (REST, `rethrowDenial`) or forbidden (WS, `forwardDenial`). PATCH still reads the fact through the caller's collections first, so an unseen fact is 404. `/model/persist` refuses the whole request when one draft may not be written.
- **Prism routes** (#1381): Prism checks no credentials, so Portal decides.
  - Setup start and create-user (REST `api/prism/setup/*`; WS `setup/start`, `setup/create-user`, `prism/startSetup`, `prism/createUser`) answer only until setup is complete, then refuse everyone with "Setup is already complete". The check is `PrismWebSocketClientService.isSetupComplete`; when Prism can't answer, the action is refused. The setup status answers Prism's `error` state like any other (#1382: it used to be read as a failed request), and REST create-user passes on Prism's reason for refusing the details. There is no import-data route (#1382: nothing handled it).
  - The setup status routes and `cache/get-status` stay open. WS `cache/rebuild` needs an admin (`requireAdmin`).
  - The five export actions are built from the session: `userId`; `criteria.collections` for start and preview (`scopeExportCollections`: the whole scope when none is named, refused if any named collection is outside it, never empty); `visibleCollections` for creators and relation types. A payload's own `visibleCollections` is dropped.

## ENVIRONMENT & DEPLOYMENT
- **Port**: 2204 (configurable via PORTAL_PORT)
- **Listens on**: `127.0.0.1`, unless `PORTAL_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf`, #95). nginx reaches it on `127.0.0.1:2204`. A browser on another machine calling a dev Portal directly needs `PORTAL_BIND_HOST=0.0.0.0` (and `VITE_PORTAL_API_URL` pointing at the dev machine); set it for Portal alone, never `BIND_HOST`, which would open the internal services too.
- **Environment Variables**: 
  - `PORTAL_PORT`: Service port (default: 2204)
  - Service-specific connection configurations for downstream services
- **Database Requirements**: None (gateway pattern - no direct data storage)
- **Service Dependencies**: ALL services must be accessible (Archivist, Aperture, Clarity, Prism, Shutter, NOUS)
- **Docker Configuration**: Lightweight container with service discovery configuration

## THE SOCKET SESSION

`PortalGateway` (`src/gateways/portal.gateway.ts`) keeps one `ConnectedClient` for each signed-in socket, from `auth` until it disconnects or signs in again. Who the caller is and what they may see come from it, never from a payload.

- **The access token is kept, to act as the user.** NOUS and definition generation read the graph through Portal with the asker's own token (ADR-026). It lives in memory as long as the socket does, is replaced when the socket signs in again (a token lasts 15 minutes), and is never logged and never part of an answer.
- **Some sessions have no token to forward**: guests, and sessions signed in with an API token (`srt_…`). An API token carries no collections, so with it every read would come back empty, with no error. Whatever needs the token refuses when there is none; it never goes on without one. What counts as a forwardable token is one rule in two places: `isForwardableAccessToken` in the gateway and `assertAccessTokenShape` in `src/auth/auth.service.ts`; change both.
- **A change made on the socket is the person's**: it carries the origin `"user"`, whatever the payload claims. The agent changes the environment only over REST, where the origin is `"agent"` (next section). A change with no origin reads as nobody's: a cascade, or unknown.
- **A handler that deletes, renames or updates a collection signs the caller in before it reads the payload**, so an anonymous caller learns nothing about what a payload should look like. Many of the older load and unload handlers still check the payload first.
- **Only an admin may rebuild the caches**: a rebuild is for a new or restored database, and it overwrites writes made while it runs.

## THE AGENT'S ENVIRONMENT ROUTES (#995, ADR-027)

`EnvironmentManagementService` (`src/environment/`) is the agent's way to change a user's environment: the nine `POST /environment/*` routes NOUS calls (load, unload, select, clear). The same operations exist as WebSocket actions.

- **REST on purpose.** NOUS's `PortalSession._call` takes any action string, so pointing the agent at the WebSocket would put every `PortalUserActions` action, `user:deleteEntity` and `user:deleteFact` included, one string away. No REST route deletes from the graph, so the agent can't reach one. Moving these routes onto the WebSocket session would undo that.
- **`origin` is `"agent"`, set here**, never taken from the caller: these routes are only the agent's, so a caller can't mislabel itself. A human client that needs them is a reason to split a route, not to accept an `origin`.
- **Selection is checked against the caller's collections**: an entity or fact the caller can't see is refused (WebSocket `SELECT_*` checks only `requireAuth`, and a selection the caller can't read makes every later read come back empty). An entity counts as visible when one of its defining facts (1146/1225/1726) is in the caller's scope, so 730000 "anything", which has none, can't be selected this way (accepted). Presence is read from the returned rows, never from truthiness: the socket client answers `{success, data: null}` for a miss, which is truthy.
- **The environment is the user's default**, resolved as the WebSocket sign-in resolves it (`portal.gateway.ts`), not the JWT's `environmentId` claim, which that sign-in ignores: using the claim here alone would have the agent act on one environment while its event stream watches another (#159).

## ROUTING NOUS ANSWERS TO THE ASKER (#987, #989, #88)

Portal and NOUS share one socket for every user, so `NousWebSocketClientService` routes each NOUS event back by the `requestId` Portal minted for the request (`askChat`, `askForSuggestions`: mint, register `requestId → socket id`, send, in that order, so a fast answer still routes).

- **An event with no route is dropped, never broadcast.** No `requestId`, or one Portal no longer knows: the answer, error or session suggestion is logged (warn) and goes to nobody; a late progress step is dropped at debug level. A chat answer carries what NOUS read from the asker's collections, so a broadcast would hand it to every user with Viewfinder open. Only `NOUS_CONNECTION_STATUS` is sent to everyone.
- **The terminal event consumes the route; progress doesn't** (`{ consume: false }`), or the first step would leave the answer with no route.
- **A failed or timed-out receipt keeps the route.** NOUS acknowledges a chat message only after the whole turn, and a receipt times out after 30 s, but the answer still comes; the route lives until it is answered or for 5 minutes (`PENDING_REQUEST_TTL_MS`, swept on each new ask). An answer later than that is dropped.

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new API endpoints, authentication patterns, or service integration
- **Related Files**: 
  - packages/websocket-contracts/src/services/portal/ (contract definitions)
  - All service clients in src/shared/services/ (service integrations)
  - Frontend applications that consume Portal APIs
- **Contract Integration**: Central hub for all websocket-contracts - imports from all services
- **Architecture Notes**: 
  - Implements API Gateway pattern with service discovery
  - No business logic - purely routing and orchestration
  - Maintains WebSocket connection state for real-time updates
  - Single point of authentication enforcement via Shutter integration

## TROUBLESHOOTING
- **Service Won't Start**: Check service discovery configuration and downstream service availability
- **Database Connection Issues**: Portal has no database - check downstream service connections
- **WebSocket Problems**: Verify all service clients are connected and authentication is working
- **Performance Issues**: Monitor service client latencies and connection pool usage
- **Authentication Failures**: Check Shutter service integration and JWT token validation

---
*This documentation is optimized for AI development assistance. For API details, see [WebSocket Contracts](../websocket-contracts/WEBSOCKET_API_DOCS.md)*
# SERVICE: SHUTTER - AI Development Guide

## IDENTITY & PURPOSE
- **Service ID**: shutter
- **Package Path**: packages/shutter/
- **Namespace**: @relica/shutter
- **Primary Role**: Authentication and authorization - manages user security and access control
- **Mental Model**: "The Gatekeeper" - Validates user identity and manages access permissions

## INTEGRATION POINTS
- **WebSocket Actions**: None (REST-only service)
- **REST Endpoints**:
  - POST /api/login -> src/auth/auth.controller.ts:signIn (401 on a failed sign-in, 429 once the username is limited, #138)
  - POST /api/guest-auth -> src/auth/auth.controller.ts:guestAuth (line 33)
  - POST /auth/validate -> src/auth/auth.controller.ts:validateToken (line 41)
  - POST /auth/mint-scoped-token -> src/auth/auth.controller.ts:mintScopedToken (internal-only, loopback guard)
  - POST /api/users -> src/users/users.controller.ts:create (admin only), through src/users/account-provisioning.service.ts:createAccount
  - POST /api/internal/first-admin -> src/users/first-admin.controller.ts:create (internal-only, loopback guard)
  - POST /api/tokens/create -> src/tokens/tokens.controller.ts:createToken (line 32)
  - GET /api/tokens -> src/tokens/tokens.controller.ts:listTokens (line 48)
- **Dependencies**: PostgreSQL (user data, API tokens)
- **Dependents**: Portal (authentication validation), all services requiring auth
- **Data Stores**: 
  - PostgreSQL: User accounts, password hashes, API tokens, session management

## CODE STRUCTURE (AI Navigation)
- **Entry Point**: src/main.ts:bootstrap() (line 6)
- **Key Controllers**: 
  - AuthController: src/auth/auth.controller.ts:AuthController (line 18)
  - TokensController: src/tokens/tokens.controller.ts:TokensController (line 25)
- **Key Services**: 
  - AuthService: src/auth/auth.service.ts:AuthService (line 22)
  - TokensService: src/tokens/tokens.service.ts
  - UsersService: src/users/users.service.ts
- **WebSocket Handlers**: None (REST-only service)
- **Database Models**: 
  - User: src/entities/user.entity.ts
  - AccessToken: src/entities/access-token.entity.ts
- **Types/Interfaces**: 
  - LoginDto: src/auth/auth.service.ts:LoginDto (line 6)
  - LoginResponse: src/auth/auth.service.ts:LoginResponse (line 11)

## DEVELOPMENT PATTERNS
- **Common Operations**: 
  - User Authentication: POST /api/login with username/password validation
  - Token Validation: POST /auth/validate for JWT verification by other services
  - Guest Access: POST /api/guest-auth for setup/demo access
  - API Token Management: Create/list/revoke API tokens for programmatic access
- **State Management**: Stateful service with PostgreSQL user/token persistence
- **Error Handling**: NestJS exception filters with UnauthorizedException for auth failures
- **Testing Approach**: Unit tests with mocked database and JWT service dependencies
- **Debugging Tips**: 
  - Check JWT token payload and expiration for auth failures
  - Verify password hashing and comparison logic for login issues
  - Monitor API token creation and usage patterns

## API SURFACE
### WebSocket API
- **Port**: None (REST-only service)

### REST API
- **Port**: 3004 (configurable via SHUTTER_PORT)
- **Endpoints**: 
  - Authentication: /api/login, /api/guest-auth, /auth/validate, /auth/profile
  - Token Minting: /auth/mint-scoped-token (internal service use only — loopback IP guard)
  - API Tokens: /api/tokens (CRUD operations)
  - User settings: /api/user-settings (GET reports `owned_collection_ids`; PUT never takes it, and refuses a `default_collection_id` the user doesn't own, #1288)
  - First admin: /api/internal/first-admin (POST {email, username, password}) — loopback-only, called by Prism at the end of setup (#1382), once the library is loaded; makes the account through `AccountProvisioningService` (the same steps as POST /api/users: user, personal collection, person named after the username, environment, settings owning the default, rollback on failure), as an admin, and refuses (409) once any account exists
  - Collection owners: /api/internal/collection-owners (GET :userId, POST {user_id, collection_uid}, DELETE :userId/:collectionUid) — loopback-only, called by Portal when it creates or drops a collection (#1288); `user_settings.owned_collection_ids` is the record, one owner per collection, and account teardown deletes every owned collection (docs/dev/owned-collections.md)
- **UIDs are text** (#29): `user_settings.default_collection_id`, `person_uid` and `owned_collection_ids` are `text COLLATE "C"` (the list `text[]`), and every route answers and takes them as text. A collection UID a caller sends (`collection_uid`, `:collectionUid`, the PUT's `default_collection_id`) must be digits as text; a JSON number or a `#` number is refused with a 400, never converted (`user-settings/collection-uid.ts`). The scoped token carries `defaultCollectionId`, `visibleCollections` and `personUid` as Portal gave them.
- **Shutter refuses to start on a database whose three UID columns aren't text** (`database/text-uid-columns.ts`, checked before TypeORM connects; the error names the columns). TypeORM's `synchronize`, Shutter's only schema mechanism, changes a column's TYPE by dropping the column and adding it again, empty: on a copy of dev it emptied every user's default collection, person and owned collections with no error. Adding a column is still a plain entity edit; changing a stored column's type never is.
- **Shutter refuses to start without a real `JWT_SECRET`** (`auth/jwt-secret.ts`, #136), read when `auth/constants.ts` is first imported, so before TypeORM connects or anything listens: outside `NODE_ENV=development` or `test` (unset included) it exits with a message naming `JWT_SECRET` when the value is empty, under 32 characters, or one Relica has published (the old development literal and the examples' placeholders, `REFUSED_JWT_SECRETS`). In development or test an empty value falls back to the development secret, with a warning; a value that is set is used as it is. `yarn start:dev` and `start:debug` set `NODE_ENV=development`; `start` and `start:prod` don't. `ConfigModule` reads `../../.env` only after that import, so a `JWT_SECRET` that is only in that file is never seen: put it in the real environment (PM2's ecosystem, the appliance's env file).
- **Authentication**: JWT Bearer tokens; /api/login and /api/guest-auth are public; /auth/mint-scoped-token is loopback-only
- **Sign-in is limited per username** (`auth/login-throttle.ts` `LoginThrottle`, #138): `AuthService.signIn` calls `begin(username)` before anything else, which counts the attempt at once (so attempts sent at the same time can't pass the limit) or refuses it. After 5 failed sign-ins for one username within 15 minutes of the first, further attempts answer 429 `{statusCode, message, retryAfterSeconds}` for a wait that doubles with each further failure: 1, 2, 4, 8, then 15 minutes. A refused attempt runs no lookup and no password check and doesn't lengthen the wait. A correct password after the wait signs in and clears the count; a count below the limit is forgotten 15 minutes after its first failure, a locked one 15 minutes after its wait ends. The username is counted as sent (NFKC, trimmed, lower case, 256 characters), whether or not an account has it, so the answer never tells which usernames exist.
  - The counts are in memory: they reset when Shutter restarts, and a second Shutter process would count on its own. At most 10,000 usernames are held; past that the oldest one that isn't locked goes first.
  - Nothing is counted per client address, on purpose (operator, 2026-12-21): wherever clients share an address (the Docker appliance, where every client arrives as the bridge gateway; an office behind one router; dev without nginx), a per-address count lets one person block everyone's sign-in. So guessing spread over many usernames is slowed only to 5 guesses per account per window, and anyone who knows a username can delay its sign-in by up to 15 minutes at a time.
  - `LoginThrottle` is exported from `AuthModule`: any other route that checks a password (the change-password route of #64) injects the same instance and calls `begin` / `recordSuccess` the same way.
- **An unknown or inactive user costs the same as a wrong password** (#138): `signIn` runs exactly one `verifyPassword` on every attempt it doesn't refuse, against `UsersService.dummyHash` (made at startup from random bytes, at `PASSWORD_HASH_ROUNDS`, the cost of real hashes) when there is no active user, and answers the same 401 "Invalid credentials". A username or password that isn't text is a failed attempt, not an error.
- **Sign-ins are logged** (`auth/login-log.ts`, #138): `Sign-in failed: username="…" address="…"` and `Sign-in refused, too many failed attempts: … retryAfterSeconds=N` as warnings, `Sign-in succeeded: …` as a log line; Nest's logger adds the time. The line builders take no password. The username is quoted, cut to 64 characters, with control characters and line breaks replaced by `?`.
  - The address is for the log only. Portal states it in `X-Client-Address`; Shutter takes that header only from a loopback caller and only when it is an IP address, else it logs the caller's own address (`auth/client-address.ts`, whose `isLoopbackAddress` `InternalServiceGuard` shares). On the appliance the logged address is Docker's gateway, not the client's.
- **Documentation**: Swagger UI available at http://localhost:3004/api/docs

## ENVIRONMENT & DEPLOYMENT
- **Port**: 3004 (configurable via SHUTTER_PORT)
- **Listens on**: `127.0.0.1`, unless `SHUTTER_BIND_HOST` or `BIND_HOST` names another address (`bindHostOf`, #95). Its internal routes accept only a loopback caller, so Shutter must run on the same host as Portal and Prism whatever the setting.
- **Environment Variables**: 
  - `SHUTTER_PORT`: Service port (default: 3004)
  - `DATABASE_URL`: PostgreSQL connection string
  - `JWT_SECRET`: Secret key for JWT token signing/verification (Shutter is the sole JWT signing authority — no other service holds this secret). Required outside development: at least 32 characters, e.g. `openssl rand -hex 32`
  - `ACCESS_TOKEN_TTL`: Access token lifetime (default: 15m)
  - `REFRESH_TOKEN_TTL`: Refresh token lifetime (default: 1h)
- **Database Requirements**: PostgreSQL for user accounts and API token storage
- **Service Dependencies**: None (foundational authentication service)
- **Docker Configuration**: Uses TypeORM with PostgreSQL connection and JWT configuration

## AI DEVELOPMENT CONTEXT
- **When to Modify**: Adding new authentication methods, authorization policies, or user management features
- **Related Files**: 
  - packages/portal/ (primary consumer for auth validation)
  - All services that require authentication (indirect dependency)
  - Frontend login/authentication components
- **Contract Integration**: No WebSocket contracts (REST-only service)
- **Architecture Notes**: 
  - Foundational security service - no dependencies on other business services
  - **Sole JWT signing authority** — only Shutter holds JWT_SECRET and mints tokens (ADR-022)
  - Portal delegates enriched JWT signing via POST /auth/mint-scoped-token
  - JWT-based authentication with Bearer token validation
  - API token system for programmatic access (recently added in RLC-78)
  - Guest authentication for setup/demo scenarios

## TROUBLESHOOTING
- **Service Won't Start**: Check PostgreSQL connection and JWT_SECRET configuration. "Shutter won't start: JWT_SECRET …" means the secret is missing, too short or a published one while NODE_ENV isn't development: set a generated one
- **Database Connection Issues**: Verify PostgreSQL is running and DATABASE_URL is correct
- **WebSocket Problems**: N/A (REST-only service)
- **Performance Issues**: Monitor JWT verification overhead and database query performance
- **Authentication Failures**: Check JWT token validity, user active status, and password hash comparison

---
*This documentation is optimized for AI development assistance. For API details, see [Swagger Documentation](http://localhost:3004/api/docs) when service is running*
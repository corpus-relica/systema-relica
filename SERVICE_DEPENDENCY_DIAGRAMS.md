# Service Dependency Diagrams - AI Development Guide

This document provides manually created dependency diagrams optimized for AI consumption, showing how services in the Systema Relica architecture interact with each other.

## Service Interaction Overview

```
Frontend/Client Applications
        │
        ▼ HTTP/WebSocket
┌─────────────────┐
│     Portal      │◄─── API Gateway & Auth Orchestration
│    (port 2204)  │     - Routes all external requests
└─────────┬───────┘     - Delegates auth to Shutter
          │             - Orchestrates service calls
          ▼
    ┌─────────────┐
    │   Shutter   │◄─── Authentication & Authorization
    │ (port 3004) │     - JWT token validation
    └─────────────┘     - User management
                        - API token management

Portal distributes requests to business services:
    │
    ├─── Archivist (port 3000) ◄─── Knowledge Graph & Data Persistence
    │    │                          - PostgreSQL, Redis
    │    │                          - Fact storage and retrieval
    │    │
    ├─── Clarity (port 3001) ◄───── Semantic Object Mapping
    │    │                          - OSM service layer
    │    │                          - Quintessential Model patterns
    │    │
    ├─── Aperture (port 3003) ◄──── Environment & Working Memory
    │    │                          - User environments
    │    │                          - Fact collections
    │    │
    ├─── Prism (port 3005) ◄─────── System Initialization
    │    │                          - Setup orchestration
    │    │                          - Health monitoring
    │    │
    └─── NOUS (port 3006) ◄──────── AI/ML Inference
         │                          - LangChain agents
         │                          - Semantic reasoning
```

## Data Flow Dependencies

```
┌─────────────────────────────────────────────────────────┐
│                    Data Layer                           │
├─────────────────────────────────┬───────────────────────┤
│           PostgreSQL            │        Redis          │
│   (Users/State/Knowledge Graph) │   (Cache/Sessions)    │
└─────────────────────────────────┴───────────────────────┘
         △                                   △
         │                                   │
    ┌────────────┐                     ┌─────────┐
    │  Shutter   │                     │Archivist│
    │  Aperture  │                     │ Cache   │
    │  Archivist │                     └─────────┘
    └────────────┘

Direct Database Access:
- Shutter → PostgreSQL (users, auth tokens)
- Aperture → PostgreSQL (environments, user data)
- Archivist → PostgreSQL + Redis (primary data layer, knowledge graph)

Indirect Database Access (via Archivist):
- Clarity → Archivist → PostgreSQL (semantic data)
- NOUS → Portal → Archivist/Aperture → Data stores (on-behalf-of, ADR-026)
- Prism → Multiple services → Data validation
```

## Service Communication Patterns

### WebSocket-First Architecture
```
All business services use WebSocket for inter-service communication:

Portal ←WebSocket→ Archivist
Portal ←WebSocket→ Clarity  
Portal ←WebSocket→ Aperture
Portal ←WebSocket→ Prism
Portal ←WebSocket→ NOUS

Business Service Interconnections:
Clarity ←WebSocket→ Archivist (semantic data access)
Prism ←WebSocket→ All Services (health checks)
```

**NOUS reads the graph only through Portal** (ADR-026, #988). Its direct sockets to
Archivist and Aperture were removed: those gateways have no authentication, so a
direct client asserts its own identity and collection scope. NOUS instead
authenticates a Portal WS session per user and calls Portal REST for reads,
carrying the asking user's credential, with scope re-resolved server-side.

```
NOUS ←WebSocket→ Portal  (session auth, environment event stream via env:<id>)
NOUS ──REST────→ Portal  (tool calls, Bearer <caller's JWT>)
```

Services may call NOUS's **stateless** AI utilities directly. Three are in use:
embeddings (#962), resolve's judge (#1309) and the placer (#1427):

```
Archivist ──WebSocket──→ NOUS  (nous.ai/embed: texts → unit-length vectors + model id)
Archivist ──WebSocket──→ NOUS  (nous.ai/judge: a mention + candidates' evidence cards → a verdict)
Archivist ──WebSocket──→ NOUS  (nous.ai/place: new concepts + the caller's 1146 spine → candidate parents)
```

None reads graph data or decides scope, so ADR-026's routing doesn't apply
(see its "Scope Clarification"): the judge gets cards, and the placer the
spine, that Archivist already read under the caller's collections; NOUS keeps
neither. They are Archivist's only calls to another service, on the one NOUS
socket `EmbeddingModule` holds, and all degrade (the judge: every verdict
`ambiguous`, the candidates still answered; the placer: every status
`review`, the search's kinds still answered). Embeddings
degrade like this: Archivist's `EmbeddingClient` never throws, answers
`unavailable` at once when NOUS isn't connected (no queueing), and after a
failure stops asking for 30 s before one probe, so search falls back to
trigram-only and NOUS is never flooded on reconnect.

Archivist stores what it embeds in `entity_embeddings` (#963): its backfill
(`embeddings:backfill`, run by Prism after a seed) waits while NOUS is
unavailable and gives up after 5 minutes, dropping the backfills queued
behind it (#76), so a stopped NOUS delays setup's embeddings step by
one wait (two when a backfill starts after the first gives up) but never
blocks setup or writes. After each write, Archivist
re-embeds the things it re-worded a moment later, off the write's path
(#964); with NOUS stopped those rows stay stale until the next backfill.

Search embeds the search term too (#965): `search:hybrid` asks NOUS for the
term's vector while it finds names, waits at most 0.8 s, and answers with
name matches only (saying so in `retrieval`) when NOUS is down, slow or
unconfigured. A repeated term is answered from Archivist's own cache.

### REST-Only Services
```
Shutter: REST-only authentication service
├── Portal → Shutter (HTTP): Auth validation
├── Prism → Shutter (HTTP, loopback): setup's first admin (#1382)
├── Portal → Shutter (HTTP, loopback, with the caller's JWT): API tokens and user settings (#6)
└── No WebSocket connections (foundational security layer)
```

## Service Dependency Hierarchy

### Layer 1: Foundation Services (No Dependencies)
```
┌─────────────────────────────────────────────────┐
│ Shutter (Authentication)                        │
│ - No service dependencies                       │
│ - Direct PostgreSQL access                      │
│ - Provides: JWT validation, user management     │
└─────────────────────────────────────────────────┘
```

### Layer 2: Data Layer (Minimal Dependencies)
```
┌─────────────────────────────────────────────────┐
│ Archivist (Knowledge Graph)                     │
│ - Optional: NOUS for embeddings (#962), degrades│
│   to trigram-only search without it             │
│ - Direct PostgreSQL + Redis access              │
│ - Provides: Data persistence, graph operations  │
└─────────────────────────────────────────────────┘
```

### Layer 3: Business Logic (Data Dependencies)
```
┌─────────────────────────────────────────────────┐
│ Aperture (Working Memory)                       │
│ - Depends on: Archivist (WebSocket)             │
│ - Direct PostgreSQL access                      │
│ - Provides: Environment management               │
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│ Clarity (Semantic Mapping)                      │
│ - Depends on: Archivist (WebSocket)             │
│ - No direct database access                     │
│ - Provides: OSM, semantic object access         │
└─────────────────────────────────────────────────┘
```

### Layer 4: AI & Orchestration (Multiple Dependencies)
```
┌─────────────────────────────────────────────────┐
│ NOUS (AI/ML)                                    │
│ - Graph access: via Portal ONLY (ADR-026, #988) │
│ - No direct database access                     │
│ - Stateless utilities (embed #962, judge #1309, │
│   place #1427) services call directly           │
│ - Reads as the requesting user, not as itself   │
│ - Provides: AI reasoning, semantic understanding│
└─────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────┐
│ Prism (System Orchestration)                    │
│ - Depends on: All other services (health checks)│
│ - Limited direct database access                │
│ - Provides: Setup flow, system monitoring       │
└─────────────────────────────────────────────────┘
```

### Layer 5: Gateway (All Dependencies)
```
┌─────────────────────────────────────────────────┐
│ Portal (API Gateway)                            │
│ - Depends on: All other services                │
│ - No direct database access                     │
│ - Provides: External API, request routing       │
└─────────────────────────────────────────────────┘
```

## Startup Sequence & Dependencies

```
Required Startup Order:
1. Databases (PostgreSQL, Redis)
2. Shutter (independent authentication)
3. Archivist (data layer foundation)
4. Aperture + Clarity (business logic, depend on Archivist)
5. NOUS (AI layer — starts BEFORE Portal, connects lazily)
6. Prism (orchestration, validates all services)
7. Portal (gateway, routes to all services)

Critical Path Dependencies:
- Portal cannot start without all downstream services
- NOUS depends on Portal but starts before it, so it opens no connection at
  boot: Portal sessions are established lazily, per user, on the first request
  carrying a credential (#988)
- Clarity is stateless but requires Archivist for all operations
- Prism performs health checks on all services during startup
```

## Failure Modes & Resilience

```
Single Service Failures:
- Shutter down → Authentication fails, Portal rejects requests
- Archivist down → Most operations fail (data layer dependency)
- Portal down → External access lost, internal services continue
- Clarity down → OSM operations fail, raw data access continues
- Aperture down → Environment operations fail, affects NOUS context
- NOUS down → AI features fail, manual operations continue; search loses
  meaning matches and answers by name only, without an error (#965); resolve
  answers every verdict `ambiguous`, with its candidates (#1309);
  suggest-supertype answers every status `review`, with the search's kinds (#1427)
- Prism down → Setup/health monitoring fails, services continue

Cascade Failure Patterns:
Archivist failure → Clarity + NOUS degraded → Portal returns errors
Portal failure → External access lost but services remain healthy
Shutter failure → Authentication fails → Portal rejects all requests
```

## WebSocket Contract Integration

```
Contract Definitions: packages/websocket-contracts/src/services/
├── archivist.ts → FactActions, QueryActions
├── clarity.ts → ClarityActions, ModelActions  
├── aperture.ts → ApertureActions, EnvironmentActions
├── prism.ts → PrismActions, SetupActions
├── nous.ts → NOUSActions, ChatActions
└── portal.ts → PortalUserActions

Message Flow Pattern:
Frontend → Portal → [Contract Action] → Target Service → Response → Portal → Frontend

Each service implements handlers for its contract actions:
- Archivist: FactsGateway handles FactActions
- Clarity: EventsGateway handles ClarityActions
- Aperture: ApertureGateway handles ApertureActions
- Prism: PrismWebSocketGateway handles PrismActions
- NOUS: NOUSSocketIOServer handles NOUSActions
- Portal: PortalGateway orchestrates all actions
```

## Development Implications

### Adding New Service
1. Add to Layer 3 or 4 (avoid new foundation dependencies)
2. Define WebSocket contracts in websocket-contracts package
3. Implement WebSocket client connections to required services
4. Add health checks to Prism service
5. Add routing logic to Portal service
6. Update this dependency diagram

### Modifying Existing Service
1. Check dependency layers - avoid creating circular dependencies
2. Update WebSocket contracts if API changes
3. Test cascade effects on dependent services
4. Update service AODF documentation
5. Verify health checks and monitoring continue to work

### Database Schema Changes
1. Coordinate with Archivist for changes to the facts table or its Redis caches (migrations in db/migrations/ are applied by hand)
2. Direct PostgreSQL access services: Shutter, Aperture
3. Test migration scripts against service startup sequence
4. Verify backup/restore procedures work with new schema

---
*This diagram set is optimized for AI development assistance and architectural understanding*
# Systema Relica Service Documentation Index

This document provides a central registry of all service documentation in the Systema Relica architecture, optimized for AI development assistance.

## Documentation Overview

All services follow the improved AODF (Architecture Oriented Documentation Format) designed for AI consumption with file:line references, mental models, and concrete development patterns.

## Service Documentation Registry

### Core Business Services

| Service       | AODF Documentation                                       | Port | Mental Model                       | Primary Dependencies     |
| ------------- | -------------------------------------------------------- | ---- | ---------------------------------- | ------------------------ |
| **Archivist** | [packages/archivist/AODF.md](packages/archivist/AODF.md) | 3000 | "The Librarian"                    | PostgreSQL, Redis |
| **Clarity2**  | [packages/clarity2/AODF.md](packages/clarity2/AODF.md)   | 3001 | "The Domains-First Semantic Layer" | Archivist                |
| **Aperture**  | [packages/aperture/AODF.md](packages/aperture/AODF.md)   | 3003 | "The Working Memory"               | Archivist, PostgreSQL    |
| **Portal**    | [packages/portal/AODF.md](packages/portal/AODF.md)       | 2204 | "The Gateway"                      | All services             |
| **Shutter**   | [packages/shutter/AODF.md](packages/shutter/AODF.md)     | 3004 | "The Gatekeeper"                   | PostgreSQL               |
| **Prism**     | [packages/prism/AODF.md](packages/prism/AODF.md)         | 3005 | "The System Initializer"           | All services             |
| **NOUS**      | [packages_py/nous/AODF.md](packages_py/nous/AODF.md)     | 3006 | "The Brain"                        | Archivist, Aperture      |

### Supporting Documentation

| Document | Purpose | Focus |
|----------|---------|--------|
| [SERVICE_DEPENDENCY_DIAGRAMS.md](SERVICE_DEPENDENCY_DIAGRAMS.md) | Service interaction patterns | Architecture understanding |
| [SERVICE_DOCUMENTATION_TEMPLATE.md](SERVICE_DOCUMENTATION_TEMPLATE.md) | AODF template for new services | Documentation standards |
| [packages/websocket-contracts/README.md](packages/websocket-contracts/README.md) | WebSocket API contracts | API integration |

## Quick Service Lookup

### By Communication Pattern
- **WebSocket-First Services**: Archivist, Clarity, Clarity2, Aperture, Portal, Prism, NOUS
- **REST-Only Services**: Shutter
- **Hybrid Services**: Portal (WebSocket internal, HTTP external)

### By Data Access Pattern
- **Direct Database Access**: Archivist (PostgreSQL/Redis), Shutter (PostgreSQL), Aperture (PostgreSQL)
- **Service-Mediated Access**: Clarity, Clarity2, NOUS, Prism
- **No Persistence**: Portal (stateless gateway)

### By Service Layer
1. **Foundation**: Shutter (auth)
2. **Data Layer**: Archivist (persistence)
3. **Business Logic**: Aperture (environments), Clarity (semantic mapping), Clarity2 (domains-first semantic)
4. **AI & Orchestration**: NOUS (reasoning), Prism (system management)
5. **Gateway**: Portal (external interface)

## Development Quick Start

### New Developer Onboarding
1. **Start Here**: Read [CLAUDE.md](CLAUDE.md) for architecture overview
2. **Service Patterns**: Review [SERVICE_DEPENDENCY_DIAGRAMS.md](SERVICE_DEPENDENCY_DIAGRAMS.md)
3. **Pick a Service**: Choose relevant service AODF documentation from table above
4. **API Integration**: Consult [websocket-contracts](packages/websocket-contracts/README.md) for API details

### Common Development Tasks

#### Adding New Features
```
1. Identify target service from mental models above
2. Read service AODF.md for development patterns
3. Check websocket-contracts for existing APIs
4. Follow code structure guidance in AODF docs
5. Update documentation when complete
```

#### Debugging Service Issues
```
1. Check service dependency layer in diagrams
2. Review troubleshooting section in service AODF.md
3. Verify WebSocket contract alignment
4. Check database connectivity patterns
5. Follow service-specific debugging tips
```

#### Understanding Data Flow
```
1. Start with SERVICE_DEPENDENCY_DIAGRAMS.md
2. Trace request path through service layers
3. Check individual service integration points
4. Verify WebSocket action mappings
5. Review error handling patterns
```

## WebSocket Contract Integration

All services implement handlers for actions defined in `packages/websocket-contracts/src/services/`:

| Service | Contract File | Key Actions |
|---------|---------------|-------------|
| Archivist | `archivist.ts` | FactActions.*, QueryActions.* |
| Clarity | `clarity.ts` | ClarityActions.*, ModelActions.* |
| Aperture | `aperture.ts` | ApertureActions.*, EnvironmentActions.* |
| Portal | `portal.ts` | PortalUserActions.* |
| Shutter | `shutter.ts` | AuthActions.* (REST endpoints) |
| Prism | `prism.ts` | PrismActions.*, SetupActions.* |
| NOUS | `nous.ts` | NOUSActions.*, ChatActions.* |

## Architecture Decision Records

Key architectural patterns documented across services:

### Service Responsibility Patterns
- **Single Responsibility**: Each service has clear domain boundaries
- **Data Ownership**: Services own their data and expose it via well-defined APIs
- **Stateless Design**: Business logic services are stateless where possible
- **Gateway Pattern**: Portal provides unified external interface

### Communication Patterns
- **Contract-First**: All inter-service communication uses shared contracts
- **WebSocket-Preferred**: Real-time communication and event streaming
- **Event-Driven**: Services broadcast state changes via WebSocket events
- **Request-Response**: Standard patterns for API calls

### Data Patterns
- **Graph-First**: Primary data model is the Gellish fact graph, stored in PostgreSQL (the `facts` table)
- **Caching Strategy**: Redis for performance-critical data access
- **User Isolation**: PostgreSQL for user-specific data and environments
- **Service Isolation**: No shared mutable state between services

## Maintenance Guidelines

### Documentation Updates
- **Service Changes**: Update relevant AODF.md when modifying service code
- **API Changes**: Update websocket-contracts and service AODF integration sections
- **New Services**: Create AODF.md using SERVICE_DOCUMENTATION_TEMPLATE.md
- **Architecture Changes**: Update SERVICE_DEPENDENCY_DIAGRAMS.md

### Quality Checks
- **File References**: Ensure file:line references in AODF docs remain accurate
- **Contract Alignment**: Verify WebSocket action mappings match implementations
- **Dependency Validation**: Check service dependency changes don't create cycles
- **Mental Model Consistency**: Maintain clear service identity across documentation

## Support Resources

### Development Commands
- **Build All**: `yarn build`
- **Type Check**: `yarn type-check`
- **Start Development**: `yarn start:dev`
- **Docker Environment**: `yarn docker:up`

### Common File Locations
- **Service Entry Points**: `packages/[service]/src/main.ts`
- **WebSocket Handlers**: `packages/[service]/src/websocket/`
- **Service Logic**: `packages/[service]/src/[domain]/`
- **Shared Contracts**: `packages/websocket-contracts/src/services/`

### Debugging Resources
- **Health Endpoints**: Check service-specific AODF.md for health check URLs
- **Log Patterns**: Each service AODF.md includes debugging guidance
- **Performance Monitoring**: Service-specific metrics in AODF troubleshooting sections
- **Error Patterns**: Common failure modes documented in dependency diagrams

---
*This index is optimized for AI development assistance. All referenced documentation follows the improved AODF format with file:line references and concrete development guidance.*
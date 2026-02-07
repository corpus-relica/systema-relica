# Systema Relica - Claude Development Guide

This document provides essential orientation for Claude development sessions. For detailed information, see the comprehensive documentation referenced throughout.

## Project Identity & Mission

Relica is semantic modeling platform that enables applications to maintain persistent, relationship-aware representations of complex information. Built on Gellish Ontological Modelling Language, it provides an extensible framework of semantic primitives for meaning expression and interpretation.

### Core Philosophy
- **Distributed but Coherent**: Microservices that feel like a unified system
- **Type-Safe by Default**: Contracts and schemas prevent runtime surprises  
- **Real-time First**: Live updates and collaborative features are core, not afterthoughts
- **AI-Augmented**: Intelligence woven throughout, not bolted on
- **Developer Experience**: Tools and patterns that make complex things simple

### GitHub Repository Details
- Organization/Repo Name: `corpus-relica/systema-relica`

## Architecture Overview

For comprehensive service architecture including dependency diagrams, data flow patterns, and service interaction details, see:
- @SERVICE_DEPENDENCY_DIAGRAMS.md - Complete architectural diagrams and service relationships
- @SERVICE_DOCUMENTATION_INDEX.md - Central registry of all service documentation

### Service Mental Models (Quick Reference)

| Service | Port | Mental Model | Core Responsibility |
|---------|------|--------------|-------------------|
| **Portal** | 2204 | "The Gateway" | API gateway & auth orchestration |
| **Archivist** | 3000 | "The Librarian" | Knowledge graph & data persistence |
| **Clarity** | 3001 | "The Semantic Layer" | Object Semantic Mapper |
| **Aperture** | 3003 | "The Working Memory" | Environment management |
| **Shutter** | 3004 | "The Gatekeeper" | Authentication & authorization |
| **Prism** | 3005 | "The System Initializer" | System setup & health monitoring |
| **NOUS** | 3006 | "The Brain" | AI/ML inference & reasoning |

### Technology Zones

**TypeScript Zone** (Primary): `/packages` - NestJS services, React frontend, shared contracts
**Python Zone** (AI Specialized): `/packages_py` - NOUS service with LangChain/LangGraph

## Development Patterns & Conventions

### Core Patterns

**🎯 Contract-First Communication**: All inter-service communication uses shared contracts from `@relica/websocket-contracts`. See @packages/websocket-contracts/README.md for API specifications.

**Service Ownership**: Each service owns its domain data and exposes it via well-defined APIs. No shared mutable state between services.

**Real-time Architecture**: WebSocket-first for internal communication, with real-time event broadcasting for state changes.

### Key Architectural Decisions

- **Data Flow**: `Frontend → Portal → [Service] → Database` with WebSocket updates to connected clients
- **Authentication Flow**: `Client → Portal → Shutter (validate) → [Business Service]`  
- **Error Handling**: Standardized error responses with graceful degradation
- **State Management**: Domain-specific state ownership with no cross-service state sharing

For detailed patterns, service-specific implementation details, and integration examples, see individual service documentation:
- @packages/[service]/AODF.md - Service-specific patterns and development guidance

## File Organization Conventions

### Package Structure Standards
- **TypeScript Services**: `packages/[service]/` - Standard NestJS structure with domain-driven organization
- **Shared Libraries**: `packages/websocket-contracts/` (API contracts), `packages/types/` (shared types), `packages/websocket-clients/` (service clients)
- **Frontend**: `packages/knowledge-integrator/` - React/Vite application with component-based architecture
- **Python Services**: `packages_py/[service]/` - Python-specific structure for AI/ML services

Each service follows consistent patterns for entry points (`src/main.ts`), domain organization, and WebSocket handlers. See @SERVICE_DOCUMENTATION_INDEX.md for service-specific file structure details.

## Development Workflow Patterns

### Standard Development Flow
1. **Define Contracts** → 2. **Implement Service Logic** → 3. **Update Frontend** → 4. **Test Integration**

### Common Tasks
- **Adding Features**: Start with WebSocket contracts, implement in target service, update frontend
- **New Services**: Follow existing patterns, define contracts, add to Portal routing
- **Debugging**: Check contracts, verify networking, validate data flow

For detailed workflows, debugging guides, and service-specific development patterns, see:
- @SERVICE_DEPENDENCY_DIAGRAMS.md - Service interaction patterns and debugging guidance
- @packages/[service]/AODF.md - Service-specific development and troubleshooting patterns

## 🛠️ Standard Development Commands

### Essential Daily Commands
```bash
yarn build                 # Build all packages (run first after git pull)
yarn type-check           # Type check all TypeScript (run before committing)
yarn lint                 # Lint and fix all packages
yarn test                 # Run all tests
yarn start:dev            # Start all services for development
yarn start:databases      # Start only databases
```

### Docker & Service Commands
```bash
yarn docker:up            # Start database containers (postgres, redis)
yarn docker:logs          # View logs from database containers
yarn docker:down          # Stop database containers

# Individual services (run locally, not in containers)
yarn workspace @relica/[service] start:dev
yarn workspace @relica/[service] build
yarn workspace @relica/[service] test
```

### Development Workflows
**Start Session**: `git pull` → `yarn build` → `yarn type-check` → `yarn start:dev`
**Before Commit**: `yarn build` → `yarn type-check` → `yarn lint` → `yarn test`

## Configuration & Environment

### Key Patterns
- **Environment Variables**: Central `.env` file, service-specific ports (`[SERVICE]_PORT`)
- **Docker Networking**: Database containers (postgres, redis) on shared network; services run locally
- **Database Access**: PostgreSQL (users/state), Neo4j (knowledge graph), Redis (caching)

### Security & Testing
- **Authentication**: Portal → Shutter → JWT validation flow
- **Testing Strategy**: Unit (isolated), Integration (service-to-service), Contract (schema validation), E2E (full workflows)

## Quick Decision Framework

| Need | Solution |
|------|----------|
| New API endpoint | Define WebSocket contract first |
| Real-time updates | WebSocket event emission |
| Relational data | PostgreSQL via Archivist |
| Graph data | Neo4j via Archivist |
| Caching | Redis with expiration strategies |
| Media/file processing | Route through Aperture |
| AI/ML inference | Route through NOUS |
| Authentication | Portal → Shutter flow |

## Troubleshooting Quick Reference

| Issue | First Check |
|-------|-------------|
| Service connectivity | Docker network configuration, contract alignment |
| WebSocket problems | Contract constants match, message schemas valid |
| Frontend not updating | WebSocket subscriptions, event emission |
| Database issues | Connection strings, container status, startup order |

For detailed troubleshooting, see service-specific AODF documentation.

## Future Claude: Start Here

1. **Read this document** - Get the mental model and key patterns
2. **Check `CLAUDE.local.md`** - Session-specific context  
3. **Consult documentation**: @SERVICE_DOCUMENTATION_INDEX.md for service details, @SERVICE_DEPENDENCY_DIAGRAMS.md for architecture
4. **Review contracts**: @packages/websocket-contracts/README.md for current APIs
5. **Check recent commits** - Understand recent changes

### Documentation Quick Access
- **Service Details**: @packages/[service]/AODF.md - Implementation patterns, troubleshooting, development context
- **Architecture**: @SERVICE_DEPENDENCY_DIAGRAMS.md - Service relationships, data flow, startup sequences  
- **Central Registry**: @SERVICE_DOCUMENTATION_INDEX.md - Complete service overview and quick lookup

**When in doubt**: Follow existing patterns, use shared contracts, consult service-specific AODF documentation. This codebase rewards consistency over creativity in architecture.

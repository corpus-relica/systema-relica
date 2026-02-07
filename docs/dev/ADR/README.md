# Architecture Decision Records (ADR)

This directory contains Architecture Decision Records (ADRs) for the Systema Relica project.

## What is an ADR?

An Architecture Decision Record captures an important architectural decision made along with its context and consequences. ADRs help us:

- Remember why we made certain decisions
- Avoid repeating failed experiments
- Onboard new team members with historical context
- Make better decisions by learning from the past

## ADR Format

Each ADR follows this structure:

1. **Title**: ADR-NNN: Short descriptive title
2. **Date**: When the decision was made
3. **Status**: Proposed, Accepted, Deprecated, Superseded
4. **Context**: What prompted this decision?
5. **Decision**: What we decided to do
6. **Consequences**: What happens as a result (positive and negative)
7. **Technical Analysis**: Deep dive into the details
8. **Lessons Learned**: What we discovered
9. **References**: Related documents, PRs, issues

## Current ADRs

| ADR | Title | Status | Date |
|-----|-------|--------|------|
| [001](001-websocket-json-over-binary-serialization.md) | WebSocket JSON Communication Over Binary Serialization | Accepted | 2025-07-01 |
| [002](002-pm2-unified-backend-over-microcontainer-architecture.md) | PM2 Unified Backend Over Microcontainer Architecture | Accepted | 2025-07-04 |
| [003](003-revert-to-individual-container-architecture.md) | Revert to Individual Container Architecture | Accepted | 2025-07-09 |
| [004](004-recursive-queryresult-structure-for-gel-or-operations.md) | Recursive QueryResult Structure for GEL OR Operations | Accepted | 2025-07-26 |
| [005](005-ohm-js-parser-over-custom-regex-implementation.md) | Ohm.js Parser Over Custom Regex Implementation for GEL | Accepted | 2025-07-26 |
| [006](006-functional-dependency-injection-for-ui-integrations.md) | Functional Dependency Injection for UI Integrations | Accepted | 2025-08-15 |
| [007](007-prismstore-for-reactive-state-management.md) | PrismStore for Reactive State Management | Accepted | 2025-09-01 |
| [008](008-portal-websocket-wrappers-architectural-necessity.md) | Portal WebSocket Wrappers Architectural Necessity | Accepted | 2025-10-12 |
| [009](009-workflow-engine-over-hierarchical-state-machines.md) | Workflow Engine Over Hierarchical State Machines | Accepted | 2025-11-20 |
| [010](010-clarity2-domains-first-architecture.md) | Clarity2 Domains-First Architecture | Accepted | 2025-01-13 |

## Creating a New ADR

1. Copy the template: `cp TEMPLATE.md NNN-descriptive-name.md`
2. Fill in all sections with relevant information
3. Include concrete data, performance metrics, and code examples
4. Reference related PRs, issues, and documentation
5. Update this README with the new ADR

## Why This Matters

> "Those who cannot remember the past are condemned to repeat it." - George Santayana

In our case: Those who don't document why binary serialization failed will try it again in 6 months!
# Systema Relica PROJECT_CONTEXT

## Systema Relica v1.0 - Current Status & Technical Scope

### Current Project Status
**Development Stage:** Prototype → MVP Transition
- Core platform architecture is stable after 3 major iterations
- 2+ years of active development, transitioning from solo to selective collaboration
- Technical foundation proven, now focusing on demonstrable value and feature completion
- Preparing for open-source release while maintaining strategic control

**Codebase Maturity:**
- Medium-large TypeScript monorepo with microservice architecture
- Well-defined module boundaries and communication contracts
- Service integration patterns established via socket-based communication
- Testing framework present but underutilized (velocity-focused development)
- Code standards/linting not fully established (acknowledged improvement area)

### Technical Foundation
**Stack:**
- TypeScript (full-stack), NestJS backend, Vite/React/React-Admin frontend
- PostgreSQL (Gellish facts and operational data), Redis (taxonomy caches)
- Docker Compose deployment, Yarn build system, Jest testing framework

**Architecture:**
- Microservice monorepo with clear module boundaries
- Fact-centric schema: one `facts` row per fact (left object, relation, right object); relations are entities too
- Socket-based inter-module communication with shared contract packages

**Core Modules:**
- **Archivist**: Low-level graph data access
- **Clarity**: Semantic object mapping (Quintessential Model implementation)
- **Aperture**: User-specific semantic environments
- **Portal**: Unified API boundary with authentication
- **NOUS**: AI-assisted knowledge exploration and modeling
- **Prism**, **Shutter**, **Viewfinder**: Support modules

### Current Technical Aspirations
**Immediate Development Horizon (V1.0 Completion):**
1. **Knowledge Modeling Tools**: Enhanced frontend/backend facilities for semantic modeling
2. **Data Ingestion Pipeline**: HSM + Agent-based guided modeling workflows
3. **AI Integration**: NOUS improvements for graph understanding and traversal
4. **Quintessential Model**: Extension and refinement of semantic abstraction layer
5. **Unstructured Data Processing**: Using quintessential model as ingestion filter
6. **Documentation & Access**: End-user paradigms and developer onboarding

**Development Philosophy:**
- **Strictly Incremental**: Next logical steps over comprehensive overhauls
- **Velocity with Technical Soundness**: Feature development over testing completionism
- **Practical Over Perfect**: Working solutions over theoretical best practices
- **Modular Then Integrate**: Isolated module development followed by explicit integration

### Technical Scope Boundaries
**In Scope (Encouraged):**
- Feature implementation and capability expansion
- Incremental code quality improvements
- Module integration and communication patterns
- Clarity layer and quintessential model enhancements
- Documentation for public-facing functionality
- AI integration and semantic modeling improvements

**Out of Scope (Defer or Avoid):**
- Comprehensive architectural refactoring
- Performance optimization (V1.0 focuses on capability, V2.0 on optimization)
- Complete testing coverage (incremental improvement acceptable)
- Language migration (TS→Rust is V2.0+ consideration)
- Perfect-world solutions that significantly delay shipping

### Current Challenges & Priorities
**Technical Debt:**
- Testing integration into development workflow
- Code linting and standards establishment
- Documentation gaps for contributor onboarding

**Feature Priorities:**
- Demonstrating semantic modeling value through concrete applications
- AI-assisted knowledge exploration and graph manipulation
- Data ingestion from unstructured sources
- User experience refinement for complex semantic operations

**Strategic Focus:**
- Building compelling demonstration of platform capabilities
- Preparing codebase for selective open-source collaboration
- Establishing foundation for application development on platform
- Balancing innovation velocity with collaborative accessibility

### Development Context
**Workflow:**
- Git flow with feature branches, dev integration, main snapshots
- No formal release process (development snapshots)
- Single developer transitioning to selective team collaboration
- Significant productivity leverage through AI-assisted development

**Quality Standards:**
- Functional correctness prioritized over comprehensive testing
- Architectural consistency with established patterns
- Incremental improvement over perfect implementation
- Documentation that serves practical contributor needs

**Collaboration Model:**
- Open-source core for ecosystem development
- Strategic control maintained through selective co-maintainer model
- Focus on attracting adoption while competing on platform applications

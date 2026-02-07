# Clarity2 Module Structure

## Overview
The Clarity2 service follows a **domains-first architecture** that organizes code by business domains rather than technical layers. This provides better cohesion, clearer boundaries, and improved scalability.

## Module Organization

### Core Architecture Layers

#### 1. **foundation/** - Core Infrastructure & Primitives
- **Purpose**: Provides fundamental building blocks and services
- **Structure**:
  - `core/` - Essential services (Archivist, Entity, WebSocket clients)
  - `primitives/` - Base semantic primitives
    - `relational/` - Binary facts, classifications
    - `instancing/` - Collections, dates
- **Dependencies**: External services only (Archivist, Portal)

#### 2. **domains/** - Business Domain Modules
- **Purpose**: Domain-specific logic organized by semantic entity types
- **Structure**: Each domain follows the same pattern:
  ```
  domains/
  ├── physical-object/
  │   ├── shared/           # Constants, types, validators
  │   ├── definition/       # Reader & Writer services
  │   ├── knowledge/        # (Future) Knowledge-level operations
  │   └── requirements/     # (Future) Requirements-level operations
  ├── aspect/
  ├── role/
  ├── relation/
  └── occurrence/
  ```
- **Key Pattern**: Separation of read (Reader) and write (Writer) operations
- **Dependencies**: Foundation layer, temporal primitives

#### 3. **orchestration/** - High-Level Coordination
- **Purpose**: Orchestrates operations across multiple domains
- **Main Service**: `FactOrchestrationService` - Coordinates fact generation
- **Pattern**: Uses strategy pattern with domain Writers as generators
- **Dependencies**: All domain modules, validation, model-retrieval

#### 4. **model-retrieval/** - Unified Read Interface
- **Purpose**: Provides single entry point for model retrieval
- **Main Service**: `ModelRetrievalService` - Routes to domain Readers
- **Pattern**: Facade over domain-specific Readers
- **Dependencies**: All domain Readers, foundation services

### Supporting Modules

#### **validation/** - Model Validation
- **Purpose**: Cross-cutting validation and type detection
- **Services**:
  - `ModelValidationService` - Business rule validation
  - `ModelTypeDetectorService` - Model type identification
- **Dependencies**: None (pure functions)

#### **temporal/** - Time Operations
- **Purpose**: Temporal entity handling (point/period-in-time)
- **Services**: `TemporalGenerationService`, `TimeModelService`
- **Note**: Temporal primitives are foundation-level, not domains

#### **simple-models/** - Basic Model Generators
- **Purpose**: Groups simple fact generators for basic patterns
- **Exports**: Writers from foundation primitives and simple domains
- **Phase**: Part of Phase 3 migration

## Benefits of Domains-First Architecture

1. **Domain Cohesion**: All logic for a domain lives together
2. **Clear Boundaries**: Each domain has explicit interfaces (Reader/Writer)
3. **Scalability**: New domains can be added without affecting existing ones
4. **Testability**: Domain isolation makes testing straightforward
5. **Maintainability**: Changes to a domain are localized
6. **Knowledge Orders**: Ready for future knowledge/requirements levels

## Import Patterns

```typescript
// Domain imports
import { PhysicalObjectReader } from './domains/physical-object/definition/physical-object.reader';
import { AspectWriter } from './domains/aspect/definition/aspect.writer';

// Foundation imports
import { ArchivistService } from './foundation/core/archivist/archivist.service';
import { BinaryFactWriter } from './foundation/primitives/relational/binary-fact/binary-fact.writer';

// Module imports
import { DomainsModule } from './domains/domains.module';
import { FoundationModule } from './foundation/foundation.module';
import { OrchestrationModule } from './orchestration/orchestration.module';
```

## Migration Status (RLC-205 Phase 2)

### ✅ Completed Migrations
- Physical Object domain → `domains/physical-object/`
- Aspect domain → `domains/aspect/`
- Role domain → `domains/role/`
- Relation domain → `domains/relation/`
- Occurrence domain → `domains/occurrence/`

### Service Renames
- `*RetrievalService` → `*Reader` (read operations)
- `*GenerationService` → `*Writer` (write operations)

### Architectural Patterns Established
- Shared utilities extracted to `shared/` subdirectories
- Reader/Writer separation enforced
- Domain modules properly wired in DomainsModule
- All imports updated throughout codebase

## Future Phases

### Phase 3: Simple Models Migration
- Migrate remaining simple models to foundation primitives
- Complete simple-models module integration

### Phase 4: Complex Models
- Implement full fact generation for complex domains
- Add knowledge-level operations
- Add requirements-level operations

### Phase 5: WebSocket Integration
- Update WebSocket handlers to use new architecture
- Implement real-time model updates
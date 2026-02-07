# Core Module

## Purpose

The CoreModule manages services with complex circular dependencies that cannot be easily decoupled. This module exists specifically to handle the intricate interdependencies between core services that would otherwise cause dependency injection issues if separated into individual modules.

## Why This Module Exists

During the RLC-252 epic (PostgreSQL migration), we attempted to split CoreModule into individual service modules for better organization. However, we discovered that these services have circular dependencies that require centralized management:

- **CacheService** depends on **LinearizationService** (uses `forwardRef`)
- **GellishBaseService** depends on **CacheService** (uses `forwardRef`)
- These services are used throughout the codebase by multiple other modules

## Services Managed

### CacheService (`cache/cache.service.ts`)
- Manages Redis caching operations
- Depends on LinearizationService for lineage calculations
- Used by: GellishBaseService, FactService, KindService, QueryService, SearchService, and others

### GellishBaseService (`gellish-base/gellish-base.service.ts`)
- Core Gellish ontology operations
- Depends on CacheService for performance optimization
- Used by: FactService, QueryService, EntityHandlers, and others

### LinearizationService (`linearization/linearization.service.ts`)
- Handles C3 linearization for inheritance hierarchies
- Part of PostgreSQL migration from Neo4j
- Used by: CacheService, KindService

### SubmissionService (`submission/submission.service.ts`)
- Handles fact submission logic
- Depends on CacheService and GellishBaseService
- Used by: SubmissionHandlers, EntityHandlers

### ConceptService (`concept/concept.service.ts`)
- Manages entity deletion and concept operations
- Depends on CacheService and GellishBaseService
- Used by: FactService, ConceptHandlers

## Circular Dependency Management

The circular dependencies are managed using NestJS's `forwardRef()` function:

```typescript
// In cache.service.ts
constructor(
  @InjectRedis() private readonly redisClient: Redis,
  @Inject(forwardRef(() => LinearizationService))
  private readonly linearizationService: LinearizationService,
) {}

// In gellish-base.service.ts
constructor(
  private readonly graphService: GraphService,
  @Inject(forwardRef(() => CacheService))
  private readonly cacheService: CacheService,
) {}
```

## Usage

Import CoreModule in any module that needs access to these core services:

```typescript
import { CoreModule } from '../core/core.module';

@Module({
  imports: [CoreModule, /* other modules */],
  // ...
})
export class YourModule {}
```

## Important Notes

1. **Do not attempt to split this module** without first resolving the circular dependencies
2. **All services in this module are tightly coupled** by design due to their interdependencies
3. **Changes to any service** in this module may affect others due to the circular relationships
4. **The module serves as a "plug"** for what would otherwise be a complex web of circular module dependencies

## Future Considerations

If refactoring is desired in the future:
1. Consider breaking the circular dependencies at the service level first
2. Evaluate if some operations can be moved to separate, independent services
3. Consider using events or message passing instead of direct dependencies
4. Only after resolving circular dependencies should these services be moved to individual modules

## History

- **Initial State**: All services bundled in CoreModule to manage circular dependencies
- **RLC-252 Attempt**: Tried to split into individual modules (CacheModule, GellishBaseModule, etc.)
- **Issue Discovered**: NestJS dependency injection failed due to unmanaged circular dependencies
- **Resolution**: Kept CoreModule as a centralized manager for these interdependent services
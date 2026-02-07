# Clarity2 Cleanup Plan

## Current State
After Phase 3 (Orchestration Layer), we have duplicated functionality:
- Old services still referenced by gateway and tests
- New orchestration services ready but not fully integrated

## Directories Analysis

### Can Be Removed (After Gateway Update)
1. **`src/model-retrieval/`** 
   - Functionality moved to: `orchestration/definition/readers/model.reader.ts`
   - Blockers: EventsGateway still uses ModelRetrievalService

2. **`src/validation/`**
   - Functionality moved to: `orchestration/definition/validation/`
   - Blockers: FactOrchestrationService, tests still reference old services

3. **`src/simple-models/`**
   - Can be removed if not actively used
   - Only contains tests, no actual implementation
   - Blockers: OrchestrationModule imports it

### Should Be Kept (For Now)
1. **`src/temporal/`**
   - Still needed by FactWriter (TemporalGenerationService)
   - Should be refactored to primitives in future phase

2. **`src/entity/`**
   - The old module can be removed from app.module.ts
   - BUT keep `foundation/core/entity/` - it's widely used

## Recommended Cleanup Steps

### Phase 1: Update Gateway (Next PR)
```typescript
// In events.gateway.ts, replace:
constructor(
  private readonly modelRetrievalService: ModelRetrievalService,
  // ...
)

// With:
constructor(
  private readonly modelReader: ModelReader,
  // ...
)
```

### Phase 2: Remove Old Modules from app.module.ts
```typescript
// Remove these imports:
- import { ModelRetrievalModule } from './model-retrieval/model-retrieval.module';
- import { ValidationModule } from './validation/validation.module';
- import { EntityModule } from './entity/entity.module';
```

### Phase 3: Delete Directories
```bash
rm -rf packages/clarity2/src/model-retrieval
rm -rf packages/clarity2/src/validation
rm -rf packages/clarity2/src/simple-models
rm -rf packages/clarity2/src/entity  # The old one, not foundation/core/entity
```

### Phase 4: Update Tests
- Update all test files to use new orchestration services
- Remove references to old services

## Benefits of Cleanup
- Removes ~1000 lines of duplicate code
- Clearer architecture
- Single source of truth for orchestration
- Easier maintenance

## Risks
- Gateway functionality might break if not updated correctly
- Tests need comprehensive updates
- Some edge cases might depend on old services

## Recommendation
Do this cleanup in a separate PR after the current orchestration PR is merged.
This allows for focused testing and easier rollback if issues arise.
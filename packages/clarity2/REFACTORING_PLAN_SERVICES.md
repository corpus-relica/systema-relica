# Clarity2 Services Refactoring Plan

## Current Problems

1. **Naming Confusion**: 
   - `semantic-model.service.ts` - Retrieves/synthesizes models FROM facts (read operations)
   - `modelling.service.ts` - Creates facts FROM models (write operations)
   - Names are too similar and don't clearly express their purposes

2. **Mixed Concerns in ModellingService**:
   - Model type detection logic
   - Validation logic for multiple model types
   - Fact generation for temporal entities
   - Fact generation stubs for other entity types
   - Preview vs creation orchestration
   - Too many responsibilities in one service

3. **Inconsistent Patterns**:
   - Temporal entity logic is fully implemented
   - Other entity types just have stubs
   - Validation methods scattered throughout

## Proposed New Structure

### 1. Rename Core Services for Clarity

```
semantic-model.service.ts → model-retrieval.service.ts
modelling.service.ts      → fact-generation.service.ts
```

**Rationale**: Makes the read vs write distinction crystal clear

### 2. Extract Model Type Detection

**New File**: `model-type-detector.service.ts`
```typescript
@Injectable()
export class ModelTypeDetectorService {
  detectModelType(model: any): ModelType
  detectTemporalType(model: any): TemporalType | null
  detectNatureCategory(model: any): NatureCategoryType | null
}
```

**Rationale**: Single responsibility for type detection, reusable across services

### 3. Extract Validation into Dedicated Service

**New File**: `model-validation.service.ts`
```typescript
@Injectable()
export class ModelValidationService {
  validateModel(model: any, options: ValidationOptions): ValidationResult
  validateTemporalEntity(model: any, options: ValidationOptions): ValidationResult
  validatePhysicalObject(model: any, options: ValidationOptions): ValidationResult
  validateAspect(model: any, options: ValidationOptions): ValidationResult
  // ... other entity types
}
```

**Rationale**: Centralized validation logic, easier to test and maintain

### 4. Create Fact Generator Strategy Pattern

**Base Interface**: `fact-generators/fact-generator.interface.ts`
```typescript
interface FactGenerator {
  canHandle(modelType: string): boolean
  generateFacts(model: any, options: FactGenerationOptions): Promise<Fact[]>
  validateModel(model: any, options: ValidationOptions): ValidationResult
}
```

**Implementations**:
- `fact-generators/temporal-entity.generator.ts` (extract current implementation)
- `fact-generators/physical-object.generator.ts` (future)
- `fact-generators/aspect.generator.ts` (future)
- `fact-generators/role.generator.ts` (future)
- `fact-generators/relation.generator.ts` (future)
- `fact-generators/occurrence.generator.ts` (future)

**Rationale**: Each generator is self-contained with its own validation and fact generation logic

### 5. Refactor Main Fact Generation Service

**Refactored**: `fact-generation.service.ts`
```typescript
@Injectable()
export class FactGenerationService {
  constructor(
    private readonly typeDetector: ModelTypeDetectorService,
    private readonly validator: ModelValidationService,
    private readonly generators: FactGenerator[], // Injected array
    private readonly archivistService: ArchivistService
  ) {}

  async previewModel(model: any): Promise<ModelPreview>
  async createModel(model: any, options: CreateOptions): Promise<ModelCreationResult>
  
  private findGenerator(modelType: string): FactGenerator
}
```

**Rationale**: Orchestrator pattern, delegates to appropriate generator

### 6. Constants and Types Organization

**New File**: `types/fact-generation.types.ts`
```typescript
// Move all interfaces here
export interface Fact { ... }
export interface ValidationResult { ... }
export interface FactGenerationOptions { ... }
export interface ModelPreview { ... }
export interface ModelCreationResult { ... }
```

**New File**: `constants/temporal-entities.constants.ts`
```typescript
// Move TEMPORAL_ENTITY_CONSTANTS here
export const TEMPORAL_ENTITY_CONSTANTS = { ... }
```

**Rationale**: Better organization, reusability, and maintainability

## Migration Steps

### Phase 1: Prepare New Structure (Non-Breaking)
1. Create new type/constant files
2. Create ModelTypeDetectorService (extract logic from ModellingService)
3. Create ModelValidationService (extract validation logic)
4. Create fact-generator interface and temporal-entity generator

### Phase 2: Refactor Services (Breaking Changes)
5. Rename SemanticModelService → ModelRetrievalService
6. Refactor ModellingService → FactGenerationService
7. Update all imports in EventsGateway and tests
8. Update dependency injection in module

### Phase 3: Cleanup
9. Remove duplicate code
10. Update tests to use new structure
11. Update documentation

## Benefits of New Structure

1. **Clear Separation of Concerns**:
   - Type detection: ModelTypeDetectorService
   - Validation: ModelValidationService
   - Fact generation: Individual generators
   - Orchestration: FactGenerationService
   - Model retrieval: ModelRetrievalService

2. **Better Testability**:
   - Each service has single responsibility
   - Generators can be tested in isolation
   - Validation logic is centralized

3. **Extensibility**:
   - New entity types just need new generator implementation
   - Validation rules are centralized and reusable
   - Type detection is centralized

4. **Clarity**:
   - Service names clearly express their purpose
   - Read vs Write operations are obvious
   - File organization matches mental model

## Implementation Priority

1. **Immediate** (Do now):
   - Extract constants and types
   - Create ModelTypeDetectorService
   - Create ModelValidationService

2. **Next Sprint**:
   - Create fact generator pattern
   - Extract temporal entity generator
   - Refactor main services

## Testing Strategy

1. **Unit Tests**:
   - Test each service in isolation
   - Mock dependencies
   - Focus on single responsibility

2. **Integration Tests**:
   - Test fact generation pipeline end-to-end
   - Test model retrieval pipeline
   - Verify WebSocket handlers still work

3. **Migration Tests**:
   - Ensure old and new implementations produce same results
   - Performance comparisons
   - Memory usage analysis

## Success Metrics

- ✅ Each service has single, clear responsibility
- ✅ Service names clearly indicate read vs write operations
- ✅ New entity types can be added without modifying core services
- ✅ Test coverage remains at 100% or improves
- ✅ Performance characteristics remain same or improve
- ✅ Developer confusion about which service does what is eliminated

## Next Steps

1. Review and approve this plan
2. Create Linear tickets for each phase
3. Begin Phase 1 implementation
4. Schedule code review after Phase 1
5. Continue with Phase 2 after review

---

**Note**: This refactoring maintains all existing functionality while dramatically improving code organization and maintainability. The temporal entity implementation remains intact and serves as the template for future entity type implementations.

# ADR-012: Centralized Zod-Based Quintessential Model Schemas

**Date**: 2025-08-16  
**Status**: Accepted — amended by #1247 (2026-10-04): the schemas describe READS only, what Clarity2's readers return from `get_model`. Write input is the modelling form payloads (`MODELLING_PAYLOAD_SCHEMAS`, #1106), and no validator checks a model against these schemas any more. Clarity2's reader specs check every model against them strictly (`expectReadModel`).  
**Context**: Need for runtime validation and single source of truth for semantic models  
**Decision**: Adopt Zod schemas in @relica/types as the canonical representation of the Quintessential Model

## Context

The Systema Relica platform implements the Gellish Ontological Modelling Language through its Quintessential Model - a comprehensive semantic framework defining entities, relationships, and their behaviors. This model forms the foundation for all data representation and validation across the platform.

Previously, the Quintessential Model was represented through:
- TypeScript interfaces scattered across multiple services (primarily in `clarity2/src/types/semantic-models.ts`)
- Manual validation logic duplicated in each domain validator
- No runtime type checking beyond what developers manually implemented
- Inconsistent validation between frontend and backend
- No single source of truth for model structure

This fragmentation led to:
- **Type drift**: Different services gradually diverged in their understanding of model shapes
- **Validation gaps**: Runtime data could violate type constraints without detection
- **Maintenance burden**: Changes required updates in multiple locations
- **Poor error messages**: Manual validation produced inconsistent error reporting
- **Frontend/backend mismatch**: Different validation logic on client and server

## Decision

We have committed to representing the Quintessential Model using Zod schemas, centralized in the `@relica/types` package, serving as the single source of truth for:
1. Type definitions (via Zod's type inference)
2. Runtime validation
3. Schema composition and extension
4. Error message generation
5. Cross-platform consistency

The migration was completed in four phases:
- **Phase 1**: Created @relica/types with Zod schemas alongside existing interfaces (non-breaking)
- **Phase 2**: Migrated Occurrence domain as proof of concept
- **Phase 3**: Migrated remaining domains (Physical Object, Aspect, Relation, Role)
- **Phase 4**: Frontend integration (future work)

## Consequences

### Positive

1. **Single Source of Truth**: One schema generates both TypeScript types and runtime validators
2. **Runtime Safety**: Data is validated at system boundaries, catching errors that TypeScript alone would miss
3. **Better Developer Experience**: Zod's error messages are detailed and actionable
4. **Composability**: Complex schemas built from simple ones using Zod's combinators
5. **Frontend/Backend Parity**: Same validation logic runs on both client and server
6. **Reduced Code**: Eliminated hundreds of lines of manual validation logic
7. **Type Inference**: No need to maintain separate interfaces - types are inferred from schemas
8. **Documentation**: Schemas serve as executable documentation of data contracts

### Negative

1. **Runtime Overhead**: Zod validation has a performance cost (mitigated by selective validation)
2. **Bundle Size**: Zod adds ~12KB gzipped to frontend bundles
3. **Learning Curve**: Developers must understand Zod's API and patterns
4. **Migration Complexity**: Required careful refactoring to avoid breaking changes
5. **UI/Domain Model Divergence**: UI form models don't always match semantic models, requiring local interfaces

## Technical Analysis

### Schema Architecture

The Quintessential Model is organized hierarchically:

```typescript
// Base entity schemas form the foundation
export const EntityBaseSchema = z.object({
  uid: z.number(),
  name: z.string(),
  nature: EntityNatureSchema,
  category: EntityCategorySchema,
});

// Domain schemas extend the base
export const KindOfPhysicalObjectSchema = KindOfEntitySchema.extend({
  category: z.literal('physical-object'),
  definitive_kinds_of_aspects: z.array(
    z.union([z.number(), z.lazy(() => KindOfAspectSchema)])
  ).optional(),
  // ... additional properties
});

// Union schemas represent model variants
export const PhysicalObjectModelSchema = z.union([
  KindOfPhysicalObjectSchema,
  IndividualPhysicalObjectSchema
]);

// Types are inferred, not declared
export type PhysicalObjectModel = z.infer<typeof PhysicalObjectModelSchema>;
```

### Validation Pattern

All domain validators now follow a consistent pattern:

```typescript
@Injectable()
export class PhysicalObjectValidator {
  validateModel(model: unknown): ValidationResult {
    const result = PhysicalObjectModelSchema.safeParse(model);
    
    if (result.success) {
      return {
        valid: true,
        errors: [],
        warnings: [],
        missingFields: [],
        suggestions: this.generateSuggestions()
      };
    }
    
    return this.processZodResult(result.error);
  }

  private processZodResult(error: ZodError): ValidationResult {
    const errors: string[] = [];
    const missingFields: string[] = [];
    
    error.issues.forEach(issue => {
      const path = issue.path.join('.');
      
      if (issue.code === 'invalid_type') {
        const received = typeof (issue as any).received !== 'undefined' 
          ? (issue as any).received 
          : 'undefined';
          
        if (received === 'undefined') {
          missingFields.push(path || 'unknown field');
          errors.push(`${path || 'Field'} is required`);
        } else {
          errors.push(`${path || 'Field'}: ${issue.message}`);
        }
      } else if (issue.code === 'invalid_union') {
        errors.push(`${path || 'Model'} does not match any expected type`);
      } else {
        errors.push(`${path || 'Field'}: ${issue.message}`);
      }
    });
    
    return { valid: false, errors, warnings: [], missingFields, suggestions: [] };
  }
}
```

### UI/Domain Model Separation

A key discovery during migration: UI form models often don't match semantic models. Solution:

```typescript
// Core semantic types from @relica/types
export { 
  KindOfPhysicalObject,
  IndividualPhysicalObject
} from '@relica/types';

// UI form models stay local
export interface PhysicalObjectModel {
  uid: number | string;
  preferredName: string;
  definition: string;
  supertype?: {
    lh_object_uid: number | string;
    lh_object_name: string;
  };
  intrinsicAspects?: IntrinsicAspect[];
  // ... form-specific fields
}
```

### Performance Data

| Metric | Manual Validation | Zod Validation | Change |
|--------|------------------|----------------|--------|
| Lines of validation code | ~500 | ~150 | -70% |
| Average validation time | 0.8ms | 1.2ms | +50% |
| Error message quality | Variable | Consistent | ✓ |
| Type safety | Compile-time | Runtime + Compile | ✓ |

## Alternatives Considered

### Option 1: JSON Schema
- **Pros**: Language agnostic, widespread tooling support
- **Cons**: Poor TypeScript integration, verbose syntax, no composability
- **Why rejected**: Zod provides better DX and TypeScript integration

### Option 2: io-ts
- **Pros**: Functional programming approach, good TypeScript integration
- **Cons**: Steeper learning curve, less intuitive API
- **Why rejected**: Zod's API is more approachable for the team

### Option 3: Manual Validation (Status Quo)
- **Pros**: Full control, no dependencies
- **Cons**: Error-prone, duplicated logic, poor maintainability
- **Why rejected**: Maintenance burden outweighed control benefits

## Lessons Learned

1. **UI models ≠ Domain models**: Form representations often include helper fields and different structures than pure semantic models
2. **Phased migration works**: Breaking the migration into phases allowed continuous delivery while managing risk
3. **Type inference is powerful**: Deriving types from schemas eliminates entire categories of bugs
4. **Validation at boundaries**: Not every function needs validation - focus on system entry points
5. **Error transformation matters**: Raw Zod errors need transformation for user-friendly messages

## Future Considerations

- **Performance optimization**: Consider caching parsed schemas for hot paths
- **Schema versioning**: As the Quintessential Model evolves, we'll need migration strategies
- **Schema documentation**: Generate API documentation from Zod schemas
- **Frontend validation**: Complete Phase 4 to bring same validation to UI
- **Schema registry**: Consider runtime schema discovery for plugin architecture
- **Gradual typing**: Use Zod's `.passthrough()` for incremental migration of complex types

## References

- [RLC-216: Epic - Migrate semantic-models to @relica/types](https://linear.app/systema-relica/issue/RLC-216)
- [PR #331: Phase 1 - Create @relica/types](https://github.com/corpus-relica/systema-relica/pull/331)
- [PR #332: Phase 2 - Migrate Occurrence domain](https://github.com/corpus-relica/systema-relica/pull/332)
- [Zod Documentation](https://zod.dev)
- [Gellish Ontological Modelling Language](http://gellish.net)

## Decision

We commit to Zod schemas in @relica/types as the canonical representation of the Quintessential Model, providing a single source of truth for type definitions, validation, and schema documentation across the Systema Relica platform. All new semantic model definitions must be created as Zod schemas, and existing models will be migrated as part of ongoing maintenance.
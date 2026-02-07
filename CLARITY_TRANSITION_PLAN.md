# Clarity Service Fresh Implementation Plan: Clojure to TypeScript/NestJS

## Executive Summary

This document outlines a comprehensive plan to create a new TypeScript/NestJS implementation (`packages/clarity2`) based on the proven Clojure-based Clarity service (`packages_clj/clarity`). This is a **fresh implementation** that ignores the existing TypeScript Clarity service entirely, as it does not meet the requirements. The new service will preserve core semantic modeling functionality while aligning with established TypeScript architecture patterns used throughout the Systema Relica ecosystem.

## Source Analysis

### Clojure Clarity Service Architecture (Reference Implementation)

**Core Components:**
- **Entry Point**: `src/io/relica/clarity/core.clj` - Main application bootstrap
- **WebSocket Layer**: `src/io/relica/clarity/io/ws_handlers.clj` - WebSocket message handling  
- **Service Layer**: `src/io/relica/clarity/services/` - Semantic model business logic
- **Specs Layer**: `src/io/relica/clarity/specs/` - Clojure.spec data validation
- **Data Access**: `src/io/relica/clarity/io/archivist_api.clj` - Archivist service integration

**Key Functional Areas:**
1. **Semantic Model Operations**: Retrieve and transform entities into semantic models
2. **Entity Type Classification**: Route by entity nature (kind/individual) and category  
3. **Specialized Model Services**: Physical objects, aspects, roles, relations, occurrences
4. **WebSocket Communication**: Real-time semantic model delivery
5. **Data Transformation**: Raw Gellish facts → structured semantic models

### Existing TypeScript Clarity Service

**Current Implementation Status:**
- **Path**: `packages/clarity/` - **TO BE IGNORED**
- **Assessment**: Inadequate implementation that does not meet requirements
- **Action**: Create entirely new service from scratch based on Clojure reference

## Fresh Implementation Strategy

### Phase 1: Foundation Setup (Week 1)

#### 1.1 Project Structure Creation
```
packages/
├── clarity/          # Existing inadequate implementation (to be ignored)
└── clarity2/         # Fresh TypeScript implementation based on Clojure
    ├── src/
    │   ├── main.ts                    # NestJS bootstrap
    │   ├── app.module.ts              # Root module
    │   ├── websocket/                 # WebSocket gateway
    │   │   └── events.gateway.ts      # Message handlers
    │   ├── services/                  # Business logic layer
    │   │   ├── semantic-model.service.ts
    │   │   ├── entity-model.service.ts
    │   │   ├── physical-object-model.service.ts
    │   │   ├── aspect-model.service.ts
    │   │   ├── role-model.service.ts
    │   │   ├── relation-model.service.ts
    │   │   └── occurrence-model.service.ts
    │   ├── types/                     # TypeScript interfaces
    │   │   ├── semantic-models.ts
    │   │   ├── base-entity.ts
    │   │   └── clojure-specs.ts       # Port of Clojure specs
    │   ├── constants/                 # Business constants
    │   │   └── index.ts
    │   ├── archivist/                 # Archivist integration
    │   │   └── archivist.service.ts
    │   └── validation/                # Data validation
    │       └── semantic-model.validator.ts
    ├── test/                          # Test suites
    ├── package.json
    ├── tsconfig.json
    └── AODF.md                        # Service documentation
```

#### 1.2 Core Dependencies
```json
{
  "dependencies": {
    "@nestjs/common": "^10.0.0",
    "@nestjs/core": "^10.0.0",
    "@nestjs/platform-socket.io": "^10.0.0",
    "@nestjs/websockets": "^10.0.0",
    "@relica/websocket-contracts": "workspace:*",
    "@relica/websocket-clients": "workspace:*",
    "socket.io": "^4.7.0",
    "class-validator": "^0.14.0",
    "class-transformer": "^0.5.0"
  }
}
```

### Phase 2: Service Layer Implementation (Week 2-3)

#### 2.1 Semantic Model Service Architecture

**Core Service Pattern (Direct Port from Clojure):**
```typescript
@Injectable()
export class SemanticModelService {
  constructor(
    private readonly archivistService: ArchivistService,
    private readonly entityModelService: EntityModelService,
    private readonly physicalObjectModelService: PhysicalObjectModelService,
    private readonly aspectModelService: AspectModelService,
    private readonly roleModelService: RoleModelService,
    private readonly relationModelService: RelationModelService,
    private readonly occurrenceModelService: OccurrenceModelService,
  ) {}

  async retrieveSemanticModel(uid: number): Promise<SemanticModel> {
    // Direct port from Clojure semantic_model_service.clj:retrieve-semantic-model (lines 90-135)
    try {
      const entityType = await this.archivistService.getEntityType(uid);
      const category = await this.archivistService.getEntityCategory(uid);
      
      // Match exact Clojure routing logic
      if (entityType === 'kind') {
        switch (category) {
          case 'physical object':
            return await this.physicalObjectModelService.retrieveKindOfPhysicalObjectModel(uid);
          case 'aspect':
            return await this.aspectModelService.retrieveKindOfAspectModel(uid);
          case 'role':
            return await this.roleModelService.retrieveKindOfRoleModel(uid);
          case 'relation':
            return await this.relationModelService.retrieveKindOfRelationModel(uid);
          case 'occurrence':
            return await this.occurrenceModelService.retrieveKindOfOccurrenceModel(uid);
          case 'anything':
            return await this.entityModelService.retrieveKindOfEntityModel(uid);
          default:
            return {};
        }
      } else if (entityType === 'individual') {
        switch (category) {
          case 'physical object':
            return await this.physicalObjectModelService.retrieveIndividualPhysicalObjectModel(uid);
          case 'aspect':
            return await this.aspectModelService.retrieveIndividualAspectModel(uid);
          case 'relation':
            return await this.relationModelService.retrieveIndividualRelationModel(uid);
          case 'occurrence':
            return await this.occurrenceModelService.retrieveIndividualOccurrenceModel(uid);
          default:
            return {};
        }
      }
      
      return {};
    } catch (error) {
      this.logger.error(`Error retrieving semantic model for UID: ${uid}`, error);
      return { valid: false, error: error.message, uid };
    }
  }
}
```

#### 2.2 Specialized Model Services

**Physical Object Model Service** (Port from `physical_object_model_service.clj`):
```typescript
@Injectable()
export class PhysicalObjectModelService {
  async retrieveKindOfPhysicalObjectModel(uid: number): Promise<KindOfPhysicalObject> {
    const baseModel = await this.entityModelService.retrieveKindOfEntityModel(uid);
    
    // Port definitive aspects logic
    const definitiveQualAspects = await this.archivistService.getCoreSample(
      uid, 
      ASPECT_RELATION_UIDS.QUALITATIVE_ASPECT
    );
    
    const definitiveQuantAspects = await this.archivistService.getCoreSample(
      uid, 
      ASPECT_RELATION_UIDS.QUANTITATIVE_ASPECT
    );
    
    return {
      ...baseModel,
      definitiveKindsOfAspects: [...definitiveQualAspects, ...definitiveQuantAspects],
      // Additional physical object specific properties
    };
  }
}
```

#### 2.3 Type System Migration

**Clojure Specs → TypeScript Types:**
```typescript
// Port from specs/physical_object.clj
export interface KindOfPhysicalObject extends KindOfEntity {
  definitiveKindsOfAspects?: Array<number | KindOfAspect>;
  possibleKindsOfAspects?: Array<number | KindOfAspect>;
  requiredKindsOfAspects?: Array<number | KindOfAspect>;
  
  definitiveKindsOfInvolvements?: Array<number | KindOfInvolvement>;
  possibleKindsOfInvolvements?: Array<number | KindOfInvolvement>;
  requiredKindsOfInvolvements?: Array<number | KindOfInvolvement>;
  
  definitiveKindsOfRoles?: Array<number | KindOfRole>;
  possibleKindsOfRoles?: Array<number | KindOfRole>;
  requiredKindsOfRoles?: Array<number | KindOfRole>;
}

export interface IndividualPhysicalObject extends IndividualEntity {
  aspects?: Array<number | IndividualAspect>;
  involvements?: Array<number | IndividualInvolvement>;
  roles?: Array<number | KindOfRole>;
}
```

### Phase 3: WebSocket Layer Implementation (Week 3-4)

#### 3.1 Gateway Implementation

**Port from `ws_handlers.clj`:**
```typescript
@Injectable()
@WebSocketGateway(BaseGateway.createGatewayConfig())
export class EventsGateway extends BaseGateway {
  constructor(
    private readonly semanticModelService: SemanticModelService,
  ) {
    super('Clarity2');
  }

  @SubscribeMessage(ClarityActions.MODEL_GET)
  async getModel(@ConnectedSocket() client: Socket, @MessageBody() message: any) {
    return this.handleMessage(
      async (payload) => {
        const { uid } = payload;
        const model = await this.semanticModelService.retrieveSemanticModel(uid);
        return { model };
      },
      message,
      client
    );
  }

  @SubscribeMessage(ClarityActions.MODEL_GET_BATCH)
  async getModelBatch(@ConnectedSocket() client: Socket, @MessageBody() message: any) {
    return this.handleMessage(
      async (payload) => {
        const { uids } = payload;
        const models = await Promise.all(
          uids.map(uid => this.semanticModelService.retrieveSemanticModel(uid))
        );
        return { models: models.filter(Boolean) };
      },
      message,
      client
    );
  }
}
```

#### 3.2 WebSocket Contract Integration

**Leverage Existing Contracts:**
- Use `@relica/websocket-contracts` for type-safe message handling
- Implement all `ClarityActions` defined in `websocket-contracts/src/services/clarity.ts`
- Maintain backward compatibility with existing WebSocket message formats

### Phase 4: Data Access Layer (Week 4)

#### 4.1 Archivist Service Integration

```typescript
@Injectable()
export class ArchivistService {
  constructor(
    @Inject('ARCHIVIST_CLIENT') private archivistClient: ArchivistSocketClient
  ) {}

  async getEntityType(uid: number): Promise<string> {
    // Port from archivist_api.clj:get-entity-type
    return this.archivistClient.emit('archivist/entity-type-get', { uid });
  }

  async getEntityCategory(uid: number): Promise<string> {
    // Port from archivist_api.clj:get-entity-category
    return this.archivistClient.emit('archivist/entity-category-get', { uid });
  }

  async getCoreSample(uid: number, relTypeUid: number): Promise<any[]> {
    // Port from archivist_api.clj:get-core-sample
    return this.archivistClient.emit('archivist/core-sample-get', { uid, relTypeUid });
  }
}
```

### Phase 5: Integration & Testing (Week 5)

#### 5.1 Service Integration

**Module Configuration:**
```typescript
@Module({
  imports: [
    WebSocketClientsModule.forRoot({
      archivist: {
        url: process.env.ARCHIVIST_WS_URL || 'ws://localhost:3000',
      },
    }),
  ],
  controllers: [],
  providers: [
    EventsGateway,
    SemanticModelService,
    EntityModelService,
    PhysicalObjectModelService,
    AspectModelService,
    RoleModelService,
    RelationModelService,
    OccurrenceModelService,
    ArchivistService,
  ],
  exports: [SemanticModelService],
})
export class Clarity2Module {}
```

#### 5.2 Testing Strategy

**Unit Tests:**
- Mock Archivist service responses
- Test semantic model routing logic
- Validate TypeScript type compliance

**Integration Tests:**
- End-to-end WebSocket message flow
- Archivist service connectivity
- Contract compliance validation

**Migration Tests:**
- Side-by-side comparison with Clojure implementation
- Data transformation accuracy
- Performance benchmarking

### Phase 6: Deployment & Migration (Week 6)

#### 6.1 Deployment Configuration

**Docker Configuration:**
```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY dist/ ./dist/
EXPOSE 3007
CMD ["node", "dist/main.js"]
```

**Environment Variables:**
```env
RELICA_CLARITY2_API_PORT=3007
ARCHIVIST_WS_URL=ws://archivist:3000
PORTAL_WS_URL=ws://portal:2204
NODE_ENV=production
```

#### 6.2 Deployment Strategy

**Fresh Service Deployment:**
1. Deploy Clarity2 on port 3007 as completely new service
2. Update Portal service to route Clarity requests to new service
3. Validate functionality against Clojure reference implementation
4. Monitor performance and accuracy metrics
5. Remove old inadequate Clarity service once Clarity2 is proven

**Portal Integration Updates:**
```typescript
// Replace inadequate clarity service with fresh implementation
const clarityClient = new ClaritySocketClient({
  url: process.env.CLARITY2_WS_URL || 'ws://localhost:3007'
});
```

## Implementation Details

### Key Constants Migration

**Port from Clojure constants:**
```typescript
export const RELATION_UID_TO_SEMANTIC = {
  1146: 'specialization-of',
  1225: 'classification',
  1981: 'synonym',
  1986: 'inverse',
  4731: 'required-role-1',
  4733: 'required-role-2',
  4714: 'possible-role',
  5025: 'value',
  5644: 'involves',
} as const;

export const ASPECT_RELATION_UIDS = {
  QUALITATIVE_ASPECT: 2070,
  QUANTITATIVE_ASPECT: 5848,
  INTRINSIC_ASPECT: 5738,
} as const;
```

### Error Handling Strategy

**NestJS Exception Handling:**
```typescript
@Catch()
export class SemanticModelExceptionFilter implements ExceptionFilter {
  catch(exception: any, host: ArgumentsHost) {
    const client = host.switchToWs().getClient<Socket>();
    
    client.emit('error', {
      success: false,
      error: {
        code: 'SEMANTIC_MODEL_ERROR',
        message: exception.message,
        details: exception.stack,
      },
    });
  }
}
```

### Performance Considerations

**Optimization Strategies:**
1. **Caching**: Implement Redis caching for frequently accessed semantic models
2. **Batch Processing**: Optimize batch model retrieval with parallel processing
3. **Connection Pooling**: Efficient WebSocket client connection management
4. **Memory Management**: Proper disposal of large semantic model objects

## Risk Assessment & Mitigation

### High Risk Areas

1. **Data Transformation Accuracy**
   - Risk: Semantic model structure differences
   - Mitigation: Comprehensive side-by-side testing with Clojure implementation

2. **WebSocket Contract Compatibility**
   - Risk: New implementation doesn't match existing contracts
   - Mitigation: Use existing @relica/websocket-contracts for type safety

3. **Performance vs Clojure Reference**
   - Risk: TypeScript implementation slower than proven Clojure service
   - Mitigation: Performance benchmarking against Clojure reference implementation

### Medium Risk Areas

1. **Archivist Service Dependencies**
   - Risk: Network connectivity issues
   - Mitigation: Robust error handling and retry mechanisms

2. **Type System Completeness**
   - Risk: Missing edge cases in TypeScript type definitions
   - Mitigation: Comprehensive type coverage and runtime validation

## Success Criteria

### Functional Requirements
- [ ] All WebSocket actions from Clojure implementation supported
- [ ] Semantic model structure 100% compatible
- [ ] Batch processing functionality preserved
- [ ] Error handling maintains same behavior patterns

### Non-Functional Requirements
- [ ] Performance within 10% of Clojure implementation
- [ ] Memory usage under 500MB under normal load
- [ ] 99.9% uptime during migration period
- [ ] Zero data loss during transition

### Integration Requirements
- [ ] Portal service integration seamless
- [ ] WebSocket contracts fully compliant
- [ ] Archivist service connectivity robust
- [ ] Frontend applications unaffected

## Timeline Summary

| Phase | Duration | Key Deliverables |
|-------|----------|------------------|
| Phase 1 | Week 1 | Project structure, dependencies, basic NestJS setup |
| Phase 2 | Week 2-3 | Core service layer, specialized model services |
| Phase 3 | Week 3-4 | WebSocket gateway, message handlers |
| Phase 4 | Week 4 | Archivist integration, data access layer |
| Phase 5 | Week 5 | Testing, validation, performance tuning |
| Phase 6 | Week 6 | Deployment, migration, deprecation of Clojure service |

**Total Timeline: 6 weeks**

## Post-Implementation Tasks

1. **Documentation Updates**
   - Create comprehensive AODF.md for clarity2 service
   - Document differences from Clojure reference implementation  
   - Update architectural diagrams to show clarity2

2. **Monitoring & Observability**
   - Implement service metrics collection
   - Set up alerting for performance degradation
   - Monitor memory and CPU usage patterns

3. **Service Cleanup**
   - Remove inadequate packages/clarity/ service
   - Update Docker compose configurations for clarity2
   - Archive Clojure service documentation for reference

This implementation plan provides a structured approach to creating a fresh TypeScript/NestJS Clarity service based on the proven Clojure implementation, while ensuring full compatibility with the existing Systema Relica ecosystem.
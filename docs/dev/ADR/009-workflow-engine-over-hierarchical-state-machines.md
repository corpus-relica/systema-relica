# ADR-009: Workflow Engine Over Hierarchical State Machines for Process Orchestration

**Date**: 2025-01-31
**Status**: Superseded by [ADR-028](028-modelling-sessions.md) for the write path
**Context**: Physical object definition system requires extensible process orchestration
**Decision**: Adopt workflow-based approach with HSM validation patterns for process orchestration
**Addendum (2026-02-19)**: HSM package (`@relica/hsm-manager`) removed in #483. The workflow engine concept has evolved into the [Reflex](https://github.com/corpus-relica/reflex) project, a dedicated workflow orchestration system. The `createPhysObjDefinitionSpec` state machine has been archived to `docs/dev/ADR/supporting-docs/` as a reference for the physical object definition flow.

## Context

The Systema Relica platform requires a robust system for orchestrating complex, multi-step processes like physical object definition. Currently, we have two competing approaches:

1. **Workflow Engine** (`packages/knowledge-integrator/src/pages/Workflows/`) - Dynamic, stack-based execution with rich visualization
2. **Hierarchical State Machines** (`packages/hsm-manager/`) - XState-based formal state machines with declarative transitions

The choice affects:
- Developer productivity and extensibility requirements
- Runtime flexibility for different object types and customer workflows  
- System reliability and formal verification capabilities
- AI-augmented workflow generation and modification

### Existing Implementations

**Workflow Engine Features:**
- Dynamic step progression with stack-based branching
- Rich visualization (stack, tree, context, facts visualizers)
- Runtime workflow modification and validation
- Imperative control flow with manual step management

**HSM Features:**
- Formal state machine definition using XState
- Declarative transition structure with history states
- Built-in validation and testing capabilities
- Event-driven transitions with immutable state

## Decision

Adopt the **Workflow Engine approach** as the primary orchestration mechanism, enhanced with HSM-style validation patterns for critical state transitions.

## Consequences

### Positive

1. **Extensibility First** - Easy addition of new workflow types, steps, and branching logic at runtime
2. **Developer Experience** - Intuitive, compositional API that aligns with platform's "Developer Experience" principle  
3. **AI Integration** - Dynamic workflows support AI-generated process modifications and A/B testing
4. **Rich UX** - Existing visualization components provide excellent debugging and user experience
5. **Plugin Architecture** - Natural fit for customer-specific workflows and regulatory variants

### Negative

1. **Runtime Complexity** - Dynamic nature requires more careful state management and debugging
2. **Formal Verification Gap** - Less built-in verification compared to formal state machines
3. **Learning Curve** - Custom workflow patterns vs. established XState ecosystem
4. **Testing Overhead** - Need to build comprehensive test coverage for dynamic execution paths

## Technical Analysis

### Workflow Engine Architecture

```typescript
// Composable, extensible step definition
interface WorkflowStep {
  id: string;
  component: ReactComponent;
  validation: (context: WorkflowContext) => boolean;
  onNext: (context: WorkflowContext) => Promise<WorkflowContext>;
  branches?: Record<string, Workflow>;
  metadata?: StepMetadata;
}

// Runtime composition
const physicalObjectWorkflow = {
  id: 'physical-object-definition',
  steps: [
    createQualitativeStep(),
    createIdentificationStep(),
    createVerificationStep(),
    // ... dynamically composed
  ],
  validation: createValidationChain(),
  visualization: createVisualizationConfig()
};
```

### HSM Integration Points

```typescript
// Add HSM-style validation to workflow engine
class WorkflowEngine {
  async executeStep(step: WorkflowStep, context: WorkflowContext) {
    // HSM-style state validation
    const canTransition = this.stateValidator.validate(
      context.currentState,
      step.targetState,
      context
    );
    
    if (!canTransition.valid) {
      throw new InvalidTransitionError(canTransition.reason);
    }
    
    // Workflow-style execution
    return await step.execute(context);
  }
}
```

### Performance Comparison

| Metric | Workflow | HSM | Notes |
|--------|----------|-----|--------|
| Startup Time | Fast | Slower | HSM requires machine compilation |
| Runtime Performance | Variable | Consistent | Workflow depends on step complexity |
| Memory Usage | Dynamic | Fixed | Workflow grows with context size |
| Developer Productivity | High | Medium | Workflow more intuitive for business logic |

## Alternatives Considered

### Option 1: Pure HSM Approach
- **Pros**: Formal verification, XState ecosystem, predictable behavior
- **Cons**: Static definition, complex nested states, learning curve
- **Why rejected**: Conflicts with extensibility requirements and AI-augmented principles

### Option 2: Hybrid HSM Core with Workflow UI
- **Pros**: Best of both worlds, formal backend with flexible frontend
- **Cons**: Increased complexity, two systems to maintain, impedance mismatch
- **Why rejected**: Over-engineering for current needs, complexity doesn't justify benefits

### Option 3: Event Sourcing with Saga Pattern
- **Pros**: Distributed workflows, resilience, audit trail
- **Cons**: High complexity, infrastructure overhead, steep learning curve
- **Why rejected**: Premature for current scale and requirements

## Lessons Learned

1. **Extensibility trumps formal verification** for rapidly evolving business processes
2. **Developer experience** is critical for platform adoption and productivity
3. **Rich visualization** provides more debugging value than formal verification tools
4. **Runtime flexibility** enables AI-augmented workflows and customer customization

## Future Considerations

### When to Revisit This Decision

- **Scale requirements** - If workflow complexity exceeds manageable limits
- **Compliance needs** - If formal verification becomes regulatory requirement  
- **Performance issues** - If dynamic execution becomes bottleneck
- **Team expertise** - If team gains significant XState/formal methods experience

### Evolution Path

1. **Phase 1** - Enhance current workflow engine with validation patterns
2. **Phase 2** - Add formal verification capabilities for critical paths
3. **Phase 3** - Consider hybrid approach if complexity justifies dual systems
4. **Phase 4** - Evaluate emerging standards (BPMN, workflow specifications)

### Monitoring Metrics

- Developer velocity for new workflow creation
- Runtime performance of complex workflows  
- Error rates in workflow execution
- Customer adoption of custom workflows

## References

- [Workflow Engine Implementation](../../packages/knowledge-integrator/src/pages/Workflows/)
- [Archived PhysObj Definition Spec](./supporting-docs/createPhysObjDefinitionSpec.ts) (preserved from removed hsm-manager)
- [Reflex - Workflow Orchestration Project](https://github.com/corpus-relica/reflex)
- [WebSocket Contracts for Workflow Actions](../../packages/websocket-contracts/README.md)
- [Service Architecture Documentation](../../SERVICE_DEPENDENCY_DIAGRAMS.md)
- [XState Documentation](https://xstate.js.org/docs/)

## Decision

**Adopt the Workflow Engine approach** with the following implementation plan:

1. **Enhance existing workflow engine** with HSM-style validation patterns
2. **Preserve rich visualization** components for debugging and user experience
3. **Add formal validation layer** for critical state transitions
4. **Build plugin architecture** for extensible workflow definitions
5. **Implement comprehensive testing** framework for dynamic execution paths

**Action Items:**
- Refactor workflow engine to support formal validation hooks
- Create plugin API for custom workflow step definitions  
- Add comprehensive test coverage for dynamic workflow execution
- Document workflow creation patterns and best practices
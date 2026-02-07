# MDR-001: Point-in-Time Representation Using UNIX Timestamps

**Date**: 2025-08-03  
**Status**: Decided  
**Decision Maker**: Marc  

## Decision

550023 ("point in time") will be represented as UNIX timestamps in milliseconds. The system will provide native support for creating and managing point-in-time objects through APIs and UI, with broad adoption wherever temporal modeling is useful.

## Context

The system needed a standard representation for point-in-time concepts to support temporal modeling, particularly for creating and maintaining "period in time" objects in the semantic model.

## Why This Approach

- **Simplicity**: UNIX timestamps are straightforward to implement and understand
- **Parseability**: Easy to parse and manipulate across different programming languages
- **Granularity**: Millisecond precision provides sufficient detail for system needs

## Implementation Details

### Native Support Includes:
- API endpoints for creating point-in-time objects
- UI components for creation and management
- Systematic adoption wherever point-in-time modeling is beneficial

### Semantic Model Integration:
- Period-in-time objects can reference point-in-time objects as explicit start/end points
- Relationship structure expressed in the semantic model

## Trade-offs Accepted

**Precision Limitation**: Point-in-time is technically durationless, but our implementation uses millisecond-level technical periods to represent points. This means:
- System temporal models are limited to millisecond-level granularity
- Cannot model sub-millisecond temporal events
- Acceptable for current system requirements

## Implementation Status

- **Current**: Decision made, implementation pending
- **Next Steps**: Create API endpoints, UI components, and integrate into semantic model

## References

- Concept ID: 550023 ("point in time")
- Related: Period-in-time temporal modeling
- Technical precision: Millisecond-level UNIX timestamps
# MDR-002: Canonical fact expressions shared by the forms and the methods

**Date**: 2026-09-28  
**Status**: Decided  
**Decision Maker**: Marc  
**Context**: The Modelling suite epic (#1100). Viewfinder's forms and the graph-resident methods both write facts, and they wrote the same constructs differently: involvements reversed, guessed relation UIDs for an occurrence's period and place, and a "by definition" relation used for an individual's quantity. #1108 settles one expression per construct.

## Decision

Forms and methods write the **same expressions**. The reference is [`modelling-expressions.md`](../modelling-expressions.md), which gives the exact triple, relation UID and orientation for every construct. When a method's shape agrees with the relation's required roles, the method's shape is canonical. Where no method exists, the required roles decide.

Decided on 2026-09-28:

1. **Involvement in an occurrence is occurrence-first**: `occurrence > R > involved`, with R an exact relation in the 4767 cone, as `addInvolvement` writes it.
2. **An occurrence's period is 4872 and its place is 5083**, both occurrence-first: `occurrence > 4872 > period`, `occurrence > 5083 > place`. The guessed 1741 and 1260 are gone. 5082 is not a place (it is "expected occurrence during period", under 4872).
3. **An individual state is exactly what `enterState` writes**: `state > 1225 > state kind` and `object > 5448 > state`. `enterState` is the only place a state is created.
4. **Individual forms never write kind-level relations** (4714, 5343, 1261, 2069, …). Roles are never instantiated, and relations are facts, not entities.
5. **A point in time is `findOrCreatePoint`'s interned point** (D1):
   - `point > 1225 > 550023`;
   - `value > 1726 > 1000000023` (time in milliseconds);
   - `point > 5025 > value`, with no uom.

   The point is named `"<ms>·1000000023"`, so one millisecond has one point.
6. **A quantity's value is classified as 928234** "rational number with two decimals" (D2): `aspect > 5025 > value` with the uom on that fact, and `value > 1726 > 928234`, interned by its text.
7. **A date is its YYYYMMDD UID classified as 550571** "date" (D3): `YYYYMMDD > 1225 > 550571`.

## Why

- **One expression per construct.** A thing modelled through a form and the same thing modelled through a method must be found by the same query. Two shapes for one construct make every reader choose, and readers that chose one silently miss the other.
- **The roles decide orientation, not the phrase.** Several relations read naturally one way and are defined the other way; see the lore on 4996, 1273/5046, 1393 and 1726. The 4767 cone's role-1 is the involver (the occurrence), and all 103 involvement facts on dev already put the occurrence first.
- **Methods first, because they are already consistent with the graph.** Their shapes are what the existing data holds: 95 of 121 points, and all 89 values that quantities use. Changing a method moves data; changing a form does not.
- **Points (D1):** interning gives one entity per millisecond, as MDR-001 intends. Periods, deadlines and re-anchoring already use it.
- **Quantities (D2):** both quantity methods write 928234. Values are stored as given, because neither method takes a scalar kind, so nothing rounds them.
- **Dates (D3):** Create Date and every existing Relica date use 550571. The library's own YYYYMMDD days use 553136 "day in time", but nothing references them.

## Details

**Where a form differs**, the form's own issue fixes it:

| Form | Difference | Issue |
|---|---|---|
| Kind of Occurrence | Involvements reversed; uses a physical-object assembly relation (5519) for composition | #1114 |
| Individual Physical Object | Involvement reversed; writes 4714 on an individual | #1117 |
| Individual Aspect | Writes 5737 for a quantity and drops the unit | #1118 |
| Individual Occurrence | Drops involvements, composition and sequence | #1119 |
| Create Temporal Entity | Its points use UIDs that don't exist on dev | #1126 |

#1108 itself fixed the Individual Occurrence form's period and place.

**Where a method differs or misbehaves**, its own issue fixes it:
- `addQuantitativeAspect` has no dup guard on the value's 1726 (#1138);
- `setOccurrencePoint` mints a point per call (#1139);
- `addInvolvement` is also mounted on physical object, where it writes object-first (#792);
- `setOccurrenceEnd` reads the 4872 cone without `=` (#1140).

The dev data leftovers found along the way are #1141.

The table lists them with their owners.

**Out of scope:**
- the date name format (#1125);
- which aboutness relation an information form offers, 1273 or 5046 (#1116/#1121);
- the kind-level relations no method writes: 5283, 5536 and 5652, flagged for #1110/#1114.

**Verification:** [`modelling-expressions.check.sql`](../modelling-expressions.check.sql) checks every relation and kind the table cites against the database.

## Trade-offs

- **928234 is named "two decimals"** but holds values of any precision, because nothing rounds them. We keep the name for consistency with the 89 values quantities use (and the library's own numbers under it) rather than move them to 920008 "rational number".
- **Dates and millisecond points stay separate conventions.** Nothing converts between a YYYYMMDD date and a point in time.
- **5138 location stays located-first**, against its inherited role definitions, by existing convention. It is the one documented orientation exception.
- **The table can go stale.** The check query is the guard, and it must be updated with the page.

## Related

- [modelling-expressions.md](../modelling-expressions.md): the reference table
- [MDR-001](MDR-001-point-in-time-unix-timestamps.md): points in time as epoch milliseconds
- #1100 (epic), #1108 (this decision), #1109 (method facts leave name columns empty)

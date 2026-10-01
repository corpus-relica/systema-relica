# State Domain

Kinds of state (790123 and its subtypes that aren't occurrences). A kind of state is what a thing can be in: `enterState` classifies a new state by one (1225) and writes `object > 5448 > state`. A kind of state is defined by its supertypes, the aspects every state of it has by definition, and its names.

## Structure

```
state/
├── definition/
│   └── state.writer.ts       # StateWriter: Define Kind of State, Individual State
├── shared/
│   ├── state.constants.ts    # the kind's name relations, 5448
│   └── state.validator.ts    # checkKindOfState, checkIndividualState
└── __tests__/                # each form's fact set and checks
```

There is no reader yet: `get_model` on a state kind or individual answers "Unknown … category: state" (#1155).

## Define Kind of State (#1115)

`StateWriter` writes the form's `kind-of-state` payload (`@relica/types`), with the new kind on the LH of its definition facts:

| Fact | Relation |
|---|---|
| `NEW > 1146 > supertype` | one per supertype, with the library's definition split (`domains/kind-definition.ts`) |
| `supertype > 5652 > aspect kind`, `A > 1146 > 4289`, `NEW > 5738 > A`, `aspect kind > 5343 > A`, `A > 5283 > value` (and a new value's `value > 1726 > aspect kind`) | a defining aspect, as Kind of Physical Object writes it (`domains/defining-aspect.ts`): "every overheated state's temperature is hot" |
| `'name' > 1981/1982/1983 > NEW` | synonyms, abbreviations and codes, with no definition |

A supertype must be a kind of state that isn't an occurrence: an occurrence is a kind of state in Gellish, but it has its own form, and `getEntitiesMetadata` reports it as "occurrence". The library's verbs under 192806 "to occur" are accepted. The form has no values list: a state you can be in is its own kind, defined by an aspect value ("open door state": position = open).

`StateValidator.checkKindOfState` answers the preview's validation through `StateWriter.checkModel`. A model without the payload tag is refused.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 26–28.

## Individual State (#1120)

`StateWriter` also writes the form's `individual-state` payload, as `enterState` writes a state:

| Fact | Relation |
|---|---|
| `NEW > 1225 > state kind` | the state's classification; a description goes in both definition columns |
| `object > 5448 "is in state" > NEW` | object first: 5448's role-1 is 5450 adopter of state, played by physical objects |
| `aspect > 1225 > aspect kind`, `NEW > 1727 > aspect`, its value (5020 or 5025, and a new value's 1726) | each aspect row: what holds while the object is in the state, written as Individual Physical Object's aspects (`aspectRowFacts`, `domains/individual-aspect.ts`) |

`StateValidator.checkIndividualState` takes an individual physical object and a kind of state that isn't an occurrence (790123 itself included), through the shared `domains/individual.ts` checks, and the aspect rows through `aspectRowErrors`. The form records no time and no order: how states are timed and ordered is #1191. MDR-002's addendum 45.


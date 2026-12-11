# State Domain

Kinds of state (790123 and its subtypes that aren't occurrences). A kind of state is what a thing can be in: `enterState` classifies a new state by one (1225) and writes `object > 5448 > state`. A kind of state is defined by its supertypes, the aspects every state of it has by definition, and its names.

## Structure

```
state/
├── definition/
│   ├── state.reader.ts       # StateReader: a kind of state's model (#1155)
│   └── state.writer.ts       # StateWriter: Define Kind of State, Individual State
├── individual/
│   └── state-individual.reader.ts  # StateIndividualReader: an individual state's model (#1155)
├── shared/
│   ├── state.constants.ts    # the kind's name relations, 5448
│   └── state.validator.ts    # checkKindOfState, checkIndividualState
└── __tests__/                # each form's fact set and checks
```

## Reading (#1155)

`ModelReader` routes the "state" category to two readers (occurrences report "occurrence" first, so only real states reach them).

**A kind of state** (`StateReader`): the common kind model (name, definitions, supertypes) and `definitive_kinds_of_aspects`, the aspects every state of the kind has by definition, its own and its supertypes', each with its 5283 value. They are read as for a kind of physical object (`domains/kind-grants.ts`).

**An individual state** (`StateIndividualReader`), from one read of the state's facts, on exact relation UIDs:

| Field                          | Facts                                                                                                                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `state_of`                     | `thing > 5448 > state` (5448 only: a state tied to a thing by another relation shows none)                                                                           |
| `period`                       | `state > 4872 > period`, with its start and end in ms (`PeriodInTimeReader`); no end while the state is current                                                      |
| `previous_state`, `next_state` | `earlier > 1199 > later`, each with its own period, since states of one thing often share a name ("San Francisco - state")                                           |
| `began_by`, `ended_by`         | `cause > 4671 > state`, `cause > 4672 > state` (on dev, an occurrence: a weather change, a census, an eating)                                                        |
| `aspects`                      | `state > 1727 > aspect` (exact: the 1727 cone holds 4800/4872), each with its kind (1225) as `classifier` and its value (5020 quality, or 5025 number with its unit) |

Viewfinder shows both in the details panel (`KindDetails/State.tsx`, `IndividualDetails/State.tsx`).

## Define Kind of State (#1115)

`StateWriter` writes the form's `kind-of-state` payload (`@relica/types`), with the new kind on the LH of its definition facts:

| Fact                                                                                                                                                                 | Relation                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `NEW > 1146 > supertype`                                                                                                                                             | one per supertype, with the library's definition split (`domains/kind-definition.ts`)                                                 |
| `supertype > 5652 > aspect kind`, `A > 1146 > 4289`, `NEW > 5738 > A`, `aspect kind > 5343 > A`, `A > 5283 > value` (and a new value's `value > 1726 > aspect kind`) | a defining aspect, as Kind of Physical Object writes it (`domains/defining-aspect.ts`): "every overheated state's temperature is hot" |
| `'name' > 1981/1982/1983 > NEW`                                                                                                                                      | synonyms, abbreviations and codes, with no definition                                                                                 |

A supertype must be a kind of state that isn't an occurrence: an occurrence is a kind of state in Gellish, but it has its own form, and `getEntitiesMetadata` reports it as "occurrence". Gellish 2012's verbs under 192806 "to occur" were accepted; the 2020 library has no such verb tree (#21). The form has no values list: a state you can be in is its own kind, defined by an aspect value ("open door state": position = open).

`StateValidator.checkKindOfState` answers the preview's validation through `StateWriter.checkModel`. A model without the payload tag is refused.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 26–28.

## Individual State (#1120)

`StateWriter` also writes the form's `individual-state` payload, as `enterState` writes a state:

| Fact                                                                                                   | Relation                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEW > 1225 > state kind`                                                                              | the state's classification; a description goes in both definition columns                                                                                        |
| `object > 5448 "is in state" > NEW`                                                                    | object first: 5448's role-1 is 5450 adopter of state, played by physical objects                                                                                 |
| `aspect > 1225 > aspect kind`, `NEW > 1727 > aspect`, its value (5020 or 5025, and a new value's 1726) | each aspect row: what holds while the object is in the state, written as Individual Physical Object's aspects (`aspectRowFacts`, `domains/individual-aspect.ts`) |

`StateValidator.checkIndividualState` takes an individual physical object and a kind of state that isn't an occurrence (790123 itself included), through the shared `domains/individual.ts` checks, and the aspect rows through `aspectRowErrors`. The form records no time and no order: how states are timed and ordered is #1191. MDR-002's addendum 45.

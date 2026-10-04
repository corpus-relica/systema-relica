# Occurrence Domain

Kinds of occurrence (193671 and its subtypes) and individual occurrences. An occurrence kind is defined by its supertypes, what every occurrence of it has or involves by definition, and its names; an individual occurrence is classified, and has a period (4872), a place (5083), what is involved in it, its parts and wholes (1254), and what comes before and after it (1388).

## Structure

```
occurrence/
├── definition/
│   ├── occurrence.reader.ts      # OccurrenceReader: a kind of occurrence's model
│   └── occurrence.writer.ts      # OccurrenceWriter: Define Kind of Occurrence, and Individual Occurrence
├── individual/
│   └── occurrence-individual.reader.ts
├── shared/
│   ├── occurrence.constants.ts   # the individual relations, the kind's name relations
│   ├── occurrence.validator.ts   # checkKindOfOccurrence, checkIndividualOccurrence: the forms' content checks
│   └── occurrence.types.ts
└── __tests__/                    # the kind's and an individual's fact sets and checks
```

## Define Kind of Occurrence (#1114)

`OccurrenceWriter` writes the form's `kind-of-occurrence` payload (`@relica/types`), with the new kind on the LH of its definition facts:

| Fact                                                                                                                                                                 | Relation                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEW > 1146 > supertype`                                                                                                                                             | one per supertype, with the library's definition split (`domains/kind-definition.ts`)                                                                                                                                                        |
| `supertype > 5652 > aspect kind`, `A > 1146 > 4289`, `NEW > 5738 > A`, `aspect kind > 5343 > A`, `A > 5283 > value` (and a new value's `value > 1726 > aspect kind`) | a defining aspect, as Kind of Physical Object writes it (`domains/defining-aspect.ts`)                                                                                                                                                       |
| `NEW > R > kind`                                                                                                                                                     | a defining involvement, occurrence first: R is one of `DEFINING_INVOLVEMENTS` (5530 concerned, 5531 performer, 5750 facilitator, 5758 mechanism, 5795 output), with the phrase that reads occurrence first ("is by definition concerning a") |
| `'name' > 1981/1982/1983/1984/1985 > NEW`                                                                                                                            | synonyms, abbreviations, codes, noun forms and active forms, with no definition                                                                                                                                                              |

The involvements' phrases are the ones the library labels as inverses (1986): for the "shall" and "by definition" relations under 4648 its labels are swapped against the roles (#1146). The form has no defining parts: the library has no "by definition" part relation for occurrences.

`OccurrenceValidator.checkKindOfOccurrence` answers the preview's validation through `OccurrenceWriter.checkModel`. An untagged kind model is refused.

## Individual Occurrence (#1119)

`OccurrenceWriter` writes the Individual Occurrence form's `individual-occurrence` payload (#1119), the occurrence first unless the roles say otherwise:

- `NEW > 1225 > kind` per kind, the description in both columns; synonyms, abbreviations and codes (`domains/individual.ts`);
- `NEW > 4872 "occurs during" > period`: a picked period, or a new one written first as `openPeriod`/`closePeriod` and `findOrCreatePoint` write it (`domains/temporal.ts`; points reused by name when visible);
- `NEW > 5083 "has as place of occurrence" > place`, an individual physical object;
- `NEW > R > involved`, R under 4767 (not 4767 or 5083), read with its first forward phrase (`domains/forward-phrase.ts`);
- `part > 1254 "composition of an occurrence" > whole` for its parts and its wholes;
- `earlier > 1388 "occurs before" > later` for what comes before and after it.

`OccurrenceValidator.checkIndividualOccurrence` answers the preview's validation. An untagged individual is refused.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 22–25 (kinds) and 41–42 (individuals).

## Reading (#1226, #1230)

Both models read one-step facts on exact relation UIDs, as named refs, with the shared helpers in `domains/one-step.ts` (also the state reader's).

- **A kind of occurrence** (`OccurrenceReader`): the common kind model (#1226, #1227), `definitive_kinds_of_aspects` (`domains/kind-grants.ts`, as a kind of state's, read by role, #1251), `involvements_by_definition` (the 4648 cone's facts with the kind as role 1, from its facts on both sides, named from the kind's end; the swapped-tag relations 5530 and 5795 read by the one exception list, #1248) and `information_about` (5620 with the kind as role 1, whichever side the information is stored on).
- **An individual occurrence** (`OccurrenceIndividualReader`):

| Field                           | Facts                                                                                                                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `involvements`                  | `occ > R > thing`, R in the 4767 cone (`getRelatedFacts(uid, 4767)`), place 5083 left out; R named by its first forward phrase (`domains/forward-phrase.ts`), else the stored phrase |
| `period` / `deadline`           | `occ > 4872 / 4871 > period`, exact, with start, end and duration (`PeriodInTimeReader`)                                                                                             |
| `point_in_time`                 | `occ > 4800 > point`, exact, with its time in ms (`PointInTimeReader`)                                                                                                               |
| `place`                         | `occ > 5083 > place`                                                                                                                                                                 |
| `part_of` / `parts`             | `part > 1254 > whole`, part first                                                                                                                                                    |
| `previous` / `next`             | `earlier > 1388 > later`                                                                                                                                                             |
| `began_states` / `ended_states` | `occ > 4671 / 4672 > state`                                                                                                                                                          |
| `described_in`                  | `occ > 1273 / 5046 / 5586 > information`, subject first                                                                                                                              |
| `causes` / `caused_by`          | `cause > 1922 > effect`, cause first                                                                                                                                                 |
| `aspects`                       | `occ > 1727 > aspect`, exact, each with its kind and value                                                                                                                           |

# Occurrence Domain

Kinds of occurrence (193671 and its subtypes) and individual occurrences. An occurrence kind is defined by its supertypes, what every occurrence of it has or involves by definition, and its names; an individual occurrence is classified, and has a period (4872) and a place (5083).

## Structure

```
occurrence/
├── definition/
│   ├── occurrence.reader.ts      # OccurrenceReader: a kind of occurrence's model
│   └── occurrence.writer.ts      # OccurrenceWriter: Define Kind of Occurrence, and Individual Occurrence
├── individual/
│   ├── occurrence-individual.reader.ts
│   └── occurrence-individual.writer.ts   # unreachable: OccurrenceWriter handles individuals first (#1119)
├── shared/
│   ├── occurrence.constants.ts   # the individual relations, the kind's name relations
│   ├── occurrence.validator.ts   # checkKindOfOccurrence: the form's content checks
│   └── occurrence.types.ts
└── __tests__/                    # the kind's fact set and checks; an individual's period and place
```

## Define Kind of Occurrence (#1114)

`OccurrenceWriter` writes the form's `kind-of-occurrence` payload (`@relica/types`), with the new kind on the LH of its definition facts:

| Fact | Relation |
|---|---|
| `NEW > 1146 > supertype` | one per supertype, with the library's definition split (`domains/kind-definition.ts`) |
| `supertype > 5652 > aspect kind`, `A > 1146 > 4289`, `NEW > 5738 > A`, `aspect kind > 5343 > A`, `A > 5283 > value` (and a new value's `value > 1726 > aspect kind`) | a defining aspect, as Kind of Physical Object writes it (`domains/defining-aspect.ts`) |
| `NEW > R > kind` | a defining involvement, occurrence first: R is one of `DEFINING_INVOLVEMENTS` (5530 concerned, 5531 performer, 5750 facilitator, 5758 mechanism, 5795 output), with the phrase that reads occurrence first ("is by definition concerning a") |
| `'name' > 1981/1982/1983/1984/1985 > NEW` | synonyms, abbreviations, codes, noun forms and active forms, with no definition |

The involvements' phrases are the ones the library labels as inverses (1986): for the "shall" and "by definition" relations under 4648 its labels are swapped against the roles (#1146). The form has no defining parts: the library has no "by definition" part relation for occurrences.

`OccurrenceValidator.checkKindOfOccurrence` answers the preview's validation through `OccurrenceWriter.checkModel`. An untagged kind model is refused.

## Individual occurrences

The Individual Occurrence form's model is still untyped (#1119). `OccurrenceWriter` writes it: `NEW > 1225 > kind` per classifier, `NEW > 4872 > period` and `NEW > 5083 > place` (#1108), and its alternative names.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 22–25.

# Information Domain

Kinds of information (970002 "information" and its subtypes): documents, data sets, records, procedures, standards. Information is an aspect in Gellish (970002 ⊂ 790229), and a detected category of its own since #866. It is the content, not its carrier: a carrier presents it (`carrier > 4996 > information`).

## Structure

```
information/
├── definition/
│   ├── information.reader.ts             # InformationReader (#885)
│   └── kind-of-information.writer.ts     # KindOfInformationWriter: Define Kind of Information
├── individual/
│   └── information-individual.reader.ts  # versions, carriers, status (#885)
├── shared/
│   ├── information.constants.ts          # the relations the readers and the writer use
│   └── information.validator.ts          # checkKindOfInformation: the form's content checks
└── __tests__/                            # the kind's fact set and checks
```

An individual piece of information is written by `InformationWriter` (`foundation/primitives/instancing/information`), not here; its form is #1121.

## Define Kind of Information (#1116)

`KindOfInformationWriter` writes the form's `kind-of-information` payload (`@relica/types`):

| Fact | Relation |
|---|---|
| `NEW > 1146 > supertype` | one per supertype, with the library's definition split (`domains/kind-definition.ts`) |
| `supertype > 5652 > aspect kind`, `A > 1146 > 4289`, `NEW > 5738 > A`, `aspect kind > 5343 > A`, `A > 5283 > value` (and a new value's `value > 1726 > aspect kind`) | a defining aspect, as Kind of Physical Object writes it (`domains/defining-aspect.ts`): "every confidential report's confidentiality is confidential" |
| `'name' > 1981/1982/1983 > NEW` | synonyms, abbreviations and codes, with no definition |
| `NEW > 5620 > subject` | what every piece of it is about, by definition, information first with the inverse phrase: "incident report is by definition information about a incident" |

The library stores all 1,941 of its 5620 facts information first with the inverse phrase "is by definition information about a", and the writer does the same, so a read finds the library's facts and the form's together. 5620's roles put the subject first (role-1 4516 conceptually described, role-2 4515 conceptually provided, both declared on 1910); #1146 settles direction for the library as a whole.

A supertype must be a kind of information: the kinds in the cone that are also physical objects (drawing copies) or roles (vendor documents) report those categories and are refused. A subject can be any kind or value, but not an individual. The form has no values list: values of an information kind (`value > 1726 > information kind`) are Qualify Information's.

## QualifyInformationWriter

Writes the Qualify Information form's `qualify-information` payload (#1123): new values of information or a kind under it, e.g. "API 9999" for API standard, each `value > 1726 > kind` with the library's definition split ("for the testing of widget pumps" / "is an API standard for the testing of widget pumps"), through the shared `domains/qualification.ts`, as Qualify Aspect's. `checkModel` → `InformationValidator.checkQualifyInformation` takes information and every kind under it, whatever category it reports: unlike a supertype on Define Kind of Information, a copy of a drawing (physical object) or a vendor document (role) can be given values, since the library gives "character set" 13. It refuses aspects outside information, values, individuals and a name the kind already has. Listing and deleting values stay direct in the form; Archivist refuses deleting a value that another fact still uses (#1122).

`InformationValidator.checkKindOfInformation` answers the preview's validation through `KindOfInformationWriter.checkModel`. A model without the payload tag is refused.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 29–31.

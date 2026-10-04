# Role Domain

Kinds of role (160170 and its subtypes). A role is never instantiated: an individual plays a role through the role slots of a fact, never by being classified under a role kind.

## Structure

```
role/
├── definition/
│   ├── role.reader.ts      # RoleReader: a role kind's model
│   └── role.writer.ts      # RoleWriter: Define Kind of Role's facts
├── shared/
│   ├── role.constants.ts   # KIND_OF_ROLE_RELATIONS and the alt-name relations
│   ├── role.validator.ts   # checkKindOfRole: the form's content checks
│   └── role.types.ts
└── __tests__/              # the writer's fact set and the checks
```

## Define Kind of Role (#1112)

`RoleWriter` writes the form's `kind-of-role` payload (`@relica/types`), with the new role on the RH of every fact but its own:

| Fact                             | Relation                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `NEW > 1146 > supertype`         | one per supertype, with the library's definition split (`domains/kind-definition.ts`)                   |
| `player > 5343 > NEW`            | "can by definition have a role as a", optional                                                          |
| `possessor > 5738 > NEW`         | "has by definition as possible intrinsic aspect a", for a role of an aspect ("pipe diameter"), optional |
| `relation > 4731/4733 > NEW`     | "requires a role-1/role-2 as a", per requiring relation                                                 |
| `'alias' > 1981/1982/1983 > NEW` | synonyms, abbreviations and codes                                                                       |

"Can have a role as a" (4714) is knowledge and isn't written by the kind forms. `RoleValidator.checkKindOfRole` answers the preview's validation through `RoleWriter.checkModel`.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 15–17.

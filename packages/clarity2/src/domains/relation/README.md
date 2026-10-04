# Relation Domain

Kinds of relation (2850 and its subtypes, less the occurrences and states that nest under it). A relation is used through facts: its UID is a fact's `rel_type_uid`, read with one of its phrases, and its two required roles say what can stand on each side.

## Structure

```
relation/
├── definition/
│   ├── relation.reader.ts        # RelationReader: a relation kind's model
│   └── relation.writer.ts        # RelationWriter: Define Kind of Relation's facts
├── individual/
│   └── relation-individual.reader.ts
├── shared/
│   ├── relation.constants.ts     # KIND_OF_RELATION_RELATIONS and the phrase relations
│   ├── relation.validator.ts     # checkKindOfRelation: the form's content checks
│   └── relation.types.ts
└── __tests__/                    # the writer's fact set and the checks
```

## Define Kind of Relation (#1113)

`RelationWriter` writes the form's `kind-of-relation` payload (`@relica/types`), with the new relation on the LH of its definition facts and on both sides of its name facts:

| Fact                     | Relation                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------- |
| `NEW > 1146 > supertype` | one per supertype, with the library's definition split (`domains/kind-definition.ts`) |
| `NEW > 4731/4733 > role` | "requires a role-1/role-2 as a", only for a role it narrows                           |
| `'phrase' > 1981 > NEW`  | how a fact with it reads, forward ("has as inspector")                                |
| `'phrase' > 1986 > NEW`  | and backwards ("is inspector in")                                                     |

The phrases are the relation's alternative names: a synonym is a forward phrase, the same 1981 fact, and abbreviations and codes don't apply to relations.

A new relation inherits both roles from its supertype (closest first; 2850 itself requires 4729 relator / 4824 related). `RelationValidator.checkKindOfRelation` answers the preview's validation through `RelationWriter.checkModel`: a declared role must be a subtype of the role each supertype passes down on that side. A missing phrase is a warning.

The full expression table is `docs/dev/modelling-expressions.md`; the decisions are MDR-002's addendum 18–21.

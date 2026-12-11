# Kinds in two categories that don't nest (Gellish 2020, #20)

Relica's rule is that a kind never sits under two quintessential categories that don't nest.
Role and information nest in aspect, and occurrence nests in state, which nests in relation.
A kind may be under several of those at once. It may not be under, for example, physical object
and role, because the thing that plays a role is linked to it by "can play" (5343 on 2020), never
as a subtype.

The rule still governs what Relica writes. The Gellish July 2020 library, grounded by Relica's
closure seed (#19), breaks it in 2,164 places. The 2012 library broke it in 54. The operator decided on 2026-12-10 to **accept the 2020
library as Gellish wrote it**: nothing is curated away. The breaches are listed in
`docs/dev/non-nesting-kinds.check.sql`, and this page records why each kind of breach was
accepted.

## The check

```bash
docker exec -i <postgres container> psql -U postgres -d <database> < docs/dev/non-nesting-kinds.check.sql
```

It needs a 2020 install with text UIDs. It prints only problems, so 0 rows means the install
matches the accepted list.

A breach is **entered** where none of a thing's supertypes is in the same categories. Everything
below inherits it. So the list names only entry points: 281 of them, which together cover the
2,164 things. The check also reports these problems:

- the seven roots nest differently from the way described above;
- the languages are no longer where Add Name reads them;
- "Relica method definition" is no longer information.

The list is generated from an install, not typed by hand. The generator is ctx
`20-kinds-in-two-categories-that-dont-nest/scripts/gen-list.py`, run on the output of
`entries.sql`. Run it again after a new import, or after #19 adds supertypes, and review what
changed.

A thing's **category**, which drives method dispatch, the Modelling forms and the graph, is
decided by precedence. The order is physical object, role, information, aspect, occurrence,
state, relation. So every breach still has exactly one category: the one listed first in that
order.

## Prescription: information and relation (1,077 things)

**What 2020 states.** 493740 "prescription" is a kind of 970002 information (fact 1495683,
since 2013). Since 2019-08-05 it is also a kind of 5517 "higher order or variable order relation
between individual things" (fact 1029906). On the same day, 910002 procedure was moved under
prescription. 490195 standard and 493742 executable information are under it too, and so is
Relica's "Relica method definition", through method 911621 and procedure. 5517 is the branch
for relations among more than two things. Its other child is state 790123, which has been there
since 1998 and has every occurrence under it.

**Reading.** In Gellish an occurrence *is* a relation: it ties its participants, parts and
results together, each attached to it by a two-sided fact. A prescription is the same thing in
the mode of "shall": it ties together what is to take part, in which roles and in which order.
So a prescription is information when you look at what it is about, and a many-sided relation
when you look at what it relates.

**What follows in Relica.**

- Category and dispatch are unchanged: information ranks before relation. Prescription,
  procedure, standard and "Relica method definition" all have category information, and the
  method registry still finds its kind by name under 911621. The check guards both.
- Anything that lists "everything under relation 2850" now also lists these 1,077 kinds. That
  covers resolve's relation search, the relation picker in Create Binary Fact, and the supertype
  picker in Kind of Relation. None of these kinds can stand in a fact's relation position, and
  neither can states or occurrences. #43 narrows those three places to relations outside the
  higher-order branch (5936), which takes out state, occurrence and prescription together.

## Drawing: information and physical object (500 things)

**What 2020 states.** 490196 "drawing" is a kind of 490211 document (fact 1490214, information).
It is also a kind of 43972 graphic art (fact 1045340, from the buildings file, status proposed),
which is a physical object. That is the two senses of the word: the content and the sheet.

**What follows in Relica.** Physical object ranks before information, so drawing and the 500
kinds below it have category **physical object** on 2020. They were information on 2012. In
practice:

- Define Kind of Information refuses them as a supertype ("drawing is a kind of physical
  object, not of information"), as it refused the 2012 library's document copies.
- Qualify Information and the Information form still take them, because both test for 970002
  among the ancestors, not the category.
- `assertFinding` and `instantiateElement` refuse a drawing kind, because they want category
  information. `create` accepts one, because it wants a physical object.
- The graph draws them in the physical object compartment.

## Physical object and role (226 entry points, about 493 things)

Almost all of these come from the buildings file. They are kinds filed under a role as if they
were a subtype of it, for example:

- 41078 cupboard under 40954 storage space;
- 45372 station;
- 42643 storage furniture under 42887 goods storage facility;
- 990155 legal entity under both 160170 role and 990157 party.

The right model links the player to the role by "can play". No single row fixes them, and
each one is a judgement about which sense is meant, so they are accepted as released.
Remodelling them is library work for later. By precedence their category is physical object.

## The rest

- **Aspect and physical object (32 entry points):** finishes and facings (glaze finish, veneer
  facing), pump impellers and pump mountings, protein, gene, assertion, spacing. These are
  physical things filed under an aspect, or the reverse. Their category is physical object.
- **Information and physical object, besides drawing (6):** 492047 character set, and the five
  "…'s copy of a design and engineering document" kinds. The 2012 library had these too.
- **Information and role (3, plus one below):** 490592 vendor document, 970081 vendor data set,
  970161 inspection and condition monitoring baseline. 493370 vendor schematic diagram is in all
  three of information, physical object and role. Their category is role, or physical object for
  the schematic.
- **Aspect and relation (2):** 1752 mathematical point and 551285 flash point.
- **Occurrence and role (2, 4 things):** 190564 chemical cleaning and 587946 mechanical
  cleaning are kinds of 190609 cleaning, an occurrence, and also values (1726) of 850762
  cleaning method, which 2020 puts under method, a role. The library uses an occurrence kind
  as the value of a method aspect. By precedence their category is role.
- **Aspect and occurrence (1, 4 things):** 586698 external leakage is a kind of 586699 leakage
  (under 193537 failure, an occurrence) and a value of 553164 failure mode, a quality: an
  occurrence kind used as the value of a failure-mode aspect. Its category is aspect.

These last three became visible only once #19 grounded their supertypes (processing and
failure were cut off from "anything" as released); the operator accepted them on 2026-12-11.

### One UID for two things

Six entry points break the rule only because the release uses one UID for two different
things, whose two supertypes then land on the merged UID:

| UID | the two things | facts |
|---|---|---|
| 911985 | Australian (a language) and sub-order (an order) | 1596793, 1857120 |
| 44234 | kennel and roof truss | 1045549, 1050537 |
| 400094 | polyvinylchloride tube and protection material | 1016021, 1400144 |
| 400095 | sewer tube and protection system | 1016024, 1400145 |
| 341048 | body of a rivet and pin | 1016197, 1340268 |
| 553900 | PCE (a ratio) and pivot location | 1561262 / 1577585, 1858466 |

They are accepted here like the rest, but they are data errors rather than modelling choices.
127 library UIDs have defining facts under different names. Some of those differences are only
synonyms or spelling (legal entity / legal party, fire hose tower / fire-hose tower). Fixing
the real clashes means giving one of the two things a new UID through the importer's decisions
(`packages/prism/src/gellish-import/corrections.ts`). That would change this list.

## Languages: now roles, not a breach

On 2020, 910035 natural language sits under the chain 911052 language → 911678 coding system →
911620 information representation aspect → 861962 role of an aspect → 160170 role. On 2012 it
was an aspect. Role nests in aspect, so this is a change of category, not a breach.

English 910036, Dutch 910037 and the other languages are still values (1726) of 910035, and
589211 international is still a value of 911678. Add Name and the name checks (`nameMayBeGiven`)
read languages exactly that way, never by category, so they work unchanged. The check guards
that. The languages' category becomes role, and only pieces of information take methods, so
nothing dispatches differently.

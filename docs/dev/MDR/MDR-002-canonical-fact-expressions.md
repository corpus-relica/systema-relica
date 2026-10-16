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
- `setOccurrencePoint` minted a point per call (#1139; since then it uses the interned point);
- `addInvolvement` is also mounted on physical object, where it writes object-first (#792);
- `setOccurrenceEnd` read the 4872 cone without `=` (#1140; it reads `=4872` now).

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

## Addendum: the definition model of a kind (#1110, 2026-09-28)

Decided while reviewing Define Kind of Physical Object against the Gellish Modelling Method (Part 1 §5, Part 2 §3, Part 3A §3.1):

8. **The kind forms are definition forms.** A kind form writes only what is true by definition for every member. "Can" facts (possible aspects, parts, connections, involvements, roles, players) are knowledge; they go through Create Binary Fact. Why: the method keeps definition and knowledge apart, "because people who use the dictionary should not be confronted with facts that are not by definition the case" (Part 1 §5). A kind form only creates a kind, and knowledge mostly concerns existing kinds.
9. **Definitions are stored as the library stores them:**
   - `partial_definition` is the discriminator clause ("that is intended for …", "of which its colour is red");
   - `full_definition` is "is a/an <supertype> " + that clause, per 1146 fact.

   Why: all 13,301 library specializations with both columns filled have them different; Relica wrote the same text in both. `createKind` follows in #1144.
10. **A defining aspect value goes through the kind's own possessed aspect:**
    - `A > 1146 > 4289 intrinsic aspect`;
    - `kind > 5738 > A`;
    - `conceptual aspect > 5343 > A`;
    - `A > 5283 > value`.

    Why: "red qualifies the possessed aspect 'colour of red rose' and does not qualify the red rose directly" (Part 2 §3.5), and the library's "line width" has this shape. The 2010 texts' 5317 is 5738 in this dictionary.

    A value the aspect doesn't have yet is added in the same submit, `value > 1726 > aspect kind`, rather than limiting the form to aspects that already have values: the method defines a missing value as part of the definition ("the concept values … need to be defined in the dictionary", Part 2 §3.5).
11. **The supertype gets its discriminating aspect**, `supertype > 5652 > conceptual aspect`, written once. Why: "the discriminating aspect shall be specified for the supertype" (Part 2 §3.5).
12. **Defining parts carry counts on both sides**, as the method writes them: `lh_cardinalities` = parts per whole, `rh_cardinalities` = wholes per part.
13. **An intended function is `occurrence kind > 5536 > kind`**, occurrence first, as 5536's roles require. The texts' 4717 "has as an intended function a" is an intended *role* (⊂ 4714) in this dictionary.

The table's "Kind-level relations" section has the triples.

## Addendum: a kind of aspect (#1111, 2026-09-29)

14. **A kind form never makes the new entity a value.** Define Kind of Aspect writes `NEW > 1146 > aspect kind`, the definition split as in 9; its "qualitative" type, which wrote `NEW > 1726 > aspect`, is gone. The new aspect's values are added with it: `value > 1726 > NEW`, each with an optional definition split on the aspect's name ("is a ripeness that …"). Why: values are qualifications, not subtypes, and an aspect kind is defined by its text (aspects can't have aspects, Part 7 §9).

## Addendum: a kind of role (#1112, 2026-09-29)

15. **A role's player is the "by definition" fact: one, optional.** Define Kind of Role writes `player > 5343 > NEW`. The "can" fact 4714 is knowledge (8); knowledge-modelling forms will write it later (#1100). Why: kind forms stay definition forms. One player, because two would say every member is both. The library rarely states it (24 of 1,522 roles), and Archivist's player check doesn't read 5343 yet (#1150).
16. **A role of an aspect of something is made on this form:** `NEW > 1146 > 4289 intrinsic aspect`, `aspect kind > 5343 > NEW`, `possessor > 5738 > NEW`. It is the shape of 10 without a value. Why: "pipe diameter" is a possessed aspect, a role (Part 7 §8), and the library's "line width" has this shape.
17. **Requiring relations stay on the form:** `relation > 4731/4733 > NEW`. Why: the facts are right. They are risky only because Archivist uses one role per side and reads role rules from every collection; #1150 fixes that.

## Addendum: a kind of relation (#1113, 2026-09-29)

18. **A relation's reading phrases belong to its definition:** `'phrase' > 1981 > NEW` (forward, read from the role-1 player to the role-2 player) and `'phrase' > 1986 > NEW` (inverse), stored as alternative names are. Define Kind of Relation asks for them in their own fields; they're optional, with a warning when missing. Why: a fact is read with its relation's phrase (`rel_type_name`), and the Gellish texts insist on both (Part 7 §15); 764 of the library's 1,522 relations have both.
19. **A new relation declares a role only to narrow the one it inherits:** `NEW > 4731/4733 > role`, where the role is a subtype of the role each supertype passes down on that side. Declaring the inherited role itself is refused. Why: a relation inherits both roles from its supertype (Part 7 §15), and the library narrows in 691 of its 833 cases; the epic's "a relation declares both roles" is stricter than Gellish and is dropped. Picking the role only; creating one on the form is #1152.
20. **Name facts carry no definition.** The 1981/1982/1983/1986 facts every kind form writes leave both definition columns empty. Why: the generated sentence ("'x' is a synonym of 'y'") only restated the fact, and the library leaves those columns empty (1,951 of its 1,965 relation phrases). This reverses #1111's decision to keep it; Kind of Occurrence follows in #1114.
21. **A relation's alternative names are its phrases.** Define Kind of Relation has no synonyms, abbreviations or codes of its own. Why: a synonym of a relation is a forward phrase, the same 1981 fact (the library has noun ones too, like "conceptual association", which go in the same place), and abbreviations and codes don't apply to relations (the library has 3 and 1).

## Addendum: a kind of occurrence (#1114, 2026-09-29)

22. **A kind of occurrence's defining involvements are written occurrence first, with the phrase that reads that way:** `NEW > R > kind`, R one of the "by definition being involved as …" relations (5530 concerned, 5531 performer, 5750 facilitator, 5758 mechanism, 5795 output), `rel_type_name` its occurrence-first phrase ("car washing is by definition concerning a car"). Why: the occurrence is role-1 (4648's roles, which none of these relations overrides), as 1 and #1108 have it, and the library's 7 by-definition facts are written exactly so. For the "shall" and "by definition" relations under 4648 the library labels that phrase as the inverse (1986): its forward and inverse labels are swapped against the roles, to correct in the library later (#1146). "Can involve a" facts are knowledge (8).
23. **A kind of occurrence has no defining parts.** Why: the library has no "by definition" part relation for occurrences; 5519 is the physical-object assembly relation, and 1255 "conceptual composition of an occurrence" is a "can" relation. Composition knowledge goes through Create Binary Fact.
24. **A kind of occurrence's defining aspect is 10's shape**, written and checked by the same Clarity2 code as Kind of Physical Object's (`domains/defining-aspect.ts`). The old `NEW > 5283 > aspect` on the kind is gone.
25. **A kind of occurrence has two more name forms:** `'noun' > 1984 > NEW` ("turn" is a noun form of "turning") and `'active' > 1985 > NEW` ("acceptance testing" is an active form of "acceptance test"), stored as alternative names are, with no definition (20). Why: they are the library's own name forms for kinds of occurrence (⊂ 1980 alias; 52 noun forms and 452 active forms, against 241 synonyms). The infinitive (5668, "to buy") is a relation between kinds, not an alias, and isn't offered.

## Addendum: a kind of state (#1115, 2026-09-29)

26. **A kind of state is a subtype of a state kind that isn't an occurrence.** `NEW > 1146 > supertype`, one per supertype, with the split definition. Why: an occurrence is a kind of state in Gellish, but it has its own form and reports "occurrence" first, so Kind of State refuses it. The library's verbs under "to occur" (192806) are state kinds and are accepted. `enterState` needs nothing more: it classifies the new state by the kind (1225).
27. **A kind of state's defining aspect is 10's shape**, written and checked by the same Clarity2 code as Kind of Physical Object's and Kind of Occurrence's (24): "every overheated state's temperature is hot". Why: "Static states are states that are described by aspects with values that do not change over time" (Gellish Modelling Method, Part 5 §7); each state has its own aspects (Part 5 §3, "cold S1" and "heated S1"). A state is an individual object (⊂ 730067), which may possess aspects. The library has none on a state kind.
28. **A state you can be in is its own kind, defined by an aspect value**, not a value of a state kind: "open door state" ⊂ door state, position = open, with `door state > 5652 > position` on the supertype. Why: `enterState` takes a kind, and our state kinds are subtypes ("running", "fixed"). The texts' other route, values of a state kind like qualities (Part 6 §8.3.2: `liquid > 1726 > phase`; the library's 52 values on state kinds), isn't on the form.

## Addendum: a kind of information (#1116, 2026-09-30)

29. **A kind of information is defined by what it is about, written the way the library stores it:** `NEW > 5620 > subject kind`, `rel_type_name` "is by definition information about a" ("incident report is by definition information about a incident"), one per subject, optional. Why: it is the library's main way of defining an information kind, and all 1,941 of its facts (over 1,733 kinds) are stored this way, so a form writing the same keeps one expression for the construct and a query finds both. This is an exception to "the roles decide": 5620's roles (⊂ 1910: role-1 4516 conceptually described, role-2 4515 conceptually provided) put the subject first, and unlike the 4648 cone (22) its labels agree with them, so these facts are genuinely inverse-stored. The form follows the library until #1146 settles direction for the library as a whole. Revised on 2026-09-30 (operator): the first version wrote the subject first, as the roles say ("incident can by definition be described by incident report").
30. **A kind of information's defining aspect is 10's shape**, written and checked by the same Clarity2 code as the other kind forms' (24, 27): "every confidential report's confidentiality is confidential". Why: information is an individual object (⊂ 730067), which may possess aspects, as its status aspects on versions already do. The library has none on an information kind; it adds values to the kind itself instead ("confidential information" is a value of information), which Qualify Information writes.
31. **A kind of information's supertypes are kinds of information**, and the form has no values list. Why: the 24 kinds in the information cone that are also physical objects (drawing copies) or roles (vendor documents) report those categories and belong to their forms. Values of an information kind (`value > 1726 > information kind`, 685 in the library, mostly standards) are what Qualify Information writes. Carriers (4996), inclusion (5444) and versions (1393) are facts about individual information (#1121).

## Addendum: the values of an aspect kind (#1122, 2026-09-30)

32. **A new value of an existing aspect kind is `value > 1726 > aspect`, with the definition split as for kinds**: "between green and blue" and "is a colour between green and blue". Qualify Aspect, Define Kind of Aspect's values and the defining aspects' new values write it through the same Clarity2 code (`domains/qualification.ts`). Why: it is the library's shape (colour's 13 values carry exactly this split), and one writer keeps the forms from drifting. The form adds new values only: a name the kind already has is refused, and making an existing value (say "red") a value of another aspect isn't offered.
33. **Qualify Aspect takes only kinds of aspect.** Kinds of information and roles are in the aspect cone, but the picker leaves them out and Clarity2 refuses them: values of an information kind are Qualify Information's (#1123), and a role has no values. A value picked by mistake is refused too.
34. **A value's link to its kind can't be deleted while another fact mentions the value**, on either side or as a unit: "Zephyr's car-colour is qualified as teal" would otherwise point at a teal that is no longer a colour. The rule is Archivist's, at the delete, so it holds for every way of deleting the 1726 (the forms, unrelate, a method's `deprecate:`). The value's links to other kinds don't count, and a batch may delete the uses with the link. Why the operator chose blocking over a warning: a dangling value is silent, and only Archivist can count the uses the caller can't see; those give the usual opaque denial (#898).

## Addendum: the values of an information kind (#1123, 2026-09-30)

35. **A new value of an information kind is `value > 1726 > information kind`, written and checked like an aspect kind's (32)**: "API 9999 is a qualification of API standard", with "for the testing of widget pumps" and "is an API standard for the testing of widget pumps". Information itself takes values too ("confidential information"). Why: the library's 685 values of information kinds are named items of the kind, mostly standards. A note is a piece of information with its own text (#1121), not a value; the old form wrote notes this way, and the five on dev are listed on #1141. *Revised by 43: a piece of information is a value of its kind too.*
36. **Qualify Information takes information and every kind under it, whatever category the kind reports.** Clarity2 checks that the pick is information or under it (its ancestors), not its category. Why (operator, during #1123): 24 kinds under information also sit under physical object (14 copies of drawings, and "character set") or role (9 vendor documents), and report that category. The library gives "character set" 13 values (US-ASCII, ISO-8859-1 …), so a category rule would leave no form able to add a 14th. Kind of Information's supertype rule (31) is unchanged.

## Addendum: an aspect of an individual (#1118, 2026-09-30)

37. **An aspect of an individual is an individual of its own, written as the methods write it**: `aspect > 1225 > aspect kind`, `owner > 1727 > aspect`, and its value, `aspect > 5020 > quality` or `aspect > 5025 > number` with the unit on that fact. "Marc's phone-mass" is a mass, Marc's phone has it, and it has on scale as value 0.21, in kg. Why: it is what `addQualifiedAspect` and `addQuantitativeAspect` write, and the 203 owned aspects on dev have this shape. The name is suggested as "<owner>-<kind>", as the methods name it (162 of the 203).
38. **The form says which kind of value it is: a quality, a number, or none yet.** The kind can't tell: temperature is valued both ways. A quality is a value of the aspect kind or of one of its supertypes, or a new one typed on the form, which also becomes `new > 1726 > aspect kind` through the same code as Qualify Aspect (32). A number is kept as typed, so 0 is a value, and is interned by its text among the values of 928234 the caller can see; it is not rounded (#1138). A unit is anything under 1733 scale: a Relica unit under 5467 unit of measure, or a library unit, which is a value of a scale (`kg > 1726 > mass scale`). Why: one owner is required, of any category (most owners on dev are weather states), and no aspect on dev has a synonym, a code or a second owner, so the form offers none.

## Addendum: an individual physical object (#1117, 2026-10-01)

39. **An individual physical object is classified under each of its kinds, with its description in both columns, and its aspects are new aspect individuals it owns (37, 38).** "Zephyr's phone" is a mobile phone; "Zephyr's phone-colour" is a colour, Zephyr's phone has it, and it is qualified as blue. Synonyms, abbreviations and codes are written as for kinds; inverses are not (they belong to relations). Why: the old form wrote `phone > 1727 > colour`, possession of a kind, which no fact on dev does, and the methods make each aspect its own individual. A new value two of its aspects share is added once.
40. **Taking part in an occurrence is written occurrence first, with the relation that says how, and composition part first.** `occurrence > R > object` with R under 4767 involvement in an occurrence, participant (5644) unless another is picked, and never 4767 itself or 5083 (the place belongs to the occurrence, #1119); `rel_type_name` is R's first forward phrase ("has as participant"), or its name when it has none. A whole is `object > 1190 "is a part of" > whole`. Why: each involvement subtype declares the object on role-2 (5644 → participant), the 92 involvements on dev are all occurrence first over 16 relations (participant 45), and 43 Relica facts use 1190 part first. The old Roles field (`object > 4714 > role`) is gone: 4714 is a kind-level relation, and no individual on dev has it (operator).

## Addendum: an individual occurrence (#1119, 2026-10-01)

41. **An individual occurrence is written occurrence first, like its involvements (40), and its parts and order part first and earlier first.** It is classified under each of its kinds (description in both columns); `occurrence > 4872 "occurs during" > period`; `occurrence > 5083 "has as place of occurrence" > place`, an individual physical object; `occurrence > R > involved` with R as in 40 and any individual involved; `part > 1254 > whole` for both "has parts" and "is part of"; `earlier > 1388 "occurs before" > later` for both "comes after" and "comes before". 1254 has no phrase of its own, so its facts carry its name, as the 15 on dev do. Why: these are the roles' orientations (1254 role-1 partial occurrence, 1388 role-1 temporal predecessor), and listing both directions on the form lets a person record either while on one occurrence (operator).
42. **The form makes a new period the way the methods do, or picks an existing one.** A new period is `period > 1225 > 2064` named "period·<start ms>", `period > 1384 "begins at" > start point` and, when the end is given, `period > 1281 "terminates at" > end point` (after the start); each point is `point > 1225 > 550023` named "<ms>·<time-in-ms UID>", with `value > 1726 > time in milliseconds` and `point > 5025 > value`, no unit (D1). A point, and a new point's value, is reused when one with that name is visible to the caller. Why: it is what `openPeriod`, `closePeriod` and `findOrCreatePoint` write, so a period starting where another ends shares its point. Each occurrence on dev has its own period (none is shared), so picking only existing ones would mostly offer other things' periods (operator: make one here too; the end may be left open, as 6 of 77 dev periods are). Reuse is limited to visible points, as numbers are (38): a person who can't see a point gets a second one with the same name in their own collection, rather than an unscoped lookup. The methods also make a period whose begin isn't known: when something with no period is ended at a time, `setOccurrenceEnd` gives it a period with only an end, `period > 1281 > end point`, named "period·until <end ms>" (`periodUntil`, #1349). The begin is left out, never set to the end, which would say it lasted no time. The forms always take a start.

## Addendum: a piece of information (#1121, 2026-10-01)

43. **A piece of information is a kind of information, the Gellish way, not an individual: `info > 1726 > information kind`**, one per kind (several are allowed: Gellish allows multiple classification, and 437 library values qualify more than one kind), with its text split over the definition columns as for any value (35): "Kitchen leak note" is a qualification of note, with "Water comes through over the kitchen when it rains." and "is a note Water comes through over the kitchen when it rains.". What it is about is `subject > R > info`, an individual subject and R from the 1273 cone ("is described in", 5046, by default), and what it is presented on is `carrier > 4996 "is presenter of" > info`, an individual physical object. Why (operator, from the Gellish material): *Semantic Modeling in Formal English* §8.3 says the information "Req. 5.1" in "P-101 is described in Req. 5.1" "is regarded as a qualitative kind, a qualitative subtype of the general concept 'information'", with its text as its description; the library defines 5046 (⊂ 1273 ⊂ 5586) and 4996 under 4719 "relation between an individual thing and a kind of thing", whose role-2 is "related class"; and the Gellish database definition (Dec 2009, columns 65 and 4) gives the split. This revises 35 and 31: #1123 and #1116 took a note, and carriers, inclusion and versions, to be about individual information. The cost, accepted by the operator: Relica's information methods (versions, `presentOn`, `describes`, `assertFinding`) run on an individual through its classification, so they don't reach information made this way, and the ~30 hand-made pieces of information on dev are individuals; reconciling both is a follow-up. "is depicted in" (Relica's, ⊂ 5046) waits for file management, and a long document's text belongs in the files it is presented on (*Modelling Method* Part 3B §3.6.1).

## Addendum: a point or period in time on its own (#1126, 2026-10-01)

44. **Create Temporal Entity writes one point or one standalone period exactly as 42 does, with no name of its own.** A point is the D1 bundle, named "<ms>·<time-in-ms UID>"; a period is named "period·<start ms>", begins at its start point and, once it has an end, terminates at its end point (the start is required, the end optional and after it). Points and values are reused when visible (42), and a point the caller can already see is refused, naming it, since writing it again would write nothing. The period an occurrence happens during is made on Individual Occurrence, so this form has no occurrence field. Why (operator): points are found again by their names, so a typed name ("Bedtime!", as the form allowed before: 7 periods and 26 points on dev) stops the methods and the other forms from reusing them; a period is bounded by its points, so it is named after its start as `openPeriod` names it.

## Addendum: an individual state (#1120, 2026-10-01)

45. **Individual State writes what `enterState` writes: `state > 1225 > state kind` and `object > 5448 "is in state" > state`, object first, and the state's aspects.** The object is an individual physical object (5448's role-1, 5450 adopter of state, is granted to physical objects only); the kind is a kind of state that reports "state", so an occurrence kind is refused, as on Kind of State; the name is suggested as "<object> - <state kind>" and can be edited, since nothing finds a state by its name. Each aspect row is a new aspect the state has, `state > 1727 "has aspect" > aspect` with its kind and value, written as Individual Physical Object writes its aspects (40) and named "<state>-<kind>" ("demoKettle - Hot State-temperature", as on dev): a state's aspects are what holds while the object is in it (*Formal English* §7.5.2: "the aspects and relations of a temporal part are only applicable during the period of existence of the state"; #686), and 143 of the 203 owned aspects on dev belong to states (operator). The form records no time and no order. Why (operator): ordering and timing states is one larger question with several Gellish answers, a change (1199) with its cause (4671/4672), a plain succession (5815), and the three ways a state relates to time (*Formal English* §7.5.3: during a period 4872, within a period 4871, partly during 1785 with 4673/4674), and the PhD (§3.3.7) treats the "dynamic" and "static" views as complements; that is decided in #1191, with the methods and the dev states that use 4872. Until then a state made here stands alone.

## Addendum: a date (#1125, 2026-10-01)

46. **Create Date writes one fact, `YYYYMMDD > 1225 > 550571 date`, named `MM/DD/YYYY`, with both definition columns empty, and refuses a date the caller can already see.** 1 October 2026 is `20261001 "10/01/2026" > 1225 > date`. Any visible classification of the UID counts, so a library day (553136 "day in time") is refused too, named as stored; a date that exists only in a collection the caller can't see gets its own classification there, since its UID is the same for everyone. Years run from 1500 to 2999, Archivist's date range. Nothing links a date to the millisecond points. Why (operator, from the Gellish material): *Formal English* §7.5.3 makes a date an individual period of one day whose UID is fixed by a rule of the language, and Part 6 §7.1 says a date "has no format", its notations being names; neither names a kind, and 550571's definition, "a period in time at the universal time axis, with a duration of 24 hours starting at midnight", fits a `YYYYMMDD` UID more closely than 553136, a one-day period that can start at any hour (D3 stands). `MM/DD/YYYY` is kept because Archivist's date check accepts it as is. The six older dates' two-digit names are #1141.

## Related

- [modelling-expressions.md](../modelling-expressions.md): the reference table
- [MDR-001](MDR-001-point-in-time-unix-timestamps.md): points in time as epoch milliseconds
- #1100 (epic), #1108 (this decision), #1109 (method facts leave name columns empty)

## Addendum: a binary fact (#1124, 2026-10-01)

47. **Create Binary Fact writes one fact relating two things, kinds or individuals, stored oriented: role 1 on the left.** The author picks the two things, the relation and how it reads (its name, a 1981 synonym or a 1986 inverse term). A forward reading is stored as written, keeping the author's wording; an inverse reading is stored with the sides swapped and the relation's first forward phrase: "California has as part postal area 94610" becomes `postal area 94610 > 1190 "is a part of" > California`. Both definition columns stay empty, with no status, reference or dates. Why (operator): past "can this kind of thing play this role", no check can tell which side is which, so the author says what the fact means, and orienting at ingestion keeps every reader positional while a display can still show any reading. The 13 "shall" and "by definition" relations under 4648 whose library tags are swapped (each checked against its roles and the library's facts) are written the library's way, occurrence first with the inverse-tagged phrase; #1146 fixes the tags and migrates the library's inverse-stored facts. Refused, with all their subtypes: 1146, 1225 and 1726 (their forms write them) and the 1980 names, which relate a thing to itself (#1194). A fact with the same relation between the same two things, in either position and whatever its phrase, is refused, naming it.

## Addendum: no general classification form (#1127, 2026-10-01)

48. **No form classifies an individual under any kind; Classify Individual is removed.** Each individual form takes kinds of its own category (physical object, aspect, occurrence, state, information, and dates and points or periods in time), so a kind with no category is put under a root first, and no form makes an individual of a role or a relation. Why (operator): the category forms cover the individuals people make (on dev, 1,844 of 1,947 are under a covered category); of the rest, collections are made by system code, roles are never instantiated, and the few individual relations are SHRDLU's and the Minecraft lab's test data. Higher order relations (other than states and occurrences) wait until they are needed; a more general instantiation form may come later.

## Addendum: a name for an existing thing (#1194, 2026-10-02)

49. **Add Name gives a kind or individual that already exists one more name: `thing > R > thing`, the name in `lh_object_name`, R one of the 7 naming relations the library uses.** Synonym 1981, abbreviation 1982, code 1983, noun form 1984 and active form 1985 (of a kind of occurrence), inverse 1986 (of a kind of relation) and symbol 5523, each with the library's phrase; "R&D" for research and development is `research and development "R&D" > 1982 "is an abbreviation of" > research and development`. Both definition columns stay empty and the approval is `proposed`, as the kind and individual forms write names. A name in another language has the fact's language set, a value of natural language (910035) or "international" (589211), English otherwise. Why (operator, from the library's data): the 13 other relations under 1980 have no facts, translation 4691 included, since the library writes a translation as a name with its language set (261 French, 210 German, 178 Dutch names on dev); 1985's swapped label is written as the library and Kind of Occurrence write it; for 5523 the typed name is the symbol, "is a symbol for", although the library's own 5523 facts read the other way (a unit named by its symbol given its long name, "megaohm is symbolised by Mohm"), whose long names are synonyms here. The thing's own name and a name it already has with that relation, ignoring case, are refused. Archivist's validation accepts such a fact (the same thing on both sides, a relation under 1980) without checking its lh name or lh role: the lh text is the new name, and 1983's role 1, "code", is played by information only although the library has 240 codes on individuals.

## Addendum: importing a document (#1272, 2026-10-06)

These hold for facts written from a document (stage D, #956): a screenplay, a report, a story, turned into a script of method calls (#1264) and reviewed before anything is written. The first trial is the opening scene of *The Matrix* (April 8, 1996 draft).

50. **An import never makes a kind. Each thing it mentions is classified under the most specific existing kind that is certainly true, and the document's own word is kept as that classification's description**, in both definition columns: a flashlight is `flashlight > 1225 > artefact` (730063) described "a flashlight", a raid is `raid > 1225 > activity` (193437) described "a raid". Refining it later, by a person or a later stage, adds a more specific classification; Gellish allows several, so the coarse one stays true and is never replaced. Why (operator, 2026-10-06): the library lacks most everyday kinds (police officer, hotel, door, telephone, gun; telephone number 970153 is a role), a kind made in passing by an import can't be checked and forks the vocabulary (lore: run a name sweep before minting any kind), while a coarse true classification can be refined at any time; model views read `partial_definition`, so the word must be there (37, 39).
51. **A spoken line is three things: the act of saying it, the words, and what they mean.** The act is an individual occurrence, `line > 1225 > expression` (193357), part of the conversation (`line > 1254 > conversation`, an individual under 193469 communication), performed by the speaker (`line > 4761 "is performed by" > speaker`) and, when the document says who it was said to, with the listener as participant (`line > 5644 "has as participant" > listener`). Its output is the words, an individual physical object: `line > 4786 "has as output" > words`, `words > 1225 > speech` (493670). The words present the content: `words > 4996 "is presenter of" > content`, and the content is qualitative information, a value, `content > 1726 > statement` (491285), written like any piece of information (43): its text split over the definition columns (partial = the text, full = "is a statement " + the text). Every line gets its own content, never one found by its text, with a short name ("Cypher's line: Let's see…"). Lines are ordered by the caller (`occursBefore`). Why (operator, from the Gellish material): *Semantic Modeling in Formal English* §2.4 makes each line an "expression production act" that "produces an expression", a physical object "that is the bearer of that meaning", whose "common content can be given a unique identifier (UID) and a description", "(a piece of) 'qualitative information'"; §5.9.1 and §8.3 (Table 35) give such information a UID, "typically" a short name ("Requirement 5", "Req. 5.1") and its text as the description, never the text as the name. A common content is one MEANING ("even … in different languages", §2.4), and a line's meaning includes what it answers and with what intention (question, confirmation …), so the same words ("Yes." to two questions) are not the same content, and an import that reads only the words can't merge them. The 2026-10-06 trial of these facts (a DSL dry run, then with Submit's verdict, #1265) wrote 11 facts and all pass Submit's check.
52. **An import writes Level 1 only: the physical and temporal layer** of Project Jerome's four (1 physical and temporal: who, what, where, when; 2 experiential: beliefs, emotions, intentions; 3 story structure; 4 narrative discourse). A spoken line records that these words were said, by whom, to whom, when; not what anyone believes, and not how the line was meant (§2.4's intentions, which classify a topic, are Level 2). Why (operator, #956): Level 1 is the stage D proof; how beliefs are held (perhaps as contexts or collections of facts) is still open, and none of Level 1 depends on it. The order in which the document tells things is Level 4: model the world, not the first telling.
53. **An import writes only what the document states, not what it implies.** In the Matrix scene the call comes from room 303: the trace, "I'm inside" and the cut make it obvious, but the script never says so, so the import doesn't write it. Why (operator, #956): stated facts only for now; implied facts may come later as a separate, marked layer, so they can always be told apart from what the document says.

## Addendum: mentions, screens and unattributed voices (#1274, 2026-10-08)

Met while writing the first reference import (the opening of *The Matrix*, scored by #1274); they hold for every import.

54. **A thing that exists only in what someone says is not created.** Trinity's "I think Morpheus believes he is" is a spoken line (51) whose text holds Morpheus; the import makes no Morpheus, and nothing the line claims ("the target … stopped at 7-11") becomes a fact. Why (operator, #1274): what a character says is their claim, Level 2 (52), and by 53 the document doesn't state it; the speech itself is the stated fact.
55. **Text shown on a screen is a SHOWING, not a speech act: the event of that information being shown on that screen.** The showing is an individual occurrence, `showing > 1225 > display` (194490, under showing), with the screen as participant (`showing > 5644 "has as participant" > screen`), a screen being a visual display unit (70449, Gellish's screen kind, on which `show` is offered; #1298); its output is the shown text, an individual physical object, `showing > 4786 "has as output" > shown text`, `shown text > 1225 > text` (610425, a symbol), which presents the content: `shown text > 4996 "is presenter of" > content`, `content > 1726 > message` (910107, information), the screen's text as its definition, split as in 43 (partial = the text, full = "is a message " + the text). Every showing gets its own content, never one found by its text, with a short name ("computer screen's message: Call trans opt: received…"). What a screen shows is not read as a fact about anything else: the log line "2-19-96 13:24:18" is not the call's date. Showings are ordered with the lines around them (`occursBefore`). Why (operator, #1274): a screen doesn't speak; the same shape as 51 (act → output physical object → content) keeps both readable the same way, and reading the shown text as a fact would be an interpretation (53).
56. **A voice with no stated speaker is said by an unnamed speaker made for it**, a person classified coarsely (50) and described by the document's word: RADIO (V.O.) "Attention all units" is said by a dispatcher described "a radio voice". Likewise people counted but not named ("four armed POLICE officers") are each made, named by what the document calls them ("Big Cop") or by their kind and a number ("police officer 2"). Why (operator, #1274): `say` needs a speaker, and the line was said by someone; the document's word is kept, so a later reading can identify them.

# Modelling expressions: the facts forms and methods write

The reference for #1100 (the modelling suite). For each construct it gives the exact triples, relation UIDs and orientation. It also says which graph methods and which Viewfinder forms write each construct, and whether they agree. Every form issue (#1110–#1126) checks its fact spec against this page.

The decisions behind it are recorded in [MDR-002](MDR/MDR-002-canonical-fact-expressions.md). Points in time are epoch milliseconds, per [MDR-001](MDR/MDR-001-point-in-time-unix-timestamps.md).

## Rules

- **The method's shape is canonical when it agrees with the role definitions.** Where no method exists, the role definitions decide, and the form issue records the choice.
- **Orientation comes from the relation's required roles** (4731 role-1 on the left, 4733 role-2 on the right), never from how its phrase reads. See [Checking orientation](#checking-orientation). There is one documented exception: 5138.
- **Exact UIDs.** A form writes one relation UID, never "a relation or any of its subtypes". A reader that must not sweep subtypes uses GEL `=UID`.
- **Individual forms never write kind-level relations** (4714, 5343, 1261, 2069, …). Roles are never instantiated, and relations are facts, not entities.
- **Every new entity is grounded in the same write**: a 1225 classification or a 1146 supertype.
- **`rel_type_name` is one of the relation's own phrases** (its 1981 forward phrase for the stored orientation). Methods currently leave it empty (#1109).

**Legend:**
- `NEW` is the entity the form creates; `$self` is the entity a method is invoked on.
- A triple is written `LH > UID > RH`.
- `@X` means the role is inherited from ancestor relation X, the closest one up the 1146 chain that declares it.
- Status:
  - ✅: forms and methods agree;
  - ❌: a form differs, and the owner issue fixes it;
  - ⚠️: a method problem, with its owner issue;
  - —: nothing writes it yet.

## Definitions

| Construct | Canonical triple | Relation (DB name) · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Supertype of a kind | `NEW > 1146 > supertype`, one per supertype, always written. The definition is split as the library stores it: `partial_definition` = the discriminator clause ("that …", "of which its colour is red"), `full_definition` = "is a/an <supertype> " + that clause | 1146 specialization relation between kinds of things · 3818 subtype / 3817 supertype | `createKind`, `defineRelationKind` (`[definition=]` puts the same text in both columns) | Kind PO, Aspect, Role, Relation, Occurrence, State, Information | ✅ Kind PO since #1110, Kind of Aspect since #1111, Kind of Role since #1112, Kind of Relation since #1113, Kind of Occurrence since #1114, Kind of State since #1115, Kind of Information since #1116. ⚠️ `createKind` puts the same text in both columns (#1144) |
| Classification of an individual | `NEW > 1225 > kind`, the description in both definition columns when given | 1225 classification of an individual thing · 3821 classified individual thing / 3822 classifier for an individual thing | `create` | Individual PO, Aspect, Occurrence; Classify Individual; Create Date | ✅ Individual Aspect since #1118 (no description, so both columns empty; Clarity2 `domains/individual.ts`). ✅ Individual PO since #1117: one 1225 per kind, each a kind of physical object, with the description in both columns. ✅ Individual Occurrence since #1119: one 1225 per kind, each a kind of occurrence, with the description in both columns (it wrote a generated "X is classified as a K" into `partial_definition` only). Model views read `partial_definition`, so a description must go in both |
| Qualitative subtype (qualification) | `value > 1726 > kind`, dup-guarded | 1726 qualification of a concept · 4328 qualifier / 4329 nature | `addQualification` (static, on aspect 790229) | Kind of Aspect (its values), Qualify Aspect, Qualify Information | ✅ Kind of Aspect since #1111: the values of the new aspect kind, each with an optional definition split as for kinds ("is a ripeness that …"); its old "qualitative" type, which made the new entity itself a value, is gone. ✅ Qualify Aspect since #1122: new values of an existing kind of aspect, written the same way through the same code (Clarity2 `domains/qualification.ts`); a name the kind already has is refused, and information kinds and roles are left out of the picker and refused. Archivist refuses deleting a value's 1726 while any other fact mentions the value (on either side, or as a unit); its links to other kinds don't count (#1122). ✅ Qualify Information since #1123, for information and the kinds under it (next row) |
| Alternative names | `$self > 1981 > $self`, the phrase in `lh_object_name`; likewise 1982 abbreviation, 1983 code, 1986 inverse, and for a kind of occurrence 1984 noun form ("turn" for "turning") and 1985 active form ("acceptance testing" for "acceptance test"). Both definition columns empty, as the library's (1,951 of its 1,965 relation phrases) | 1981 synonym · 1982 abbreviation · 1983 code · 1986 inverse for a term for an object · role-2 4552 @1980. 1984 noun name / 1985 active name for a term for a kind of occurrence (⊂ 1980) | `addSynonym`, `addInversePhrase` (dup-guarded via `[lhName=]`) | every kind writer; Kind of Relation writes only its phrases (below); Kind of Occurrence adds noun and active forms; Individual PO and Occurrence (synonyms, abbreviations, codes) | ✅ Kind PO, Aspect and Role since #1113, Kind of Occurrence since #1114, Kind of State since #1115, Kind of Information since #1116 (the library has 452 active forms and 52 noun forms on kinds of occurrence, against 241 synonyms). Individual PO since #1117 and Individual Occurrence since #1119, without inverses (no individual on dev has one) |

## Aspects of individuals

A qualified or quantified aspect is its own individual:
- it is classified under the aspect kind;
- it is possessed by its owner;
- it has one value.

`addQualifiedAspect` and `addQuantitativeAspect` name it `"<possessor>-<aspect kind>"`.

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Possession | `possessor > 1727 > aspect`, `rel_type_name` "has aspect" | 1727 possession of an aspect by an individual thing · 4290 possessor of an aspect / 4289 intrinsic aspect | `addQualifiedAspect`, `addQuantitativeAspect` | Individual Aspect (owner), Individual PO and Individual State (aspects) | ✅ The 1727 cone contains 4800/4871/4872, so readers use `=1727`. ✅ Individual Aspect since #1118: one owner, any individual (on dev, 143 of the 203 owned aspects belong to states such as weather). ✅ Individual PO since #1117: each aspect row is a new aspect the object owns (it used to write `PO > 1727 > <aspect kind>`). ✅ Individual State since #1120, through the same code: each row is a new aspect the state has, e.g. "demoKettle - Hot State-temperature", as the dev states' aspects are |
| Aspect's kind | `aspect > 1225 > aspect kind` | 1225 | both methods above | Individual Aspect, Individual PO and Individual State (aspects) | ✅ Individual Aspect since #1118, and Individual PO's aspect rows since #1117 (the same code): a kind of aspect, not a role, information or a value; both definition columns empty |
| Qualitative value | `aspect > 5020 > qualification`, where `qualification > 1726 > aspect kind`, `rel_type_name` "is qualified as" | 5020 equality of an aspect to a qualitative aspect ("is qualified as") · 3846 classified aspect @1287 / 4854 qualifying aspect @4703 | `addQualifiedAspect`, `requalify` (which requires the 1726) | Individual Aspect, Individual PO and Individual State (aspects) | ✅ Individual Aspect since #1118, and Individual PO since #1117 (Individual State since #1120): a value of the aspect kind or of one of its supertypes, or a new one typed on the form, which also writes `new > 1726 > aspect kind` with the definition split (Qualify Aspect's code) |
| Quantitative value | `aspect > 5025 > value` with `uom` on this fact; `value > 1726 > 928234`, the value interned by its text; `rel_type_name` "has on scale as value" | 5025 equality between magnitude of an aspect and number on scale · 2046 quantified aspect @2044 / 2045 quantifier @2044 | `addQuantitativeAspect`, `setValue` | Individual Aspect, Individual PO and Individual State (aspects) | ✅ Individual Aspect since #1118, and Individual PO since #1117, Individual State since #1120 (a new value two of its aspects share is added once): the number as typed (0 kept), interned among the values of 928234 the caller can see (the lowest UID when duplicated, #1141), else new; the unit from a picker on 1733 scale, which holds every unit used on dev, as a kind (under 5467 unit of measure) or as a scale's value. Its old `NEW > 5737 > null` is gone. ⚠️ `addQuantitativeAspect` has no dup guard on the 1726 (#1138) |

- 928234 is "rational number with two decimals" (⊂ 920008 rational number); see D2 in MDR-002.
- A value is stored as given: neither method takes a `scalarKind`, so nothing rounds it.

## Physical objects

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Composition of individual physical objects | `part > 1190 > whole`, `rel_type_name` "is a part of" | 1190 assembly relation of a part in a whole individual physical object (⊂ 4662) · 3824 part @1260 / 3826 assembled whole | `makePartOf` (on 730044) | Individual PO (part of) | ✅ since #1117: each whole an individual physical object. Relica has 43 such facts on dev ("Juniper St is a part of Oakland"), written with "is a part of", "is part of" or the relation's name |

## Information

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Aboutness | `subject > 1273 > information`, or the narrower `subject > 5046 > information` | 1273 information about an individual thing ("is described by information") · 4174 about / 4173 informer @5586. 5046 inclusion of information about an individual thing (⊂ 1273, "is described in") | `describes` (5046, dup-guarded), `assertFinding` (1273) | Information (About) | ✅ Information since #1121: each row is an individual and a relation picked from the 1273 cone, 5046 by default, written subject first with the relation's first forward phrase (5046 "is described in", 1273 "is described by information", 5870 "is specified by"). "is depicted in" (Relica's, ⊂ 5046, found by name) is refused until file management exists. The information side is a kind of information (next rows). Kind of Information writes the kind-level relation, 5620 (below). 1273 and 5046 are subject-first; 5620 is written information first, as the library stores it |
| Presentation on a carrier | `carrier > 4996 > information` | 4996 presentation of information on physical object · 4998 presenter of information / 4997 presented information | `presentOn` (dup-guarded), `addDepiction` (`file > 4996 > image`) | Information (Presented on) | ✅ Information since #1121: each carrier an individual physical object, `rel_type_name` "is presenter of". A file as carrier waits for file management |
| Inclusion | `includer > 5444 > included` | 5444 inclusion of information · 5442 includer / 5443 included | `include` (`=5444` dup guard), `newVersion`, `assertFinding` | none | — |
| Version succession | `newer > 1393 > older`; a work includes each slice (5444), and the slice nobody succeeds is the current one | 1393 version association between objects ("is a next version of") · 4477 version / 4476 original | `newVersion` | none | — |
| Piece of information (a note, a report, a requirement) | `info > 1726 > information kind`, one per kind, the text split over the definition columns as for any value (`partial_definition` = the text, `full_definition` = "is a(n) <kind> " + the text); what it is about and what it is presented on as in the rows above | 1726 | none: the information methods (`newVersion`, `presentOn`, `describes`, `assertFinding`) run on an individual, through its classification, so they don't reach information made this way | Information | ✅ since #1121. Gellish treats a piece of information as a kind of information, not an individual: in *Semantic Modeling in Formal English* §8.3 "Req. 5.1" "is regarded as a qualitative kind, a qualitative subtype of … 'information'", and 5046 and 4996 are under 4719 "relation between an individual thing and a kind of thing" (role-2 "related class"). This reverses #1123's "a note is individual information" (MDR-002 addendum 43). The ~30 hand-made pieces of information on dev are individuals (`note > 1225 > note`); reconciling them and the methods is a follow-up. A long document's text lives in the files it is presented on (*Modelling Method* Part 3B §3.6.1) |
| Qualification of an information kind | `value > 1726 > information kind` | 1726 | `addQualification` (static, on aspect; information ⊂ aspect) | Qualify Information | ✅ since #1123: new values of information or any kind under it, written and checked like Qualify Aspect's (same Clarity2 code, definition split, names the kind has refused). The kinds under information that also report physical object or role (copies of drawings, vendor documents, "character set", which has 13 library values) are taken too; aspects outside information, values and individuals are refused. Both Qualify pickers list kinds without their values (the search filter's `withoutValues`) The old form wrote a note's text as the definition, with the collection's uid only |
| Kind of information | `NEW > 1146 > information kind` (a descendant of 970002 information), one per supertype, with the definition split as for every kind; its defining aspects as in [the definition model](#the-definition-model-of-a-kind-of-physical-object); what it is about (next row) | 1146 | `createKind` | Kind of Information | ✅ since #1116. A supertype must report `{kind, information}`: the 24 kinds in the cone that are also physical objects (drawing copies ⊂ copy) or roles (vendor documents) are refused. 970025 assertion is a physical object, not information; propositional content goes under 970028 proposition. The library's values of information kinds (685, e.g. standards as values of "dimensional specification") are Qualify Information's, not this form's |
| Information about a kind, by definition | `information kind > 5620 > subject kind`, `rel_type_name` "is by definition information about a", one per subject, information first | 5620 by definition being qualitative information about objects of a specified kind (⊂ 1910 conceptual information about objects of a specific kind; forward phrase "can by definition be described by", inverse "is by definition information about a") · 4516 conceptually described @1910 / 4515 conceptually provided @1910 | none | Kind of Information (About) | ✅ since #1116: "incident report is by definition information about a incident". Written the way the library stores all 1,941 of its facts ("valve certificate is by definition information about a valve"): information first with the inverse phrase, although the roles put the subject first, so a read over the stored orientation finds the library's facts and the form's together. #1146 decides direction for the library as a whole. Any kind or value can be the subject; an individual can't. 1,002 of the library's facts are about a subject with no defining fact on dev |

## Occurrences

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Involvement of an individual | `occurrence > R > involved`, where R is an exact relation in the 4767 cone: 5644 participant, 4761 performer, 4785 input, 4786 output, … | 4767 involvement in an occurrence · 4773 involver / 4546 involved. Each subtype declares its own player on role-2, e.g. 5644 → 640118 participant | `addInvolvement`, `addParticipant` (5644), `subjectTo`, `drove` | Individual PO (involvements), Individual Occurrence (involved) | ✅ Individual PO since #1117: an individual occurrence and R picked from the 4767 cone, participant by default (not 4767 itself or 5083, the occurrence's place), `rel_type_name` R's first forward phrase (5644 "has as participant", 4761 "is performed by") or its name when it has none (11 of the 50); it used to write `NEW-PO > 4767 > occurrence`, reversed and the bare supertype. ✅ Individual Occurrence since #1119: any individual (people, objects, documents) and R picked the same way, through the same phrase lookup (Clarity2 `domains/forward-phrase.ts`); it used to drop them. ⚠️ `addInvolvement` is also mounted on physical object 730044, and invoked there it writes PO-first (#792) |
| Involvement of a kind | `occurrence kind > R > kind`, where R is in the 4648 cone. A definition writes a "by definition" R, with the phrase that reads occurrence first: 5530 concerned ("car washing *is by definition concerning a* car"), 5531 performer ("has by definition as possible performer a"), 5750 facilitator ("has by definition as possible facilitator a"), 5758 mechanism ("has by definition as possible mechanism a"), 5795 output ("has by definition as output a") | 4648 conceptual involvement in an occurrence · 4766 conceptual involving occurrence / 4765 conceptually involved in an occurrence; none of the "shall" or "by definition" subtypes declares its own role-1 | none | Kind of Occurrence (defining involvements) | ✅ since #1114, as the library's 7 facts are written (e.g. "charging a battery is by definition concerning a battery"). For the "shall" and "by definition" relations the library labels those phrases as inverses (1986): its forward and inverse labels are swapped against the roles, to correct later (#1146). Relica's 13 Minecraft facts of 5795 are stored thing first ("iron ingot is by definition an output of a smelting"). A "can involve a" is knowledge, not definition: Create Binary Fact |
| Period of occurrence (actual extent) | `occurrence > 4872 > period` | 4872 occurrence during period ("occurs during") · 4859 occurring / 640126 occurrence period | `setOccurrenceBegin`, `setOccurrencePeriod`, `enterStateAt` (for states) | Individual Occurrence | ✅ since #1108 (it was 1741 "purpose of segregation"). Since #1119 the form picks an existing period or makes a new one from a start and an optional end, written as [Period in time](#temporal) |
| Deadline (intended bound) | `occurrence > 4871 > period` | 4871 occurrence within period · 5210 occurred / 640128 time frame of occurrence | `setDeadline` | none | — Readers of 4871 and 4872 use `=` (siblings under 4800) |
| Point of occurrence | `thing > 4800 > point` | 4800 location in time · 4330 possessor of time aspect / 4331 intrinsic time aspect | `setOccurrencePoint`, `reanchorPoint` | none | ⚠️ `setOccurrencePoint` mints its own point instead of interning it (see [Point in time](#temporal)) |
| Place of occurrence | `occurrence > 5083 > place` | 5083 involvement as place of occurrence ("has as place of occurrence", ⊂ 4767) · 4773 involver @4767 / 5084 place of occurrence | none | Individual Occurrence | ✅ since #1108 (it was 1260); since #1119 the place must be an individual physical object. 5082 is not a place: it is "expected occurrence during period", under 4872 |
| Composition | `part > 1254 > whole occurrence` | 1254 composition of an occurrence · 3998 partial occurrence / 3997 whole occurrence | `addPart` | Individual Occurrence (has parts, is part of) | ✅ since #1119, both lists written part first; `rel_type_name` is 1254's name, "composition of an occurrence": it has no phrase of its own, and the 15 dev facts use the name. It used to drop them |
| Sequence | `predecessor > 1388 > successor` | 1388 temporal sequence of an occurrence ("occurs before") · 3979 temporal predecessor / 3980 temporal successor | `occursBefore`, `occursAfter` | Individual Occurrence (comes after, comes before) | ✅ since #1119, both lists written earlier first, "occurs before". It used to drop them |

A physical object's location is a different construct from an occurrence's place: `located > 5138 > location`. 5138's inherited roles put the location first, but all its facts store the located thing first, by convention; don't "fix" either side. The method is `locate`.

## States

**An individual state is exactly what `enterState` writes.** `enterState` is the only place a state is created; every other state method calls it.

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Entering a state | `state > 1225 > state kind` (via `create`, named `"<object> - <state kind>"`), then `object > 5448 > state` | 5448 being in state · 5450 adopter of state (playable by physical objects only) / 5451 adopted state | `enterState`, `enterStateAt` (adds `state > 4872 > period`) | Individual State | ✅ since #1120: the object is an individual physical object, the kind a kind of state that isn't an occurrence (790123 itself allowed), the name suggested the methods' way and editable, and a description goes in both definition columns of the 1225. `rel_type_name` is 5448's forward phrase "is in state" (the methods store its name, "being in state"). The state's aspects are written as Individual PO's ([Aspects of individuals](#aspects-of-individuals)), the state as possessor: what holds while the object is in it. No time and no order: how states are timed and ordered (change, cause, succession, times) is #1191 |
| Change of state | `from state > 1199 > to state`; `occurrence > 4672 > from state`; `occurrence > 4671 > to state` | 1199 change of a state · 3930 prestate / 3929 poststate. 4671 / 4672 cause of begin / end of state · 3941 cause @1922 / 3940 caused @1922 | `changeInto` (and `transitionTo`, which calls it) | none | — |
| Kind of state | `NEW > 1146 > state kind` (a descendant of 790123 state that isn't an occurrence), one per supertype, with the definition split as for every kind; its defining aspects as in [the definition model](#the-definition-model-of-a-kind-of-physical-object) | 1146 | `createKind` | Kind of State | ✅ since #1115. An occurrence is a kind of state in Gellish, but has its own form, so an occurrence supertype is refused; the library's verbs under 192806 "to occur" ("to be", "to happen": 1,269 of the 1,332 state kinds on dev that aren't occurrences) are accepted. `enterState` takes any such kind: a state you can be in is its own kind, defined by an aspect value ("open door state": position = open), not a value of a state kind. The library's other route, values of a state kind (`liquid > 1726 > phase`, 52 facts), isn't on the form |

Information can't have states: only a physical object can play role 5450. Information uses version slices and status aspects instead (see [Information](#information)).

## Temporal

| Construct | Canonical triples | Methods | Forms | Status |
|---|---|---|---|---|
| Point in time (D1) | `point > 1225 > 550023` (point in time); `value > 1726 > 1000000023` (time in milliseconds); `point > 5025 > value`, with no uom | `findOrCreatePoint` (used by `openPeriod`, `closePeriod`, `setDeadline` and `reanchorPoint`) | Individual Occurrence (a new period), Create Temporal Entity | ✅ Individual Occurrence since #1119 and Create Temporal Entity since #1126: a point is reused when one with its name is visible to the caller, and a new point's value likewise (Clarity2 `domains/temporal.ts`; the time-in-ms kind is found by name under 4690). Create Temporal Entity makes a point on its own too, and refuses one that is already visible. ⚠️ `setOccurrencePoint` mints `"<entity> - point in time"` per call (#1139) |
| Period in time | `period > 1225 > 2064` (period in time), named `"period·<begin ms>"`; `period > 1384 > begin point`; `period > 1281 > end point` | `openPeriod`, `closePeriod` | Individual Occurrence (a new period), Create Temporal Entity | ✅ Individual Occurrence since #1119: a start is required and the end is optional (6 of 77 dev periods have none); `rel_type_name` "begins at" and "terminates at". ✅ Create Temporal Entity since #1126: a standalone period, with the same rules |
| Date (D3) | `YYYYMMDD > 1225 > 550571` (date), where the entity's UID is the date itself, e.g. 20261001, named `MM/DD/YYYY` ("10/01/2026"), both definition columns empty | none | Create Date | ✅ since #1125: years 1500–2999 (Archivist's date range); a date whose UID the caller can already see classified is refused, naming it, so no second classification is written (it wrote one per submit, and an "X is a date" sentence). ⚠️ The six older dates are named with two-digit years, and 19460909 "09/09/47" (#1141) |

**Point in time (D1):**
- The point is interned by the name `"<ms>·1000000023"`, and the value by the name `"<ms>"`.
- Relations: 1384 start point of period in time (3917 starting period in time / 3918 start point in time); 1281 end point of period in time (3915 ending period in time / 3916 end point in time).
- **A date is a period, not a point:** 550571 date ⊂ 2064 period in time, "24 hours starting at midnight" (*Formal English* §7.5.3: dates are one-day periods whose UIDs are fixed by rule; a month is `YYYYMM00` and a year `YYYY0000`, as the library's month and year in time use). Dates and millisecond points are separate conventions: nothing links a date to the points (no 1384/1281), and nothing converts between them (#1125).

## Binary facts

| Construct | Canonical triple | Relation (DB name) · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Binary fact | `thing > R > thing`, stored oriented: role 1 on the left. A forward expression (R's name or a 1981 phrase) is stored as written, keeping the author's wording; an inverse expression (a 1986 phrase) with the sides swapped and R's first forward phrase. Both definition columns empty. E.g. "California *has as part* postal area 94610" is stored `postal area 94610 > 1190 "is a part of" > California` | any relation under 2850 except the 1146, 1225, 1726 and 1980 families (with their subtypes); e.g. 1190 assembly relation of a part in a whole individual physical object · 3824 part @1260 / 3826 assembled whole | none | Create Binary Fact | ✅ since #1124: left and right are any kind or individual, picked; a fact with the same relation between the same two things, either way round and whatever its phrase, is refused, naming it. The 13 relations whose library tags are swapped (Clarity2 `SWAPPED_TAGS`, the "shall" and "by definition" relations under 4648, checked one by one) are written the library's way, occurrence first with the inverse-tagged phrase (see "Involvement of a kind"). It wrote status "proposed", a reference, today's dates and an "lh rel rh" sentence |

- **The author says what the fact means.** Past "can this kind of thing play this role", no check can tell which side is which (a wheel and a bicycle can each be a part or a whole); Archivist's dry run checks the roles.
- **Names are not binary facts:** the 1980 family (1980 alias for a term for an object · 4551 something denoted by an alias term / 4552 something denoted by a base term) relates a thing to itself, the name in `lh_object_name`; names get their own form (#1194).

## Kind-level relations

These relations are written only by kind forms, and only a few have a method.

**The kind forms are definition forms (#1110).** A kind form writes what is true by definition for every member: its supertype and definition, and its discriminators. What members only *can* have or do ("can have as aspect a", "can be a component of a", …) is knowledge, not definition (Gellish Modelling Method, Part 1 §5, Part 2 §1.3). It goes through Create Binary Fact; a form for knowledge about an existing kind is later work.

### The definition model of a kind of physical object

What Define Kind of Physical Object writes since #1110 (Gellish Modelling Method, Part 1 §5.1, Part 2 §3.5–3.7). Its sample is "red car" ⊂ car; the full fact spec is on #1110.

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Defining aspect (the kind's own possessed aspect) | For "every red car's colour is red": a new aspect A ("colour of a red car"; the name is editable) with `A > 1146 > 4289 intrinsic aspect`, `kind > 5738 > A`, `colour > 5343 > A`, `A > 5283 > red` | 5738 by definition being possessor of an intrinsic aspect ("has by definition as possible intrinsic aspect a") · 4705 conceptual possessor @2069 / 4620 conceptually possessed @2069. 5343 (below). 5283 by definition being a qualification of an intrinsic aspect ("is by definition qualified as") · 4903 @4902 / 4951 @4902, written aspect first, as the method and the library's 4 facts do. 4289 intrinsic aspect ⊂ role | none | Kind PO (defining aspects), Kind of Occurrence (defining aspects: "every hydraulic lifting's operating principle is hydraulic"), Kind of State (defining aspects: "every overheated state's temperature is hot"), Kind of Information (defining aspects: "every confidential report's confidentiality is confidential") | ✅ since #1110 (it wrote `kind > 5283 > value`); Kind of Occurrence since #1114 (it wrote `NEW > 5283 > aspect` on the kind), Kind of State since #1115 (a state is described by aspects with values, Part 5 §7), Kind of Information since #1116 (information may possess aspects: it is ⊂ 730067), through the same code (Clarity2 `domains/defining-aspect.ts`). The library's "line width" (1660) has the same shape. The value is a qualification (`red > 1726 > colour`), not a subtype. A value the aspect doesn't have yet is added in the same submit: `teal > 1726 > colour`, with an optional definition split as for kinds ("is a colour that …"), the expression Qualify Aspect and `addQualification` write |
| Discriminating aspect of the supertype | `supertype > 5652 > conceptual aspect`, written once: not when the supertype already has it | 5652 conceptual possession of a discriminating aspect ("has subtypes that have as discriminating aspect a") · 4705 @2069 / 4620 @2069 | none | Kind PO, Kind of Occurrence, Kind of State, Kind of Information (with each defining aspect) | ✅ since #1110 (Kind of Occurrence since #1114, Kind of State since #1115, Kind of Information since #1116). "The discriminating aspect shall be specified for the supertype" (Part 2 §3.5). Before #1110 the code was dead (its lookup was stubbed) |
| Defining part | `part kind > 5519 > kind`, with counts when given: `lh_cardinalities` = parts per whole, `rh_cardinalities` = wholes per part, each "min,max" (max "n" = no maximum) | 5519 by definition being an assembly of an individual thing (⊂ 1191, physical objects; "is by definition a possible part of a") · 5491 conceptual part @1191 / 3832 conceptual assembled whole @1191 | none | Kind PO (defining parts) | ✅ Kind PO; the counts since #1110 ("two-lane road (0,1) has by definition as part a (2,2) lane", Part 3A §3.1.3). Kind of Occurrence has no defining parts since #1114: the library has no "by definition" part relation for occurrences (1255 "conceptual composition of an occurrence" is a "can" relation, unused and without phrases), and the form wrote this physical-object one |
| Intended function | `occurrence kind > 5536 > kind` | 5536 by definition being an intended function for a physical object ("is by definition intended to be suitable for a") · 4766 conceptual involving occurrence @4648 / 5690 conceptual mechanism @5689 | none | Kind PO (intended functions) | ✅ since #1110 (it wrote `kind > 5536 > X`, reversed, from a hidden field). 4717 "has as an intended function a" is an intended *role* in this dictionary (⊂ 4714); 5531 is the performer variant. Its forward phrase reads object first ("car is by definition intended to be suitable for a transport"), against its roles, like the other "by definition" involvements (#1146) |
| Role by definition | `player kind > 5343 > role kind` | 5343 by definition being a role of an individual thing (⊂ 4714; "can by definition have a role as a") · @4714 | none | Kind PO (defining roles), Kind of Role (its player: one, optional) | ✅ The library stores its 25 facts role first with the inverse phrase ("line width is by definition a role of a width"); Relica writes the forward reading, and a read over the stored orientation finds only one of the two (#1146). Only 24 of the library's 1,522 roles have it. Archivist's player check reads 4714 exactly, so it doesn't see 5343 yet (#1150) |
| Role of an aspect of something ("pipe diameter") | `NEW > 1146 > 4289 intrinsic aspect` (or a subtype), `aspect kind > 5343 > NEW`, `possessor kind > 5738 > NEW` | 1146, 5343 (above), 5738 (Defining aspect, above) | none | Kind of Role (supertype, player, possessor) | ✅ since #1112. The library's "line width" (1660) has this shape, stored the other way round (#1146). With a possessor, the player must be a kind of aspect (aspect, information or role). Kind PO's defining aspect is the same shape plus a value (5283) |

### Other kind-level relations

| Construct | Canonical triple | Relation · roles | Methods | Forms | Status |
|---|---|---|---|---|---|
| Required roles of a relation kind | `relation kind > 4731 > role kind`, `relation kind > 4733 > role kind` | 4731 / 4733 conceptual first / second required role for members of a subtype of relation · 4806 conceptual requirer of a role in relation @4732 / 4620 conceptually possessed @2069 | `defineRelationKind` | Kind of Relation, Kind of Role (requiring relations) | ✅ A new relation kind inherits both roles from its supertype (closest first; 2850 itself requires 4729 relator / 4824 related) and declares a role only to narrow it: Kind of Relation (#1113) refuses a role that isn't a subtype of the inherited one, from each supertype, or that repeats it. On an existing relation, declare the general role; specificity comes from the filler's classification or a relation subtype. Kind of Role can add a role to an existing relation, which changes it for every user: Archivist uses one role per side and reads role rules from every collection (#1150) |
| How a relation reads | `'phrase' > 1981 > relation kind` (forward: role-1 player, phrase, role-2 player), `'phrase' > 1986 > relation kind` (inverse), as alternative names: the relation on both sides, the phrase in `lh_object_name` | 1981, 1986 (Alternative names) | `addSynonym`, `addInversePhrase` | Kind of Relation (Reads As) | ✅ since #1113: optional, with a warning when missing, and a relation's only alternative names on the form (a synonym is a forward phrase; abbreviations and codes don't apply). Both definition columns empty. A fact's `rel_type_name` is one of these phrases. 764 of the library's 1,522 relation kinds have both |
| Possible role | `player kind > 4714 > role kind` | 4714 conceptual playing of a role by an individual thing · 2078 conceptual player of a role / 2077 conceptually played role | `canPlayRole` (checks the role ⊂ 160170) | none | ✅ Knowledge: the kind forms don't write it (Kind PO since #1110, Kind of Role since #1112); knowledge-modelling forms will (#1100). ✅ Individual PO no longer writes 4714 on an individual (its Roles field is gone since #1117) |
| Possible aspect | `kind > 2069 > aspect kind` | 2069 conceptual possession of an aspect by an individual thing · 4705 conceptual possessor / 4620 conceptually possessed | none (2069 also wires methods to kinds) | none since #1110 | ✅ Knowledge: Create Binary Fact |
| Possible component | `part kind > 1261 > whole kind` | 1261 conceptual composition relation of an individual thing · 3829 conceptual component / 3830 conceptual whole | none | none since #1110 | ✅ Knowledge: Create Binary Fact |
| Possible connection | `kind > 1407 > kind` | 1407 conceptual connection relation · 4038 conceptually connected from / 4039 conceptually connected to | none | none since #1110 | ✅ Knowledge: Create Binary Fact |

## Method-side problems

These are recorded here and fixed in their own issues:

| Problem | Owner |
|---|---|
| `addQuantitativeAspect` writes `value > 1726 > 928234` without a dup guard. `setValue` has one; on dev, the 89 values quantities use carry 123 such facts, 34 of them duplicates ("0" has 14) | #1138 |
| `setOccurrencePoint` mints a new point per call, not the interned point (D1) | #1139 |
| `addInvolvement` is mounted on physical object 730044 as well as occurrence; invoked on a physical object it writes the object first | #792 |
| `setOccurrenceEnd` reads `$self > 4872 > *` without `=`, so the 4872 cone would match 5078/5080/5082 (0 facts today) | #1140 |
| Data: 4 values reached by 5020 are 1146 subtypes of the aspect kind, not 1726 qualifications, so `requalify` can't replace them; 17 periods (15 with a begin and end) are the period of nothing; 11 `testSystemFlag` test methods | #1141 |
| Method facts leave `rel_type_name` and other name columns empty | #1109 |

## Checking orientation

This lists each relation's required roles, closest-first up the 1146 chain, and the ancestor that declares them (read-only):

```sql
WITH RECURSIVE r(uid) AS (VALUES (5083::bigint) /* , … */),
chain(rel, anc, lvl, path) AS (
  SELECT uid, uid, 0, ARRAY[uid] FROM r
  UNION ALL SELECT c.rel, f.rh_object_uid, c.lvl + 1, c.path || f.rh_object_uid FROM chain c
  JOIN facts f ON f.lh_object_uid = c.anc AND f.rel_type_uid = 1146 AND f.rh_object_uid <> c.anc
  WHERE c.lvl < 30 AND NOT f.rh_object_uid = ANY(c.path))
SELECT DISTINCT ON (c.rel, f.rel_type_uid) c.rel, f.rel_type_uid AS slot, f.rh_object_uid AS role,
       f.rh_object_name, c.anc AS declared_on
FROM chain c JOIN facts f ON f.lh_object_uid = c.anc AND f.rel_type_uid IN (4731, 4733)
ORDER BY c.rel, f.rel_type_uid, c.lvl, f.fact_uid;
```

Role-1 (4731) is the left-hand side and role-2 (4733) the right-hand side. A relation's phrases are self-referential 1981/1986 facts (`rel > 1981 > rel`, phrase in `lh_object_name`).

[`modelling-expressions.check.sql`](modelling-expressions.check.sql) checks every relation on this page (UID, DB name, both roles and where they're declared) against the database. It prints only mismatches, so no rows means the page is current:

```sh
docker exec -i postgres psql -U postgres -d postgres < docs/dev/modelling-expressions.check.sql
```

## Related

- Clarity2 `AODF.md`, "Form payloads": the payload each form sends.
- `systema-relica-ctx/quintessential-envelope-spec.md` §10 (the context repo): the storage orientation of the method envelope.
- `systema-relica-ctx/gellish-modelling-method-notes.md` (the context repo): what the Gellish Modelling Method (Parts 1–9) says about defining each kind of thing, checked against this dictionary.

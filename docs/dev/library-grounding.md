# Grounding the Gellish 2020 library

Every kind Relica loads must reach 730000 "anything" through 1146 and 1726 facts: the
taxonomy caches, categories and method dispatch are built from that chain, and a delete or
edit may not cut a thing off (the no-cut-off rule). The July 2020 release, loaded as
`gellish:import` writes it, leaves about 1,100 things cut off: they hang below dead ends,
kinds that have no supertype of their own, and below one loop. This page records how they
were grounded (#19), and lists what to report to Andries van Renssen.

`docs/dev/library-grounding.check.sql` checks it on an install (0 rows when grounded):

    docker exec -i postgres psql -U postgres -d postgres < docs/dev/library-grounding.check.sql

## What was done

- **The loop.** The release states both 190152 terminating ⊂ 194560 ending (fact 1192846)
  and ending ⊂ terminating (fact 1195634), each the other's only supertype, so the 69 kinds
  of failure, trip and loss below them had no lineage. The import leaves out 1195634
  (`packages/prism/src/gellish-import/corrections.ts`); ending is made a kind of 193437
  acting, its 2012 supertype ("activity" in 2012).
- **The dead ends.** 94 dead ends that library facts mention get one curated supertype each,
  in `seed_xls/900_library taxonomy closure, Relica-authored (#19) - Dictionary-Taxonomy.xlsx`:
  status proposed, author `Relica (#19)`, the reason in Remarks, in the library collection
  most of the facts below the dead end use. The tables below list them; the file is written
  by a generator from a reviewed table (both in a private repository, not published here).
- **The 2012 closure file is gone.** `900_library taxonomy closure, Relica-authored (#1049)`
  patched the 2012 library. On 2020, 44 of its 48 rows defined things the release no longer
  has, one repeated release fact 1571993 and one (scope ⊂ extent) contradicted 2020's scope ⊂
  description. The two still needed moved into the #19 file: 102000518 contactor size ⊂ 551034
  size, and 790368 draft 1726 790616 document content status.
- **Relica's own seeds name 2020 kinds (#21).** Seeds 099 and 199 used sixteen 2012
  occurrence kinds 2020 renumbered (193505 destruction is 190936 destroying, 193769 repair
  is 190138 repairing …), which the check listed as known dead ends. #21 re-pointed those
  rows, so it lists none, and a `relica-dead-end` now means a seed names something the
  library doesn't define.

The curated supertypes keep each kind in one quintessential category where there was a
choice (`docs/dev/non-nesting-kinds.check.sql`). Three kinds that become visible once their
supertypes are grounded sit in two categories by the library's own facts (190564 chemical
cleaning and 587946 mechanical cleaning: occurrence and role; 586698 external leakage:
aspect and occurrence); they are decided with the other accepted ones (#20).

## Not done here

- **Kinds C3 can't order.** 4838 qualitative bounding of an aspect, 1772 positioning in a
  property space, three equipment kinds (100032 crystalliser, 520073 cyclone separator,
  520084 distillation column) and the kinds below them reach 730000, but their supertypes
  can't be put in one order C3 accepts. That is Relica's ordering meeting multiple
  inheritance, not a gap in the library. Since #46 Archivist gives them a fallback lineage
  (the kind first, every kind before its supertypes, Relica's parent order otherwise; see
  `packages/archivist/AODF.md`, "Kinds C3 can't order"), and the rebuild lists them as
  `c3Fallbacks`.
- **Kinds placed through 1146's subtypes.** Eight manufacturer's products are placed only by
  5396 "is a model of", which the caches don't read: #45.

## For van Renssen

- Fact 1195634 (ending ⊂ terminating) contradicts fact 1192846 (terminating ⊂ ending).
- The 28 replaced kinds below: library facts in other files still point at the old UID, so
  the old and new kind are two concepts with one name. Merging them would re-point those facts.
- Every other dead end below: its supertype fact is missing.

## The curated supertypes

### Replaced kinds (26)

Gellish 2020 has a same-named kind under another UID, and library facts still point at the old one. The old UID is made a kind of its replacement, so everything below it is found under the replacement too. For van Renssen: merge the two.

| Old UID | Name | Replacement |
|---|---|---|
| 190168 | processing | 193424 processing |
| 194447 | functioning | 191392 functioning |
| 790565 | extent of being observed | 790281 extent of being observed |
| 193804 | cooling | 190770 cooling |
| 585265 | titanium | 280207 titanium |
| 553886 | flow characteristic | 551288 flow characteristic |
| 193830 | monitoring | 191756 monitoring |
| 552563 | absolute activity | 552737 absolute activity |
| 193466 | combining | 190654 combining |
| 492317 | information system | 370302 information system |
| 585116 | natural rubber | 280134 natural rubber |
| 851216 | continuous rotational speed | 851214 continuous rotational speed |
| 851469 | required lifting capacity of a maintenance lift | 850856 required lifting capacity of a maintenance lift |
| 102002429 | output voltage | 850681 output voltage |
| 103007055 | moveability | 640355 moveability |
| 193539 | firing | 191272 firing |
| 193785 | manufacturing | 192505 manufacturing |
| 41385 | cable ladder | 250056 cable ladder |
| 42162 | transportation system | 670115 transportation system |
| 42268 | electric lamp | 251310 electric lamp |
| 42462 | clip | 520059 clip |
| 43954 | switch | 251116 electrical switch |
| 500145 | powder | 400145 powder |
| 790148 | vapour | 790138 vapour |
| 851154 | mechanical contact shaft seal | 851136 mechanical contact shaft seal |
| 851306 | minimum output power | 851305 minimum output power |

### Replaced kinds, under the replacement's supertype (2)

The same, but the replacement isn't a good supertype (a UID the release uses twice, #44, or also under a role), so the old UID takes the replacement's supertype.

| UID | Name | Supertype | Note |
|---|---|---|---|
| 340185 | pin | 340118 fastener | the same-named 341048 pin is a UID the release uses twice (#44), so that kind's supertype |
| 45140 | rung | 40201 support structure | the same-named 520669 is also under application (a role) |

### The 2012 supertype (10)

Its Gellish 2012 supertype, which 2020 still has (under its 2020 name where it changed).

| UID | Name | Supertype | Note |
|---|---|---|---|
| 193549 | heat treatment | 193630 treatment |  |
| 193630 | treatment | 193424 processing | 2012 parent "process", renamed "processing" in 2020 |
| 194560 | ending | 193437 acting | operator decision (cycle); 2012 parent "activity", renamed "acting" |
| 5528 | function | 5529 performed | 2012 parent "being performed", renamed "performed" |
| 193277 | act | 193437 acting | 2012 parent "activity" |
| 552781 | at end | 790262 location |  |
| 552782 | at side | 790262 location |  |
| 193685 | translation | 193629 transformation | below it: protein translation |
| 194367 | modification | 193437 acting | 2012 parent "activity" |
| 911088 | modulus function | 910786 arithmetic function |  |

### The 2012 supertype's replacement (9)

Its 2012 supertype is gone in 2020; the 2020 kind that took its place (2020 turned many 2012 nouns into gerunds).

| UID | Name | Supertype | Note |
|---|---|---|---|
| 193537 | failure | 190152 terminating | 2012: ⊂ termination ⊂ ending; 2020 has no "termination", its gerund is terminating |
| 193418 | operation | 191861 performing | 2012: ⊂ performance (gone); below it: boolean operation, coordinate operation |
| 193486 | conversion | 190767 converting | 2012: ⊂ changing; 2020's gerund is converting (⊂ changing) |
| 193574 | movement | 191763 moving | 2012: ⊂ occurrence |
| 193629 | transformation | 192371 transforming | 2012: ⊂ conversion |
| 193590 | production | 191949 producing | 2012: ⊂ making |
| 193617 | selection | 192155 selecting | 2012: ⊂ choosing |
| 193724 | test | 190155 testing | 2012: ⊂ act |
| 194900 | division | 191010 dividing | 2012: ⊂ separation; below it: cell division |

### Intrinsic aspects (17)

An intrinsic aspect kind ("is by definition an intrinsic X"), placed where the library places most of its siblings with the same fact: 4289 intrinsic aspect, or 3824 part.

| UID | Name | Supertype | Note |
|---|---|---|---|
| 521060 | diameter of a tank | 4289 intrinsic aspect | by definition an intrinsic diameter; 86 such siblings sit under 4289 |
| 103017232 | schedule of body | 4289 intrinsic aspect |  |
| 102001977 | excitation current | 4289 intrinsic aspect |  |
| 103017234 | schedule of branch | 4289 intrinsic aspect |  |
| 103017235 | schedule of hub | 4289 intrinsic aspect |  |
| 102000102 | input voltage | 4289 intrinsic aspect |  |
| 103017164 | face finish of flange | 4289 intrinsic aspect |  |
| 851846 | coating of a shell and heads and nozzles assembly | 3824 part | by definition an intrinsic coating; siblings: part 4, intrinsic aspect 2 |
| 851918 | heat tracing of a shell and heads and nozzles assembly | 3824 part | by definition an intrinsic tracing; 52 siblings under part |
| 851933 | insulation material of a shell and heads and nozzles assembly | 3824 part | 61 siblings under part, 26 under intrinsic aspect |
| 103017233 | schedule of body end | 4289 intrinsic aspect |  |
| 103017508 | wall thickness of body | 4289 intrinsic aspect |  |
| 851843 | coating of a collection of tubes | 3824 part |  |
| 851917 | heat tracing of a shell | 3824 part |  |
| 851934 | insulation material of a channel | 3824 part |  |
| 852258 | steam out allowance of a shell | 4289 intrinsic aspect | 54 siblings under intrinsic aspect |
| 852359 | wiremesh demister of a shell and heads and nozzles assembly | 3824 part |  |

### Roles (16)

A role kind ("is by definition a role of a X", or "a usage of a X"), placed where the library places most of its siblings: 990104 manufacturer for "manufacturer of …", 553812 application for roles of equipment, 3824 part, or 4289 intrinsic aspect for "shape of …".

| UID | Name | Supertype | Note |
|---|---|---|---|
| 340566 | shape of a pin or nail | 4289 intrinsic aspect | by definition a role of a shape; siblings "shape of …" sit under 4289 |
| 851437 | manufacturer of a starter motor | 990104 manufacturer | by definition a role of a manufacturer |
| 102001151 | manufacturer of a starter | 990104 manufacturer |  |
| 131954 | crankshaft bearing | 553812 application | by definition a role of a bearing; 12 of 14 siblings under application |
| 150103 | electric motor cooling fan | 553812 application | by definition a role of a fan |
| 340570 | shape of head | 4289 intrinsic aspect |  |
| 400220 | sacrificial anode | 553812 application | by definition a usage of an anode; 207 of 240 such kinds under application |
| 862132 | manufacturer of a silencer | 990104 manufacturer |  |
| 102001146 | manufacturer of a hydraulic pump | 990104 manufacturer |  |
| 102001867 | cup of a bearing | 3824 part | as "cone of a bearing" is |
| 102002206 | manufacturer of a driven end bearing | 990104 manufacturer |  |
| 102002207 | manufacturer of a non-driven end bearing | 990104 manufacturer |  |
| 131420 | auxiliary pump | 553812 application | by definition a role of a pump; 137 siblings under application |
| 131929 | drinking water pump | 553812 application |  |
| 851421 | manufacturer of an air filter | 990104 manufacturer |  |
| 862131 | manufacturer of an air cooler | 990104 manufacturer |  |

### Chosen by hand (14)

No 2012 supertype, no replacement and no library pattern: chosen by hand, keeping a single category (2020 makes component and facility roles, so neither is used for a physical object).

| UID | Name | Supertype | Note |
|---|---|---|---|
| 43063 | block | 730063 artefact | below it: brick, keystone, masonry block, seating block; building element 40020 is a component, which 2020 makes a role |
| 41848 | roofing material | 730063 artefact | below it: bituminous roofing, polymer roofing; 2020 has no building material kind |
| 5952 | role of a person | 5707 role of a physical object | is by definition a role of a person; below it: engineer, firefighter, pipe fitter |
| 44789 | roof insulation slab | 42109 insulation slab |  |
| 44790 | floor insulation slab | 42109 insulation slab |  |
| 44823 | wall cladding | 400006 cladding | below it: glass/metal/plastic/stone panel wall covering |
| 41790 | roof slate | 42048 tile | as shingle; roof element 44335 is a component (a role in 2020), and roof covering 40157 is under the occurrence "covering" |
| 40160 | roof covering layer | 11074 covering layer |  |
| 44824 | wall covering on insulating intermediate layer | 40218 wall covering |  |
| 11442 | pipe flange gasket | 340039 gasket |  |
| 41569 | gutter | 41373 cable carrier | below it: floor cable duct (the electrical sense; the same-named 520405 is a trough) |
| 42917 | image recording system | 42915 recording system |  |
| 45039 | insulation | 400028 insulation material | below it: electricity insulation |
| 45167 | depot | 700000 site | below it: refuse dump; the same-named kinds are under storage facility and parking, which 2020 makes roles |

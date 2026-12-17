# MDR-003: A number's UID is its written value

**Date**: 2026-12-08  
**Status**: Decided  
**Decision Maker**: Marc  
**Context**: The move to text UIDs and the Gellish 2020 library (#12, measured in #14, built in #28). Until now a number was an ordinary thing with a UID from the sequence, found by its name among the values of 928234 "rational number with two decimals" (MDR-002 decision 6). Gellish 2020 identifies each number by its value instead: "3.4" is `#34E-1`.

## Decision

A number's UID is computed from how the number is written, the way Gellish 2020 does it. It is never handed out by a sequence, and a number is never looked up by its name.

1. **The canonical form.** A number's UID is:
   - `#`;
   - a `-` when the number is below zero;
   - the digits as written, with the decimal point removed and leading zeros dropped;
   - `E-n` when the number is written with n decimals.

   | written | UID | | written | UID |
   |---|---|---|---|---|
   | 3.4 | `#34E-1` | | 0 | `#0` |
   | 3.40 | `#340E-2` | | 0.5 | `#5E-1` |
   | -10.1 | `#-101E-1` | | 0.0 | `#0E-1` |
   | 42 | `#42` | | 0.000001 | `#1E-6` |
   | 1000000 | `#1000000` | | -7 | `#-7` |

2. **Trailing zeros count.** 3.4 and 3.40 are two things. They are values of different kinds, as in Gellish. Nothing rounds a number or pads it.
3. **Integers are plain, powers of ten too.** There is no `E+`. Gellish 2020 writes seven numbers that way, the powers of ten from a million up (`#1E+6` … `#1E+24`); here a million is `#1000000`, which 2020 also has.
4. **There is no negative zero**, and no leading zero: `#-0`, `#007` and `#3E-01` aren't UIDs.
5. **One number, one UID.** `uidSchema` accepts a `#` number in this form only, so every contract refuses the other writings, as it refuses the digit UID "007". Written text and UID map one to one.
6. **A number has at most 40 digits and 99 decimals.**
7. **Accepted text is strict.** The text a method or form takes for a number must be plain decimal text that is its own canonical writing. `+3`, `.5`, `5.`, `007`, `1,000`, `1e6`, `1/2` and `-0` are refused with a message saying how to write a number; none is tidied into one. Only surrounding spaces are dropped, and only by the binding function that reads a method's parameter.
8. **The kind follows from the UID**, with no exception among Gellish 2020's 6,292 classified numbers:

   | written as | kind |
   |---|---|
   | a positive integer | 920245 natural number |
   | zero or a negative integer | 920005 integer number |
   | one to four decimals | 928233, 928234, 928235, 928236 rational number with one, two, three, four decimals |
   | five decimals or more | 920008 rational number |

   A number has exactly one kind. `#34E-1 > 1726 > 928234` is refused: 3.4 has one decimal.
9. **A number's name is its written text**: `#340E-2` is named "3.40". Gellish 2020 names 43 of its numbers another way ("3 2/8", "1,000,000"); a stored name like that stays, and Submit's check accepts it beside the written text.
10. **A number's 1726 fact is written only when the caller can't see one**, the rule dates follow (MDR-002 addendum on dates). The number itself is the same thing for everyone, since its UID is its value; a person who can't see its classification gets one in their own collection.
11. **A quantity points straight at the number**: `aspect > 5025 > #34E-1`, the unit on that fact. This replaces MDR-002 decision 6 (every quantity's value a value of 928234, found by its text).
12. **A `#` UID is a value by its shape.** Archivist types it as a value, and as its kind's individual for role checks, before the number has any stored fact.
13. **Value order is a helper, not the UID order.** `compareNumberUids` orders numbers by value, exactly; numbers equal in value come in the order of decimals written (3.4 before 3.40). `compareUids` and `uidOrderSql` keep their stable "lowest UID first" order, which puts `#` numbers last. There is no SQL value order until something needs one.

## Why

- **It is how the library does it.** 6,286 of Gellish 2020's 6,296 number UIDs are already in this form (a test round-trips every one). The other ten are the seven powers of ten and three typos.
- **No lookup by name.** Finding a number by its text depends on which collections the caller sees, on which kind it was first made under, and on a duplicate check each method had to remember. A computed UID has none of those: the same text gives the same thing, for everyone, with no query.
- **One UID per number has to hold at the boundary.** If `#1E+6` and `#1000000` were both accepted, the same million could be stored twice and nothing would notice. Refusing the other writings in `uidSchema` costs nothing now: no data exists yet in this form.
- **Strict text, because a UID is at stake.** Tidying ".5" into "0.5" looks harmless, but "5.0" and "5" are different things, so a rule that tidied would have to decide which one the caller meant. Refusing leaves that with the caller.
- **The kind rule removes a choice.** Before, every quantity's value went under 928234 whatever its precision, and `setBlockShape` used 920008 for the same reason in reverse, so one number could exist under two kinds.

## Details

- **The helper**: `packages/types/src/number-uids.ts` (`numberUidOf`, `writtenTextOf`, `numberKindOf`, `canonicalNumberUid`, `numberPartsOf`, `decimalsOf`, `compareNumberUids`), kinds in `NUMBER_KINDS`. It also reads Gellish's own `#1E+6`, so the 2020 importer (#18) can turn it into `#1000000`. See [`uid-predicates.md`](../uid-predicates.md).
- **The shape**: `NUMBER_UID` in `packages/types/src/uid.ts`, `^#(?:0|-?[1-9][0-9]{0,39})(?:E-[1-9][0-9]?)?$`, kept to what JavaScript and Postgres read alike. Its SQL twin is `isNumberUidSql`.
- **The round trip**: `packages/types/src/__tests__/gellish-2020-numbers.test.ts`, over a fixture of 2020's 6,296 number UIDs and their kinds.
- **Methods**: the binding functions `numberOf($text)` and `numberKindOf($text)` give a method body the number and its kind. `addQuantitativeAspect` and `setValue` use them. A text that isn't a number fails the call before anything is written; `setValue` used to skip silently (#859).
- **Submit's check**: a `#` number is named by its written text or a stored name, plays roles as its kind, and its 1726 must point at that kind.
- **A JSON number loses its trailing zeros** before Relica sees it (3.40 arrives as 3.4). A caller who means 3.40 sends the text "3.40".
- **The Modelling forms** (#31): Individual Aspect, and the aspect rows of Individual Physical Object and Individual State, write a number by its `#` UID from the text as typed (`numberUidOf`, `numberKindOf`), with its 1726 only when the caller sees none, and refuse a text that isn't a plain decimal number with `howToWriteNumber`'s advice.

**Not changed by this decision, and still done the old way until their own issues:**

- `setBlockShape` writes lengths as values of 920008 found by name (MDR-002 decision 59);
- a point in time's millisecond value is a value of "time in milliseconds", not a `#` number (MDR-001);
- the number values already in Relica's seed files keep their sequence UIDs.

## Trade-offs

- **"5" and "5.00" are different things.** A reader who wants every aspect valued 5 has to compare by value (`compareNumberUids`), not by UID. That is Gellish's model, and it keeps what the author wrote.
- **A number's kind now varies with how the caller writes it.** A population written "12000" is a natural number; a temperature written "72.4" has one decimal. Nothing that reads a quantity depends on the kind being 928234, but anything that listed "the values of 928234" to find quantities no longer finds them all.
- **MDR-002's "928234 holds values of any precision" trade-off is gone**, and with it the idea of rounding quantity values to two decimals (#1199 in the old tracker).
- **Old and new numbers coexist for a while.** Until the forms and `setBlockShape` change and the seeds' numbers are converted, the same value can exist once as a `#` number and once as an old named value.
- **No SQL value order.** Sorting numbers by value in a query needs a cast that is only safe on canonical UIDs; it waits for a use.

## Related

- [`uid-predicates.md`](../uid-predicates.md): the UID predicates and the number helper
- [`modelling-expressions.md`](../modelling-expressions.md): "Aspects of individuals"
- MDR-002 decision 6 and its 928234 trade-off, which this replaces
- Issues: #28 (this), #14 (the measurement), #18 (the 2020 importer), #30, #31 and #34 (Archivist, Clarity2 and the seed loader on text UIDs)

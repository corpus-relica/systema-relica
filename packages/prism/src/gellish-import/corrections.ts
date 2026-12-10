/**
 * Every decision the Gellish 2020 import makes by hand, with its reason
 * (#18). The general rules (thousands dots, dates, `#` numbers, rows with
 * no fact UID, fact UIDs used twice) are in cells.ts and rows.ts; this file
 * holds only what one particular row or cell of the July 2020 release
 * needs. Each entry is checked against the release: one that matches no
 * row stops the import, so a later release can't be imported with stale
 * decisions; write that release's own (ImportDecisions) instead.
 */

/** A row the import adds: its cells by column id (the fact UID is given by the import). */
export interface AddedRow {
  reason: string;
  cells: Record<string, string>;
}

/** Everything decided by hand for one release. */
export interface ImportDecisions {
  /** Which release the decisions were made for, named in a refusal. */
  release: string;
  cellCorrections: CellCorrection[];
  skippedFacts: Record<string, string>;
  collectionRenumbering: Record<string, { uid: string; reason: string }>;
  addedRows: AddedRow[];
}

/** The issue whose import adds and moves rows: its negative temps are -(18000 + n). */
export const IMPORT_ISSUE = 18;

/** A cell the release gets wrong, fixed in every UID column of one fact. */
export interface CellCorrection {
  factUid: string;
  from: string;
  to: string;
  reason: string;
}

const CELL_CORRECTIONS: CellCorrection[] = [
  {
    factUid: "1927997",
    from: "#1.490E-3",
    to: "#1490E-3",
    reason:
      "a typo: the number is named 1.490 and is a rational number with three decimals, which MDR-003 writes #1490E-3",
  },
  {
    factUid: "1927998",
    from: "#1.740E-3",
    to: "#1740E-3",
    reason:
      "a typo: the number is named 1.740 and is a rational number with three decimals, which MDR-003 writes #1740E-3",
  },
  {
    factUid: "1928826",
    from: "#225E-4-2",
    to: "#225E-2",
    reason:
      "a typo: the row makes '2 4/16' a synonym of 2.25, the number #225E-2, which the release already has",
  },
  {
    factUid: "1790249",
    from: "1.910.686",
    to: "",
    reason:
      "a successor on a current (accepted) fact: a seed loads current facts only, and seed 030 blanked the same cell (#1453)",
  },
];

/** Rows left out by hand: fact UID → reason. */
const SKIPPED_FACTS: Record<string, string> = {
  "1700178":
    "a synonym with no name: the alias cell (101) is empty, so the row names nothing",
  "1700312":
    "a synonym with no name: the alias cell (101) is empty, so the row names nothing",
  "1700319":
    "a synonym with no name: the alias cell (101) is empty, so the row names nothing",
  "1700322":
    "a synonym with no name: the alias cell (101) is empty, so the row names nothing",
  "3706379":
    "a demo company (Raab-Karcher), an individual in a dictionary of kinds that no other fact mentions",
  "3706380":
    "a demo company (IB), an individual in a dictionary of kinds that no other fact mentions",
  "3706381":
    "a demo company (EZ-base), an individual in a dictionary of kinds that no other fact mentions",
};

/**
 * Collection UIDs the loader can't take as written. The seed loader reads
 * any UID below 1000 as a file-local temp (seed-uid.ts), so collection 100
 * ("domeinwoordenboek Wegen", 12 facts in roles of aspects) would become a
 * new collection that nothing defines. It gets a free library UID next to
 * the release's other undefined collections (862232, 862233), and a
 * definition (ADDED_ROWS).
 */
const COLLECTION_RENUMBERING: Record<string, { uid: string; reason: string }> =
  {
    "100": {
      uid: "862235",
      reason:
        "UIDs below 1000 are seed temps to the loader; 862235 is unused in the release, next to the other undefined collections 862232 and 862233",
    },
  };

/**
 * Rows the import adds: the definitions of collections the release uses
 * but never defines. Prism setup makes public only the collections
 * classified as 970178 (setup.service.ts populatePublicCollectionElements),
 * so without these about 33,000 facts would load and be visible to nobody.
 * Written the way the release defines its 71 other collections (e.g. fact
 * 1495396), in collection 970267, by Relica, status proposed.
 */
const collectionDefinition = (uid: string, name: string, about: string) => ({
  "69": "910036",
  "54": "English",
  "71": "193012",
  "16": "information management",
  "2": uid,
  "101": name,
  "60": "1225",
  "3": "is classified as a",
  "15": "970178",
  "201": "collection of ideas",
  "65": `each of which is a fact about ${about}.`,
  "4": `is a collection of ideas each of which is a fact about ${about}.`,
  "8": "proposed",
  "12": "Relica (#18)",
  "13": "Gellish 2020 import: the release uses the collection and doesn't define it",
  "50": "970267",
  "68": "facts about kinds of information",
});

const ADDED_ROWS: AddedRow[] = [
  {
    reason:
      "defines collection 862232, used by 32,310 facts and defined nowhere in the release",
    cells: collectionDefinition(
      "862232",
      "facts about intrinsic aspects",
      "one or more intrinsic aspects",
    ),
  },
  {
    reason:
      "defines collection 862233, used by 688 facts and defined nowhere in the release",
    cells: collectionDefinition(
      "862233",
      "facts about aspects at a location",
      "one or more aspects at a location",
    ),
  },
  {
    reason:
      "defines collection 862235 (100 in the release), used by 12 facts and defined nowhere",
    cells: collectionDefinition(
      "862235",
      "domeinwoordenboek Wegen",
      "one or more kinds of things in the road domain",
    ),
  },
];

/** The decisions for the July 2020 release, the one Relica's seeds come from. */
export const JULY_2020: ImportDecisions = {
  release: "Gellish English dictionary, July 2020",
  cellCorrections: CELL_CORRECTIONS,
  skippedFacts: SKIPPED_FACTS,
  collectionRenumbering: COLLECTION_RENUMBERING,
  addedRows: ADDED_ROWS,
};

/** No hand decisions: for a release they weren't made for (and for tests). */
export const NO_DECISIONS: ImportDecisions = {
  release: "no release",
  cellCorrections: [],
  skippedFacts: {},
  collectionRenumbering: {},
  addedRows: [],
};

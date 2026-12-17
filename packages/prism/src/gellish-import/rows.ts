/**
 * What happens to one row of the release (#18): it is written to its own
 * file, moved to the import's own file (where the loader gives it a new
 * fact UID), or left out. Decided on the converted cells, in load order,
 * so "first" means first as the loader would load it.
 */
export type RowFate =
  | { fate: "keep" }
  | { fate: "move"; kind: MoveKind; reason: string }
  | { fate: "skip"; kind: SkipKind; reason: string };

export type SkipKind =
  | "ignored-status"
  | "by-hand"
  | "incomplete"
  | "same-fact";
export type MoveKind = "no-fact-uid" | "fact-uid-taken";

/** Where a row came from: the release file and its row number. */
export interface Origin {
  file: string;
  row: number;
}

/** The cells a fate is decided on, converted. */
export interface RowKey {
  factUid: string;
  lh: string;
  rel: string;
  rh: string;
  /** The left-hand name (101): what tells two name facts of one thing apart. */
  lhName: string;
  status: string;
}

/**
 * Van Renssen's statuses the Gellish Communicator skips. The seed loader
 * itself refuses only replaced, history and deleted, which the release
 * doesn't use; accepted, proposed and issue load as they are.
 */
const IGNORED_STATUSES = new Set(["ignore", "ignore inherited"]);

/**
 * What makes two rows the same fact: the relation between the same two
 * things, plus, when a thing is related to itself (its names: synonyms,
 * codes, inverse phrases …), the name, as Archivist decides duplicates (#810).
 */
const tripleOf = (k: RowKey) =>
  k.lh === k.rh
    ? `${k.lh} ${k.rel} ${k.rh} ${k.lhName.trim()}`
    : `${k.lh} ${k.rel} ${k.rh}`;
const where = (o: Origin) => `${o.file} row ${o.row}`;

/**
 * Decides each row's fate, remembering the fact UIDs and triples it has
 * kept. One instance runs over the whole release, file after file.
 */
export class RowRules {
  private readonly factUids = new Map<string, { triple: string; at: Origin }>();
  private readonly triples = new Map<string, { factUid: string; at: Origin }>();
  /** Facts the release states twice under different fact UIDs, for the log. */
  readonly repeatedTriples: {
    triple: string;
    first: { factUid: string; at: Origin };
    again: { factUid: string; at: Origin };
  }[] = [];
  /** Skipped-by-hand entries that matched a row. */
  readonly usedSkips = new Set<string>();

  /** `skippedFacts`: fact UID → why the row is left out (ImportDecisions). */
  constructor(private readonly skippedFacts: Record<string, string> = {}) {}

  decide(key: RowKey, at: Origin): RowFate {
    const status = key.status.trim().toLowerCase();
    if (IGNORED_STATUSES.has(status)) {
      return {
        fate: "skip",
        kind: "ignored-status",
        reason: `status "${key.status.trim()}": the Gellish Communicator skips these rows`,
      };
    }
    if (
      key.factUid &&
      Object.prototype.hasOwnProperty.call(this.skippedFacts, key.factUid)
    ) {
      this.usedSkips.add(key.factUid);
      return {
        fate: "skip",
        kind: "by-hand",
        reason: this.skippedFacts[key.factUid],
      };
    }
    const missing = [
      ["left-hand object", key.lh],
      ["relation", key.rel],
      ["right-hand object", key.rh],
    ]
      .filter(([, v]) => v === "")
      .map(([name]) => name);
    if (missing.length > 0) {
      return {
        fate: "skip",
        kind: "incomplete",
        reason: `no ${missing.join(", no ")}: a fact needs both objects and a relation`,
      };
    }

    const triple = tripleOf(key);
    if (key.factUid === "") {
      this.noteTriple(triple, "(new)", at);
      return {
        fate: "move",
        kind: "no-fact-uid",
        reason: "no fact UID: the loader gives it a new one",
      };
    }
    const earlier = this.factUids.get(key.factUid);
    if (earlier) {
      if (earlier.triple === triple) {
        return {
          fate: "skip",
          kind: "same-fact",
          reason: `the same fact as fact ${key.factUid} in ${where(earlier.at)}`,
        };
      }
      this.noteTriple(triple, "(new)", at);
      return {
        fate: "move",
        kind: "fact-uid-taken",
        reason: `fact UID ${key.factUid} is already a different fact (${where(earlier.at)}): the loader gives this one a new fact UID`,
      };
    }
    this.factUids.set(key.factUid, { triple, at });
    this.noteTriple(triple, key.factUid, at);
    return { fate: "keep" };
  }

  /** Where the release already states this fact, if it does. */
  stated(key: RowKey): { factUid: string; at: Origin } | undefined {
    return this.triples.get(tripleOf(key));
  }

  private noteTriple(triple: string, factUid: string, at: Origin) {
    const first = this.triples.get(triple);
    if (first) {
      this.repeatedTriples.push({ triple, first, again: { factUid, at } });
    } else {
      this.triples.set(triple, { factUid, at });
    }
  }
}

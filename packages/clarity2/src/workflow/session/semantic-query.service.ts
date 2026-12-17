import type {
  EntityRef,
  OptionRef,
  ReadContext,
  SuggestionQueryId,
} from "@relica/types";
import { Uid } from "@relica/types";

/** Runs GEL on the graph, in the caller's collections (#990). */
export interface KGQueryDelegate {
  executeGEL(
    patterns: string[],
    /** The GEL placeholder's number (the N of ?N): not a UID. */
    placeholder: number,
    readContext: ReadContext,
  ): Promise<EntityRef[]>;
}

/** A kind's ancestors on the taxonomy spine, nearest first. */
export interface AncestorSource {
  getAncestors(uid: Uid, visibleCollections: Uid[]): Promise<Uid[]>;
}

/** What a suggestion query knows about the frame asking. */
export interface SuggestionContext {
  /** The frame's picked supertypes (stored entities). */
  supertypes: EntityRef[];
}

/** At most this many suggestions per field. */
export const MAX_SUGGESTIONS = 25;

/** How far up the spine a suggestion looks. */
const MAX_ANCESTORS = 6;

/** has subtypes that have as discriminating aspect a */
const DISCRIMINATING_ASPECT = "5652";
/** can by definition possibly play a role as a (player first; the library stores it role first) */
const ROLE_BY_DEFINITION = "5343";

/**
 * The named queries whose results a step offers first (#1169): small,
 * meaningful lists (the aspects a supertype's subtypes are told apart by)
 * instead of every kind in a category, which a search handles.
 */
export class SemanticQueryService {
  constructor(
    private readonly kg: KGQueryDelegate,
    private readonly ancestors: AncestorSource,
  ) {}

  async suggest(
    query: SuggestionQueryId,
    context: SuggestionContext,
    readContext: ReadContext,
  ): Promise<OptionRef[]> {
    if (!context.supertypes.length) return [];
    switch (query) {
      case "discriminating-aspects-of-supertypes":
        return this.alongTheSpine(
          context,
          readContext,
          (uid) => [[`${uid} > =${DISCRIMINATING_ASPECT} > ?1`]],
          (kind) =>
            kind.name
              ? `${kind.name} tells its subtypes apart by it`
              : "a kind above the supertype tells its subtypes apart by it",
        );
      case "roles-of-supertypes":
        return this.alongTheSpine(
          context,
          readContext,
          (uid) => [
            [`${uid} > =${ROLE_BY_DEFINITION} > ?1`],
            [`?1 > =${ROLE_BY_DEFINITION} > ${uid}`],
          ],
          (kind) =>
            kind.name
              ? `every ${kind.name} can play it`
              : "every kind above the supertype can play it",
        );
      default:
        return [];
    }
  }

  /**
   * Ask about each supertype and its ancestors, nearest first, and keep the
   * first reason each result was found for.
   */
  private async alongTheSpine(
    context: SuggestionContext,
    readContext: ReadContext,
    queries: (uid: Uid) => string[][],
    rationale: (kind: EntityRef) => string,
  ): Promise<OptionRef[]> {
    const found = new Map<Uid, OptionRef>();
    const kinds = await this.kindsAbove(context.supertypes, readContext);
    for (const kind of kinds) {
      for (const patterns of queries(kind.uid)) {
        for (const entity of await this.kg.executeGEL(
          patterns,
          1,
          readContext,
        )) {
          if (!found.has(entity.uid) && entity.uid !== kind.uid) {
            found.set(entity.uid, {
              ...entity,
              source: "kg",
              rationale: rationale(kind),
              derivedFrom: [kind],
            });
          }
        }
        if (found.size >= MAX_SUGGESTIONS) break;
      }
      if (found.size >= MAX_SUGGESTIONS) break;
    }
    return [...found.values()].slice(0, MAX_SUGGESTIONS);
  }

  private async kindsAbove(
    supertypes: EntityRef[],
    readContext: ReadContext,
  ): Promise<EntityRef[]> {
    const kinds: EntityRef[] = [...supertypes];
    for (const supertype of supertypes) {
      const above = await this.ancestors.getAncestors(
        supertype.uid,
        readContext.visibleCollections,
      );
      for (const uid of above.slice(0, MAX_ANCESTORS)) {
        if (!kinds.some((k) => k.uid === uid)) {
          kinds.push({ uid, name: "", isDraft: false });
        }
      }
    }
    return kinds;
  }
}

import { Injectable, Logger } from "@nestjs/common";
import {
  PLACE_MAX_SPINE_ROWS,
  SUGGEST_SUPERTYPE_MAX_CANDIDATES,
  type NOUSPlacement,
  type SuggestSupertypeAnswer,
  type SuggestSupertypeConcept,
  type SuggestSupertypeInput,
  type SuggestSupertypeJudgeInfo,
  type SuggestSupertypeResult,
} from "@relica/websocket-contracts";
import {
  EmbeddingClient,
  isEmbedFailure,
} from "../embedding/embedding-client.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { SearchService } from "../search/search.service";
import {
  isPlaceFailure,
  PlacementClient,
  type PlaceResult,
} from "./placement-client.service";
import {
  type Found,
  meaningText,
  mergeRanks,
  NAME_HITS,
  NEAREST_KINDS_SETTINGS,
  nearestKindsQuery,
  RETRIEVE_K,
} from "./retrieval";
import {
  EXCLUDED_FROM_PLACEMENT,
  Spine,
  spineQuery,
  toSpineRows,
} from "./spine";
import { Uid } from "@relica/types";

const ANYTHING = "730000";

/** How long the concepts' embedding may take before the search goes on by names only. */
export const PLACEMENT_EMBED_DEADLINE_MS = 3_000;

/**
 * search:suggest-supertype (#1427): which existing kinds each new concept is a
 * kind of.
 *
 * Archivist reads the caller's 1146 spine (the "to occur" verb tree left
 * out) and each concept's nearest kinds, all under the caller's collections;
 * NOUS's placer walks the spine with its judge and answers candidate parents
 * by UID, with its own questions, cut-off and status rules (ADR-026 "Scope
 * Clarification": the placer reads no graph). Archivist writes the cards and
 * re-applies two of the rules: a candidate is a kind of the spine it sent,
 * and nothing is `confident` without meaning search. Without NOUS the search
 * candidates come back, every status `review`. Measured in ctx `place-eval/`.
 */
@Injectable()
export class PlacementService {
  private readonly logger = new Logger(PlacementService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly searchService: SearchService,
    private readonly embeddingClient: EmbeddingClient,
    private readonly placementClient: PlacementClient,
  ) {}

  async suggest(
    input: SuggestSupertypeInput,
    visibleCollections: Uid[],
  ): Promise<SuggestSupertypeResult> {
    const concepts = input.concepts;
    if (!visibleCollections?.length) {
      return {
        answers: concepts.map((c) => ({
          term: c.term,
          status: "review",
          candidates: [],
          existsAs: [],
          senseTraps: [],
          retrieval: { vectors: "skipped" },
        })),
        judge: unavailable("No collections to read"),
      };
    }

    // The whole spine's rows go to NOUS, which leaves the excluded kinds out
    // the way place-eval did; the pruned Spine is for the search and the
    // cards. Only the rows of the whole one are kept: on the full library its
    // kinds would double what a placement holds while NOUS answers (#18).
    const rows = toSpineRows(
      await this.graphService.execQuery(spineQuery, [visibleCollections]),
    );
    if (rows.length > PLACE_MAX_SPINE_ROWS) {
      throw new Error(
        `Your collections hold ${rows.length} specialization facts, more than the ${PLACE_MAX_SPINE_ROWS} a placement can read`,
      );
    }
    const spine = new Spine(rows).withoutExcluded();
    const found = await this.nearestKinds(spine, concepts, visibleCollections);

    const placed: PlaceResult = await this.placementClient.place({
      concepts: concepts.map((c, i) => ({
        term: c.term,
        definition: c.definition,
        found: found[i].uids,
        retrieval: found[i].retrieval,
      })),
      spine: rows,
      excluded: EXCLUDED_FROM_PLACEMENT,
    });

    if (isPlaceFailure(placed)) {
      return {
        answers: concepts.map((c, i) =>
          searchOnly(spine, c, found[i], undefined),
        ),
        judge: unavailable(placed.message),
      };
    }
    const judge: SuggestSupertypeJudgeInfo = {
      model: placed.model,
      cutoff: placed.cutoff,
      calibrated: placed.calibrated,
      available: true,
    };
    return {
      answers: concepts.map((c, i) =>
        answerOf(spine, c, found[i], placed.placements[i]),
      ),
      judge,
    };
  }

  /** Each concept's nearest kinds in `spine`: names and meaning, merged (place-eval's `retrieve`). */
  private async nearestKinds(
    spine: Spine,
    concepts: SuggestSupertypeConcept[],
    visibleCollections: Uid[],
  ): Promise<Found[]> {
    const kinds = [...spine.kinds.keys()];
    const keep = (uids: Uid[]) =>
      uids.filter((u) => spine.has(u)).slice(0, RETRIEVE_K);

    const [byName, vectors] = await Promise.all([
      Promise.all(
        concepts.map((c) =>
          this.searchService
            .searchHybrid(
              {
                query: c.term,
                limit: NAME_HITS,
                filter: { type: "constraint", uid: ANYTHING },
              },
              visibleCollections,
            )
            .then((r) => keep(r.hits.map((h) => h.uid))),
        ),
      ),
      this.embed(concepts.map((c) => meaningText(c.term, c.definition))),
    ]);

    return Promise.all(
      concepts.map(async (_, i) => {
        if (!vectors) {
          return {
            uids: mergeRanks(byName[i], []),
            retrieval: { vectors: "unavailable" as const },
          };
        }
        let rows: { uid: Uid }[];
        try {
          rows = await this.graphService.execQuery<{ uid: Uid }>(
            nearestKindsQuery,
            [
              JSON.stringify(vectors.vectors[i]),
              vectors.model,
              kinds,
              RETRIEVE_K,
            ],
            NEAREST_KINDS_SETTINGS,
          );
        } catch (error) {
          this.logger.warn(
            `Meaning search for a placement failed, by names only: ${(error as Error).message}`,
          );
          return {
            uids: mergeRanks(byName[i], []),
            retrieval: { vectors: "unavailable" as const },
          };
        }
        const byMeaning = keep(rows.map((r) => r.uid));
        return {
          uids: mergeRanks(byName[i], byMeaning),
          retrieval: { vectors: "used" as const },
        };
      }),
    );
  }

  /** The concepts' vectors, or null when NOUS can't answer in time (names only, then). */
  private async embed(
    texts: string[],
  ): Promise<{ vectors: number[][]; model: string } | null> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PLACEMENT_EMBED_DEADLINE_MS);
    });
    try {
      const result = await Promise.race([
        this.embeddingClient.embed(texts, "query"),
        late,
      ]);
      if (!result || isEmbedFailure(result)) return null;
      return { vectors: result.vectors, model: result.model };
    } finally {
      clearTimeout(timer);
    }
  }
}

function unavailable(reason: string): SuggestSupertypeJudgeInfo {
  return {
    model: null,
    cutoff: null,
    calibrated: false,
    available: false,
    reason,
  };
}

/** No judge answered: the search's kinds, best first, for a reviewer. */
function searchOnly(
  spine: Spine,
  concept: SuggestSupertypeConcept,
  found: Found,
  failed: string | undefined,
): SuggestSupertypeAnswer {
  return {
    term: concept.term,
    status: "review",
    candidates: found.uids
      .slice(0, SUGGEST_SUPERTYPE_MAX_CANDIDATES)
      .map((uid) => ({
        uid,
        name: spine.kinds.get(uid)!.name,
        card: spine.card(uid),
      })),
    existsAs: [],
    senseTraps: [],
    retrieval: found.retrieval,
    ...(failed ? { failed } : {}),
  };
}

function answerOf(
  spine: Spine,
  concept: SuggestSupertypeConcept,
  found: Found,
  placement: NOUSPlacement,
): SuggestSupertypeAnswer {
  if (placement.failed)
    return searchOnly(spine, concept, found, placement.failed);
  const nameOf = (uid: Uid) => spine.kinds.get(uid)!.name;
  // The placer may only propose kinds of the spine it was sent.
  const candidates = placement.candidates.filter((c) => spine.has(c.uid));
  let status = placement.status;
  if (
    status === "confident" &&
    (found.retrieval.vectors !== "used" ||
      candidates[0]?.uid !== placement.candidates[0]?.uid)
  )
    status = "review";
  return {
    term: concept.term,
    status,
    ...(placement.confidence !== undefined
      ? { confidence: placement.confidence }
      : {}),
    ...(placement.noneProbability !== undefined
      ? { noneProbability: placement.noneProbability }
      : {}),
    ...(placement.category ? { category: placement.category } : {}),
    candidates: candidates.map((c) => ({
      uid: c.uid,
      name: nameOf(c.uid),
      probability: c.probability,
      isA: c.isA,
      card: spine.card(c.uid),
    })),
    existsAs: placement.existsAs
      .filter((e) => spine.has(e.uid))
      .map((e) => ({
        uid: e.uid,
        name: nameOf(e.uid),
        probability: e.probability,
      })),
    senseTraps: placement.senseTraps
      .filter((t) => spine.has(t.uid))
      .map((t) => ({
        uid: t.uid,
        name: nameOf(t.uid),
        probability: t.probability,
      })),
    retrieval: found.retrieval,
  };
}

/**
 * One-step reading for the details panels (#1225): what an entity is
 * directly related to, read from its facts once (`getAllRelatedFacts`, both
 * sides) on exact relation UIDs, as named refs, by the role the entity
 * plays in each fact (#1248, `relatedAs`), never by the side it is stored
 * on. The state reader set the
 * pattern (#1155); occurrences (#1230) and physical objects (#1229) share
 * it.
 */
import type { NamedRef, StateAspect, StatePeriod } from "@relica/types";
import {
  type Rels,
  lhRef,
  rhRef,
  rowsOf,
} from "../foundation/core/entity/fact-refs";
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { relatedAs } from "../foundation/core/entity/by-role";
import {
  type ReadingsBook,
  asStoredBook,
} from "../foundation/core/entity/readings-book";
import type { PeriodInTimeReader } from "../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import {
  ASPECT_VALUE_RELATIONS,
  aspectValue,
} from "./aspect/individual/aspect-individual.reader";
import { Uid } from "@relica/types";

export { ASPECT_VALUE_RELATIONS };

export type { Rels };
export { lhRef, rhRef, rowsOf };
export type { Covered } from "../foundation/core/entity/other-relations";
export type { Plays } from "../foundation/core/entity/by-role";
export {
  endRef,
  factsPlaying,
  firstRelatedAs,
  otherEnd,
  phraseAs,
  relatedAs,
  relationsIn,
} from "../foundation/core/entity/by-role";
export type { ReadingsBook } from "../foundation/core/entity/readings-book";
export {
  asStoredBook,
  loadReadings,
} from "../foundation/core/entity/readings-book";
export {
  OTHER_FACTS_SHOWN,
  otherRelations,
} from "../foundation/core/entity/other-relations";

const HAS_ASPECT = "1727";
const CLASSIFICATION = "1225";

/**
 * The aspects the entity has: 1727 with it as role 1, the possessor
 * (exactly 1727: its cone holds 4800/4872).
 */
export function aspectRefsOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef[] {
  return relatedAs(uid, facts, HAS_ASPECT, 1, book);
}

/**
 * An aspect with its kind (its 1225) and its value, from its own facts;
 * the book should know 5020 and 5025.
 */
export function possessedAspect(
  aspect: NamedRef,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): StateAspect {
  // orientation-policy: 1225 (spine) is stored individual first.
  const classification = rowsOf(facts, CLASSIFICATION).find(
    (f) => f.lh_object_uid === aspect.uid,
  );
  return {
    ...aspect,
    classifier: classification ? rhRef(classification) : null,
    value: aspectValue(aspect.uid, facts, book),
  };
}

/**
 * Each aspect's kind and value: one read of each aspect's facts. The book
 * should know 5020 and 5025 (`ASPECT_VALUE_RELATIONS`).
 */
export function readAspects(
  archivistService: Pick<ArchivistService, "getAllRelatedFacts">,
  refs: NamedRef[],
  visibleCollections: Uid[],
  book: ReadingsBook = asStoredBook(),
): Promise<StateAspect[]> {
  return Promise.all(
    refs.map(async (ref) =>
      possessedAspect(
        ref,
        await archivistService.getAllRelatedFacts(ref.uid, visibleCollections),
        book,
      ),
    ),
  );
}

/** A period with its start and end in ms (null while it has none). */
export async function readTimedPeriod(
  periodInTimeReader: Pick<PeriodInTimeReader, "enrichPeriodInTimeAspect">,
  ref: NamedRef | null,
  visibleCollections: Uid[],
): Promise<StatePeriod | null> {
  if (!ref) return null;
  const period = await periodInTimeReader.enrichPeriodInTimeAspect(
    { uid: ref.uid },
    visibleCollections,
  );
  return {
    ...ref,
    start_ms: period.start_point?.unix_time_ms ?? null,
    end_ms: period.end_point?.unix_time_ms ?? null,
    duration_ms: period.duration_ms ?? null,
  };
}

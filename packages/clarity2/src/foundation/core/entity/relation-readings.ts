import {
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  exceptionKindOf,
  relationReadings,
  type OrientationExceptionKind,
  type RelationReadings,
} from "@relica/types";
import type { ArchivistService } from "../archivist/archivist.service";

/**
 * A relation's readings (#1124, #1248). The rule itself lives in
 * `@relica/types` (`orientation/readings.ts`) since #1109, so Archivist's
 * write path stores the same phrase the forms do; this file adds the
 * lookup in the caller's collections and re-exports the rule.
 */
export {
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  SWAPPED_TAGS,
  exceptionKindOf,
  phraseFrom,
  relationReadings,
  type RelationReadings,
} from "@relica/types";

/**
 * The relation's readings, its phrases looked up in the caller's
 * collections (trimmed), each list in fact UID order.
 */
export async function readingsOf(
  archivistService: Pick<ArchivistService, "getFactsWithExactRelation">,
  relation: number,
  name: string | undefined,
  scope: number[],
  kind?: OrientationExceptionKind,
): Promise<RelationReadings> {
  const phrases = async (rel: number) =>
    (await archivistService.getFactsWithExactRelation(relation, rel, scope))
      .filter((f) => Number(f.rh_object_uid) === relation)
      .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))
      .map((f) => String(f.lh_object_name ?? "").trim())
      .filter((phrase) => !!phrase);
  return relationReadings(
    relation,
    name ?? "",
    await phrases(FORWARD_PHRASE),
    await phrases(BACKWARD_PHRASE),
    kind ?? exceptionKindOf(relation),
  );
}

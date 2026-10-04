/**
 * How a form fact with a relation the person picked reads (#1117; #1119
 * shares it, #1124 should): the relation's first forward phrase, else its
 * name. See docs/dev/modelling-expressions.md ("Involvement of an
 * individual").
 */
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";

/** 1981 "is a synonym of": a relation's forward phrases (#1113). */
export const FORWARD_PHRASE = 1981;

/**
 * The relation's first forward phrase (its 1981 with the lowest fact UID,
 * in the caller's collections), e.g. 5644 "has as participant", or `name`
 * when it has none (11 of the 50 involvement relations; 1254 "composition
 * of an occurrence"). Archivist accepts the name and every phrase, so all
 * forms take the same one.
 */
export async function forwardPhrase(
  archivistService: Pick<ArchivistService, "getFactsWithExactRelation">,
  relation: number,
  name: string,
  visibleCollections: number[],
): Promise<string> {
  const phrases = await archivistService.getFactsWithExactRelation(
    relation,
    FORWARD_PHRASE,
    visibleCollections,
  );
  const first = phrases
    .filter((f) => Number(f.rh_object_uid) === relation)
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))[0];
  return first?.lh_object_name || name;
}

/** 1986 "is an inverse of": a relation's backward phrases (#1113). */
export const BACKWARD_PHRASE = 1986;

/**
 * The relation's first backward phrase, read from its second role's side
 * (5644 "is participant in"), or `name` when it has none: how a panel
 * names a fact that has the entity on the right (#1229).
 */
export async function backwardPhrase(
  archivistService: Pick<ArchivistService, "getFactsWithExactRelation">,
  relation: number,
  name: string,
  visibleCollections: number[],
): Promise<string> {
  const phrases = await archivistService.getFactsWithExactRelation(
    relation,
    BACKWARD_PHRASE,
    visibleCollections,
  );
  const first = phrases
    .filter((f) => Number(f.rh_object_uid) === relation)
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid))[0];
  return first?.lh_object_name || name;
}

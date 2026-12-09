/**
 * How a fact with a relation the person picked reads (#1117; #1119
 * shares it, #1124 should), and how a panel names a fact from either end
 * (#1229, #1230). Both come from the relation's readings (#1248,
 * `foundation/core/entity/relation-readings.ts`), the table facts are
 * stored and read by. See docs/dev/modelling-expressions.md ("Involvement
 * of an individual").
 */
import type { ArchivistService } from "../foundation/core/archivist/archivist.service";
import {
  phraseFrom,
  readingsOf,
} from "../foundation/core/entity/relation-readings";
import { Uid } from "@relica/types";

type PhraseSource = Pick<ArchivistService, "getFactsWithExactRelation">;

/**
 * The relation's first forward phrase (its 1981 with the lowest fact UID,
 * in the caller's collections), e.g. 5644 "has as participant", or `name`
 * when it has none (11 of the 50 involvement relations; 1254 "composition
 * of an occurrence"). Archivist accepts the name and every phrase, so all
 * forms take the same one. For a swapped-tag relation, the phrase that
 * reads role 1 first.
 */
export async function forwardPhrase(
  archivistService: PhraseSource,
  relation: Uid,
  name: string,
  visibleCollections: Uid[],
): Promise<string> {
  return phraseFrom(
    await readingsOf(archivistService, relation, name, visibleCollections),
    1,
  );
}

/**
 * The relation's first backward phrase, read from its second role's side
 * (5644 "is participant in"), or `name` when it has none: how a panel
 * names a fact that has the entity on the right (#1229). For a swapped-tag
 * relation, the phrase that reads role 2 first.
 */
export async function backwardPhrase(
  archivistService: PhraseSource,
  relation: Uid,
  name: string,
  visibleCollections: Uid[],
): Promise<string> {
  return phraseFrom(
    await readingsOf(archivistService, relation, name, visibleCollections),
    2,
  );
}

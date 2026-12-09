import type { CacheService } from "../cache/cache.service";
import type { EntityRetrievalService } from "../entity-retrieval/entity-retrieval.service";
import { embedTextPartsQuery } from "../graph/queries.pg";
import {
  NAME_FAMILY_UID,
  NUMBER_KINDS,
  TEMPORAL_KINDS,
  coneOf,
  conesOf,
} from "../search/never-fuzzy";
import { composeEmbedText, hashEmbedText } from "./embed-text";
import { Uid } from "@relica/types";

/**
 * Reading, comparing and storing embeddings, shared by the backfill (#963)
 * and the write-path refresh (#964), so both build, hash and store a thing's
 * row the same way.
 */

/** The `entity_embeddings.embedding` column's size (migration 008). */
export const EMBEDDING_DIMENSIONS = 1536;

/** Texts per embed call: a failed call costs at most this many. */
export const EMBED_BATCH = 256;

/** What a graph read needs: `GraphServicePg`, or a fake in specs. */
export interface QueryRunner {
  execQuery(query: string, params?: any): Promise<any[]>;
}

/** What decides which things are embedded and which facts their text reads. */
export interface EmbedSources {
  /** Temporal kinds' cones: their individuals are never embedded. */
  temporal: Uid[];
  /** Number kinds' cones: their values are never embedded. */
  numbers: Uid[];
  /** The 1980 name relations. */
  nameRels: Uid[];
  /** The public collections: the text reads these and global facts only. */
  publicCollections: Uid[];
}

export async function loadEmbedSources(
  cacheService: CacheService,
  entityRetrieval: EntityRetrievalService,
): Promise<EmbedSources> {
  const [temporal, numbers, nameRels, publicCollections] = await Promise.all([
    conesOf(cacheService, TEMPORAL_KINDS),
    conesOf(cacheService, NUMBER_KINDS),
    coneOf(cacheService, NAME_FAMILY_UID),
    entityRetrieval.getPublicCollectionUids(),
  ]);
  return { temporal, numbers, nameRels, publicCollections };
}

/** A thing's text now, and what its stored row holds (null when it has none). */
export interface ThingText {
  uid: Uid;
  text: string;
  hash: string;
  storedHash: string | null;
  storedModel: string | null;
}

const storedRowsQuery = `
  SELECT uid, source_text_hash, model_id FROM entity_embeddings
  WHERE uid = ANY($1::text[])
`;

/**
 * The texts of these things, with their stored rows. A thing with no
 * readable defining fact, or no name, has no text: it's in `withoutText`.
 */
export async function readThingTexts(
  graph: QueryRunner,
  uids: Uid[],
  sources: EmbedSources,
): Promise<{ texts: ThingText[]; withoutText: Uid[] }> {
  const [parts, stored] = await Promise.all([
    graph.execQuery(embedTextPartsQuery, [
      uids,
      sources.publicCollections,
      sources.nameRels,
    ]),
    graph.execQuery(storedRowsQuery, [uids]),
  ]);
  const rowOf = new Map<Uid, { source_text_hash: string; model_id: string }>(
    stored.map((row) => [row.uid, row]),
  );

  const texts: ThingText[] = [];
  for (const row of parts) {
    const uid: Uid = row.uid;
    const text = composeEmbedText(row);
    if (!text) continue;
    const current = rowOf.get(uid);
    texts.push({
      uid,
      text,
      hash: hashEmbedText(text),
      storedHash: current?.source_text_hash ?? null,
      storedModel: current?.model_id ?? null,
    });
  }
  const withText = new Set(texts.map((t) => t.uid));
  return { texts, withoutText: uids.filter((uid) => !withText.has(uid)) };
}

/** Whether a thing's row must be (re)written: its text or the model changed. */
export function needsEmbedding(
  thing: ThingText,
  model: string,
  force = false,
): boolean {
  return (
    force || thing.storedHash !== thing.hash || thing.storedModel !== model
  );
}

const upsertEmbeddingsQuery = `
  INSERT INTO entity_embeddings (uid, embedding, source_text_hash, model_id, updated_at)
  SELECT t.uid, t.vector::vector, t.hash, $4, now()
  FROM unnest($1::text[], $2::text[], $3::text[]) AS t(uid, vector, hash)
  ON CONFLICT (uid) DO UPDATE SET
    embedding = EXCLUDED.embedding,
    source_text_hash = EXCLUDED.source_text_hash,
    model_id = EXCLUDED.model_id,
    updated_at = now()
  RETURNING uid
`;

/**
 * The same, but a row is written only if it still holds the hash read before
 * embedding ($5, NULL = no row): a row someone rewrote meanwhile is left as
 * it is, and so is one deleted meanwhile.
 */
const upsertUnchangedEmbeddingsQuery = `
  WITH t AS (
    SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $5::text[])
      AS t(uid, vector, hash, expected)
  ),
  updated AS (
    UPDATE entity_embeddings e SET
      embedding = t.vector::vector,
      source_text_hash = t.hash,
      model_id = $4,
      updated_at = now()
    FROM t
    WHERE e.uid = t.uid AND e.source_text_hash = t.expected
    RETURNING e.uid
  ),
  inserted AS (
    INSERT INTO entity_embeddings (uid, embedding, source_text_hash, model_id, updated_at)
    SELECT t.uid, t.vector::vector, t.hash, $4, now()
    FROM t
    WHERE t.expected IS NULL
      AND NOT EXISTS (SELECT 1 FROM entity_embeddings e WHERE e.uid = t.uid)
    ON CONFLICT (uid) DO NOTHING
    RETURNING uid
  )
  SELECT uid FROM updated UNION ALL SELECT uid FROM inserted
`;

/**
 * Stores the vectors of these things (same order). `pg` sends a number array
 * as a Postgres array, so each vector goes as JSON text, cast in SQL.
 * Returns the UIDs written.
 *
 * `ifUnchanged` writes a row only if it still holds what was read with the
 * text (`storedHash`). The backfill passes it: its text may be minutes old
 * by the time it writes, and a write-path refresh may have stored newer
 * text meanwhile. The refresh doesn't: it reads after the write it follows,
 * so its text is the newest there is.
 */
export async function storeEmbeddings(
  graph: QueryRunner,
  things: ThingText[],
  vectors: number[][],
  model: string,
  { ifUnchanged = false }: { ifUnchanged?: boolean } = {},
): Promise<Uid[]> {
  const params = [
    things.map((t) => t.uid),
    vectors.map((v) => JSON.stringify(v)),
    things.map((t) => t.hash),
    model,
  ];
  const written = ifUnchanged
    ? await graph.execQuery(upsertUnchangedEmbeddingsQuery, [
        ...params,
        things.map((t) => t.storedHash),
      ])
    : await graph.execQuery(upsertEmbeddingsQuery, params);
  return written.map((row) => row.uid as Uid);
}

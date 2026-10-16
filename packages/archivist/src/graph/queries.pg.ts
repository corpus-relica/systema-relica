/**
 * PostgreSQL query equivalents for Neo4j Cypher queries
 * These map to the facts table structure in PostgreSQL
 */

import { DATE_UIDS } from "../search/never-fuzzy";

// Simple fact lookup by UID
export const fact = `
  SELECT * FROM facts WHERE fact_uid = $1
`;

// Multiple facts by UIDs
export const facts = `
  SELECT * FROM facts WHERE fact_uid = ANY($1::bigint[])
`;

// Entity lookup - entities table doesn't exist yet, so query facts by object UID
export const entity = `
  SELECT DISTINCT
    lh_object_uid as uid,
    lh_object_name as name
  FROM facts
  WHERE lh_object_uid = $1
  UNION
  SELECT DISTINCT
    rh_object_uid as uid,
    rh_object_name as name
  FROM facts
  WHERE rh_object_uid = $1
  LIMIT 1
`;

// Multiple entities by UIDs
export const entities = `
  SELECT DISTINCT
    uid,
    name
  FROM (
    SELECT DISTINCT lh_object_uid as uid, lh_object_name as name
    FROM facts
    WHERE lh_object_uid = ANY($1::bigint[])
    UNION
    SELECT DISTINCT rh_object_uid as uid, rh_object_name as name
    FROM facts
    WHERE rh_object_uid = ANY($1::bigint[])
  ) as entities
`;

// Get partial definitions traversing up the specialization hierarchy
export const partialDefs = `
  WITH RECURSIVE hierarchy AS (
    -- Base case: start from the given entity
    SELECT
      f.partial_definition,
      f.lh_object_uid as source_uid,
      f.rh_object_uid,
      1 as depth
    FROM facts f
    WHERE f.lh_object_uid = $1
      AND f.rel_type_uid = 1146  -- specialization relation
      AND f.partial_definition IS NOT NULL

    UNION ALL

    -- Recursive case: traverse up the hierarchy
    SELECT
      f.partial_definition,
      f.lh_object_uid as source_uid,
      f.rh_object_uid,
      h.depth + 1
    FROM facts f
    INNER JOIN hierarchy h ON f.lh_object_uid = h.rh_object_uid
    WHERE f.rel_type_uid = 1146
      AND f.partial_definition IS NOT NULL
      AND h.rh_object_uid != 730000  -- stop at entity (top of hierarchy)
      AND h.depth < 20  -- prevent infinite recursion
  )
  SELECT partial_definition, source_uid
  FROM hierarchy
  ORDER BY depth
`;

/**
 * The name a fact row gives its left-hand thing, for name search (#959). A
 * name fact (1980 and its subtypes) relates a thing to itself and carries the
 * name in `lh_object_name`, except the library's symbols, stored the other
 * way round: "megaohm is symbolised by Mohm" (5523) has the symbol on the
 * right. Every other searched row (1146, 1225, 1726) names its own subject.
 * The trigram index is built on this exact expression, so change both.
 */
export const nameTextOf = (alias: string) =>
  `(CASE WHEN ${alias}.rel_type_uid = 5523 AND ${alias}.rel_type_name = 'is symbolised by' THEN ${alias}.rh_object_name ELSE ${alias}.lh_object_name END)`;

const FACT_NAME_TEXT = nameTextOf("f");

/**
 * `search:general`'s name match, in a shape the trigram index serves (#959):
 * ILIKE on the indexed expression, exact (the term's wildcards escaped) or
 * containing it. Same answers as the old lower() LIKE lower().
 */
const NAME_MATCH = `
      CASE
        WHEN $2 = true THEN ${FACT_NAME_TEXT} ILIKE replace(replace(replace($3, '\\', '\\\\'), '%', '\\%'), '_', '\\_')
        ELSE ${FACT_NAME_TEXT} ILIKE '%' || $3 || '%'
      END`;

// Text search query with various filters
export const textSearchQuery = `
  SELECT * FROM facts f
  WHERE f.rel_type_uid = ANY($1::bigint[])
    AND (${NAME_MATCH}
    )
    AND ($4 = '' OR $4 IS NULL OR f.collection_uid::text = $4)
    AND (
      $5::bigint[] IS NULL
      OR cardinality($5::bigint[]) = 0
      OR f.lh_object_uid = ANY($5::bigint[])
    )
    AND (
      $8::bigint[] IS NULL
      OR f.collection_uid = ANY($8::bigint[])
      OR f.collection_uid IS NULL
    )
  ORDER BY ${FACT_NAME_TEXT}
  OFFSET $6 LIMIT $7
`;

// A term in an ILIKE pattern with its wildcards taken literally.
const literalPattern = (param: string) =>
  `replace(replace(replace(${param}, '\\', '\\\\'), '%', '\\%'), '_', '\\_')`;

/** Whether fact `alias` is in the caller's collections (or global). */
const inScope = (alias: string, scope = "$4") =>
  `(${alias}.collection_uid = ANY(${scope}::bigint[]) OR ${alias}.collection_uid IS NULL)`;

/** Whether a thing has a scoped fact of relation `rel` on its left. */
const has = (uid: string, rel: string, extra = "", scope = "$4") =>
  `EXISTS (SELECT 1 FROM facts h WHERE h.lh_object_uid = ${uid} AND h.rel_type_uid = ${rel}${extra} AND ${inScope("h", scope)})`;

/** A value: a thing with a 1726 fact and no 1146 fact (#959), in scope. */
const isValue = (uid: string, scope = "$4") =>
  `(${has(uid, "1726", "", scope)} AND NOT ${has(uid, "1146", "", scope)})`;

/** Where each of `thingRules`' inputs sits in a query's parameters. */
interface ThingRuleParams {
  /** the caller's collections */
  scope: string;
  /** temporal kinds: their individuals never match */
  temporalKinds: string;
  /** only individuals (boolean) */
  individualsOnly: string;
  /** kinds those individuals are classified under, NULL = any */
  individualKinds: string;
  /** the values of these kinds only, NULL = no values but information's */
  valuesOf: string;
  /** kinds the thing must be (a constraint cone), NULL = any */
  kindCone: string;
  /** information and the kinds under it: their values are found by default */
  informationKinds: string;
}

/**
 * What a found thing must be, for name and meaning matches alike (#959,
 * #965): never a date or a temporal individual; an individual (of those
 * kinds) when asked; a value only when its kind's values are asked for, and
 * then nothing but those values, or when it is a piece of information (a
 * value of a kind under information, #1186) and no kind cone is asked for (a
 * kind picker lists kinds). Read across all the caller's collections.
 */
const thingRules = (uid: string, p: ThingRuleParams) => `
    ${uid} NOT BETWEEN ${DATE_UIDS.first} AND ${DATE_UIDS.last}
    AND NOT ${has(uid, "1225", ` AND h.rh_object_uid = ANY(${p.temporalKinds}::bigint[])`, p.scope)}
    AND (
      NOT ${p.individualsOnly}
      OR ${has(uid, "1225", ` AND (${p.individualKinds}::bigint[] IS NULL OR h.rh_object_uid = ANY(${p.individualKinds}::bigint[]))`, p.scope)}
    )
    AND (
      CASE
        WHEN ${p.valuesOf}::bigint[] IS NULL THEN NOT ${isValue(uid, p.scope)}
          OR (${p.kindCone}::bigint[] IS NULL
            AND ${has(uid, "1726", ` AND h.rh_object_uid = ANY(${p.informationKinds}::bigint[])`, p.scope)})
        ELSE ${isValue(uid, p.scope)}
          AND ${has(uid, "1726", ` AND h.rh_object_uid = ANY(${p.valuesOf}::bigint[])`, p.scope)}
      END
    )`;

/**
 * search:hybrid (#959): things whose names look like the term, one row per
 * thing (its best-matching name), best first. Ranked by word_similarity, the
 * term against the closest stretch of the name, so "heat exch" scores high on
 * "heat exchanger"; ties go to the closer whole name, then the thing's own
 * name over an alias, then the lowest fact UID; the final order breaks ties by
 * name, then UID.
 *
 * Positional:
 *   $1 the term
 *   $2 relation types searched (the naming families with their subtypes)
 *   $3 name-fact relation types (1980 and its subtypes)
 *   $4 the caller's collections (never empty: callers query nothing then)
 *   $5 match: 'fuzzy' (trigram: the index's <%, at the threshold the caller
 *      sets in pg_trgm.word_similarity_threshold),
 *      'prefix' (a short term: names starting with it) or 'exact' (the name
 *      itself, any case)
 *   $6 kinds the thing must be (a constraint cone), NULL = any
 *   $7 only individuals (individuals-of)
 *   $8 kinds those individuals are classified under, NULL = any kind
 *   $9 the values of these kinds only (valuesOf), NULL = no values but
 *      pieces of information (when $6 is NULL too)
 *   $10 number kinds: their values are never fuzzy-matched
 *   $11 temporal kinds (dates, points and periods): their individuals are
 *       never matched, nor are date UIDs (15,000,000–29,999,999)
 *   $12 how many
 *   $13 the collections names are matched in (collectionUID, #1217), NULL =
 *       all of $4; global names don't count then. Only matching narrows:
 *       what a thing is (value, individual, temporal) still reads all of $4
 *   $14 information and the kinds under it: their values are found when
 *       neither $6 nor $9 is given (#1186)
 */
export const hybridSearchQuery = `
  WITH matches AS (
    SELECT f.lh_object_uid AS uid, f.fact_uid, f.rel_type_uid AS via,
      ${FACT_NAME_TEXT} AS matched_name,
      CASE
        WHEN f.rel_type_uid = 5523 AND f.rel_type_name = 'is symbolised by'
          THEN f.lh_object_name
        WHEN f.rel_type_uid = ANY($3::bigint[]) THEN f.rh_object_name
        ELSE f.lh_object_name
      END AS name,
      CASE
        WHEN lower(${FACT_NAME_TEXT}) = lower($1) THEN 1
        ELSE word_similarity($1, ${FACT_NAME_TEXT})
      END AS score,
      similarity($1, ${FACT_NAME_TEXT}) AS whole
    FROM facts f
    WHERE f.rel_type_uid = ANY($2::bigint[])
      AND ${inScope("f")}
      AND ($13::bigint[] IS NULL OR f.collection_uid = ANY($13::bigint[]))
      AND (
        CASE $5
          WHEN 'exact' THEN ${FACT_NAME_TEXT} ILIKE ${literalPattern("$1")}
          WHEN 'prefix' THEN ${FACT_NAME_TEXT} ILIKE ${literalPattern("$1")} || '%'
          ELSE $1 <% ${FACT_NAME_TEXT}
        END
      )
      AND ($6::bigint[] IS NULL OR f.lh_object_uid = ANY($6::bigint[]))
  ),
  best AS (
    SELECT DISTINCT ON (uid) *
    FROM matches
    ORDER BY uid, score DESC, whole DESC, (via = ANY($3::bigint[])), fact_uid
  )
  SELECT b.uid, b.name, b.matched_name, b.via, b.score
  FROM best b
  WHERE ${thingRules("b.uid", {
    scope: "$4",
    temporalKinds: "$11",
    individualsOnly: "$7",
    individualKinds: "$8",
    valuesOf: "$9",
    kindCone: "$6",
    informationKinds: "$14",
  })}
    AND (
      $5 = 'exact'
      OR NOT ${has("b.uid", "1726", " AND h.rh_object_uid = ANY($10::bigint[])")}
    )
  ORDER BY b.score DESC, b.whole DESC, b.name, b.uid
  LIMIT $12
`;

/**
 * search:hybrid's meaning matches (#965): the stored embeddings nearest the
 * term's, for things the caller may find, one row per thing, most similar
 * first. Every rule applies inside the nearest-neighbour scan, before LIMIT,
 * so what's hidden never takes a place or shows in the order; the cut is an
 * absolute similarity, never relative to the best hit. Run with
 * `hnsw.iterative_scan` on, or a filter can leave the scan short of LIMIT.
 * `name`/`via`: the thing's own name and defining relation, from a defining
 * fact in the caller's collections (1146, then 1225, then 1726, lowest fact
 * UID), as `entityDefinitionsQuery` picks.
 *
 * Positional:
 *   $1 the term's vector, as text ('[0.1,…]')
 *   $2 the model that made it: only rows of that model compare
 *   $3 how many
 *   $4 the caller's collections (never empty)
 *   $5 kinds the thing must be (a constraint cone), NULL = any
 *   $6 only individuals (individuals-of)
 *   $7 kinds those individuals are classified under, NULL = any kind
 *   $8 the values of these kinds only (valuesOf), NULL = no values but
 *      pieces of information (when $5 is NULL too)
 *   $9 number kinds: their values never match
 *   $10 temporal kinds: their individuals never match
 *   $11 the collection the thing must be defined in (collectionUID, #1217),
 *       NULL = any of $4
 *   $12 the lowest cosine similarity that counts
 *   $13 information and the kinds under it: their values match when neither
 *       $5 nor $8 is given (#1186)
 */
export const vectorSearchQuery = `
  WITH near AS (
    SELECT e.uid, 1 - (e.embedding <=> $1::vector) AS similarity
    FROM entity_embeddings e
    WHERE e.model_id = $2
      AND ($5::bigint[] IS NULL OR e.uid = ANY($5::bigint[]))
      AND EXISTS (
        SELECT 1 FROM facts d
        WHERE d.lh_object_uid = e.uid AND d.rel_type_uid IN (1146, 1225, 1726)
          AND ${inScope("d")}
          AND ($11::bigint[] IS NULL OR d.collection_uid = ANY($11::bigint[]))
      )
      AND ${thingRules("e.uid", {
        scope: "$4",
        temporalKinds: "$10",
        individualsOnly: "$6",
        individualKinds: "$7",
        valuesOf: "$8",
        kindCone: "$5",
        informationKinds: "$13",
      })}
      AND NOT ${has("e.uid", "1726", " AND h.rh_object_uid = ANY($9::bigint[])")}
    ORDER BY e.embedding <=> $1::vector
    LIMIT $3
  )
  SELECT n.uid, own.name, own.via, n.similarity
  FROM near n
  CROSS JOIN LATERAL (
    SELECT o.lh_object_name AS name, o.rel_type_uid AS via
    FROM facts o
    WHERE o.lh_object_uid = n.uid AND o.rel_type_uid IN (1146, 1225, 1726)
      AND ${inScope("o")}
    ORDER BY CASE o.rel_type_uid WHEN 1146 THEN 0 WHEN 1225 THEN 1 ELSE 2 END,
      o.fact_uid
    LIMIT 1
  ) own
  WHERE n.similarity >= $12
  ORDER BY n.similarity DESC, n.uid
`;

/** search:hybrid's nearest-neighbour settings (#965), for this statement only. */
export const VECTOR_SEARCH_SETTINGS = {
  // The default 40 candidates can't fill LIMIT 50 (dev: 38 rows).
  "hnsw.ef_search": "100",
  // Keep scanning when filters drop candidates; the query re-sorts.
  "hnsw.iterative_scan": "relaxed_order",
  // Above the default 20,000, which is below dev's 26.7k rows.
  "hnsw.max_scan_tuples": "50000",
};

/**
 * Each thing's definition and parents for search:hybrid (#959, #1208), from
 * its own defining facts (1146 kind, 1225 individual, 1726 value) in the
 * caller's collections, one row per thing.
 * - `definition`: a defining fact's `partial_definition`, the text model views
 *   show as its description. The full one isn't used: 3,299 library facts hold
 *   "0" there. A filled one is preferred, then a 1146 over a 1225 over a 1726,
 *   then the lowest fact UID.
 * - `parents`: the other side of every defining fact (a kind's supertypes, an
 *   individual's kind, a value's kind) as `{uid, name, via}`, lowest fact UID
 *   first.
 * Positional: $1 things, $2 the caller's collections.
 */
export const entityDefinitionsQuery = `
  SELECT f.lh_object_uid AS uid,
    (array_agg(COALESCE(f.partial_definition, '') ORDER BY
      (COALESCE(f.partial_definition, '') = ''),
      CASE f.rel_type_uid WHEN 1146 THEN 0 WHEN 1225 THEN 1 ELSE 2 END,
      f.fact_uid))[1] AS definition,
    json_agg(json_build_object(
      'uid', f.rh_object_uid,
      'name', COALESCE(f.rh_object_name, ''),
      'via', f.rel_type_uid
    ) ORDER BY f.fact_uid) AS parents
  FROM facts f
  WHERE f.lh_object_uid = ANY($1::bigint[])
    AND f.rel_type_uid IN (1146, 1225, 1726)
    AND (f.collection_uid = ANY($2::bigint[]) OR f.collection_uid IS NULL)
  GROUP BY f.lh_object_uid
`;

/**
 * Which things the embeddings backfill embeds (#963), from `$n` on:
 *   $n   only these things, NULL = any
 *   $n+1 only things with a fact in this collection, NULL = any
 *   $n+2 temporal kinds' cones: their individuals are never embedded
 *   $n+3 number kinds' cones: their values are never embedded
 * A thing is the left side of a 1146, 1225 or 1726 fact. Left out, as
 * search:hybrid never fuzzy-matches them (search/never-fuzzy.ts): date UIDs,
 * individuals of temporal kinds, values of number kinds.
 */
const embeddableThingsWhere = (n: number) => `
  FROM facts f
  WHERE f.rel_type_uid IN (1146, 1225, 1726)
    AND ($${n}::bigint[] IS NULL OR f.lh_object_uid = ANY($${n}::bigint[]))
    AND ($${n + 1}::bigint IS NULL OR EXISTS (
      SELECT 1 FROM facts c
      WHERE c.lh_object_uid = f.lh_object_uid AND c.collection_uid = $${n + 1}::bigint))
    AND f.lh_object_uid NOT BETWEEN ${DATE_UIDS.first} AND ${DATE_UIDS.last}
    AND NOT EXISTS (
      SELECT 1 FROM facts h
      WHERE h.lh_object_uid = f.lh_object_uid AND h.rel_type_uid = 1225
        AND h.rh_object_uid = ANY($${n + 2}::bigint[]))
    AND NOT EXISTS (
      SELECT 1 FROM facts h
      WHERE h.lh_object_uid = f.lh_object_uid AND h.rel_type_uid = 1726
        AND h.rh_object_uid = ANY($${n + 3}::bigint[]))
`;

/**
 * One page of embeddable things in UID order (keyset): $1 after this UID,
 * $2 how many, then `embeddableThingsWhere`'s four from $3.
 */
export const embeddableThingsQuery = `
  SELECT DISTINCT f.lh_object_uid AS uid
  ${embeddableThingsWhere(3)}
    AND f.lh_object_uid > $1::bigint
  ORDER BY f.lh_object_uid
  LIMIT $2
`;

/** How many things are embeddable: `embeddableThingsWhere`'s four from $1. */
export const countEmbeddableThingsQuery = `
  SELECT count(DISTINCT f.lh_object_uid)::int AS total
  ${embeddableThingsWhere(1)}
`;

/**
 * What each thing's embed text is made of (#963), one row per thing:
 * `composeEmbedText` turns it into the text.
 * $1 things, $2 the public collections, $3 the name relations (1980 cone).
 * The text reads public and global facts only, so a private synonym on a
 * library kind never shapes a vector other users search; a thing with no
 * public or global defining fact (it exists only in private collections)
 * reads the collections its defining facts are in. Name facts relate a thing
 * to itself; the library's symbols (5523) carry theirs on the right
 * (`nameTextOf`), with the full name on the left, so both count.
 */
export const embedTextPartsQuery = `
  WITH rows AS (
    SELECT f.fact_uid, f.lh_object_uid AS uid, f.rel_type_uid, f.collection_uid,
      f.lh_object_name, f.rh_object_name, f.full_definition,
      ${nameTextOf("f")} AS name_text,
      f.rel_type_uid IN (1146, 1225, 1726) AS defining
    FROM facts f
    WHERE f.lh_object_uid = ANY($1::bigint[])
      AND (
        f.rel_type_uid IN (1146, 1225, 1726)
        OR (f.rel_type_uid = ANY($3::bigint[])
          AND (f.lh_object_uid = f.rh_object_uid OR f.rel_type_uid = 5523))
      )
  ),
  public_things AS (
    SELECT DISTINCT uid FROM rows
    WHERE defining
      AND (collection_uid IS NULL OR collection_uid = ANY($2::bigint[]))
  ),
  own_collections AS (
    SELECT DISTINCT uid, collection_uid FROM rows
    WHERE defining AND collection_uid IS NOT NULL
  ),
  readable AS (
    SELECT r.* FROM rows r
    WHERE r.collection_uid IS NULL
      OR CASE
        WHEN r.uid IN (SELECT uid FROM public_things)
          THEN r.collection_uid = ANY($2::bigint[])
        ELSE EXISTS (
          SELECT 1 FROM own_collections o
          WHERE o.uid = r.uid AND o.collection_uid = r.collection_uid)
      END
  )
  SELECT uid,
    (array_agg(lh_object_name ORDER BY fact_uid) FILTER (WHERE defining))[1] AS name,
    -- a symbol's row names the thing twice: the symbol, then its full name
    COALESCE(array_agg(name_text ORDER BY fact_uid) FILTER (WHERE NOT defining), '{}')
      || COALESCE(array_agg(lh_object_name ORDER BY fact_uid)
        FILTER (WHERE NOT defining AND name_text <> lh_object_name), '{}') AS names,
    (array_agg(full_definition ORDER BY
        CASE rel_type_uid WHEN 1146 THEN 0 WHEN 1225 THEN 1 ELSE 2 END, fact_uid)
      FILTER (WHERE defining AND COALESCE(full_definition, '') NOT IN ('', '0')))[1] AS definition,
    COALESCE(array_agg(rh_object_name ORDER BY fact_uid) FILTER (WHERE defining), '{}') AS parents
  FROM readable
  GROUP BY uid
`;

// Individuals classified (1225) under any of the kinds $1 (NULL = any kind),
// one row each: their lowest-UID matching classification fact (#1104).
// Positional: $1 kinds, $2 search term, $3 collection ('' = any),
// $4 visible collections, $5 skip, $6 page size.
export const individualsOfKindsQuery = `
  SELECT * FROM (
    SELECT DISTINCT ON (f.lh_object_uid) f.*
    FROM facts f
    WHERE f.rel_type_uid = 1225
      AND ($1::bigint[] IS NULL OR f.rh_object_uid = ANY($1::bigint[]))
      AND lower(COALESCE(f.lh_object_name, '')) LIKE lower('%' || $2 || '%')
      AND ($3 = '' OR f.collection_uid::text = $3)
      AND (f.collection_uid = ANY($4::bigint[]) OR f.collection_uid IS NULL)
    ORDER BY f.lh_object_uid, f.fact_uid
  ) individuals
  ORDER BY individuals.lh_object_name, individuals.lh_object_uid
  OFFSET $5 LIMIT $6
`;

// Count for individualsOfKindsQuery: $1-$4 as there.
export const countIndividualsOfKindsQuery = `
  SELECT COUNT(DISTINCT f.lh_object_uid) AS total
  FROM facts f
  WHERE f.rel_type_uid = 1225
    AND ($1::bigint[] IS NULL OR f.rh_object_uid = ANY($1::bigint[]))
    AND lower(COALESCE(f.lh_object_name, '')) LIKE lower('%' || $2 || '%')
    AND ($3 = '' OR f.collection_uid::text = $3)
    AND (f.collection_uid = ANY($4::bigint[]) OR f.collection_uid IS NULL)
`;

// Count for text search
export const countTextSearchQuery = `
  SELECT COUNT(*) as total
  FROM facts f
  WHERE f.rel_type_uid = ANY($1::bigint[])
    AND (${NAME_MATCH}
    )
    AND ($4 = '' OR $4 IS NULL OR f.collection_uid::text = $4)
    AND (
      $5::bigint[] IS NULL
      OR cardinality($5::bigint[]) = 0
      OR f.lh_object_uid = ANY($5::bigint[])
    )
    AND (
      $6::bigint[] IS NULL
      OR f.collection_uid = ANY($6::bigint[])
      OR f.collection_uid IS NULL
    )
`;

// UID search query
export const uidSearchQuery = `
  SELECT * FROM facts f
  WHERE f.rel_type_uid = ANY($1::bigint[])
    AND f.lh_object_uid = $2
    AND ($3 = '' OR $3 IS NULL OR f.collection_uid::text = $3)
    AND (
      $6::bigint[] IS NULL
      OR f.collection_uid = ANY($6::bigint[])
      OR f.collection_uid IS NULL
    )
  ORDER BY f.lh_object_name
  OFFSET $4 LIMIT $5
`;

// Count for UID search
export const countUIDSearchQuery = `
  SELECT COUNT(*) as total
  FROM facts f
  WHERE f.rel_type_uid = ANY($1::bigint[])
    AND f.lh_object_uid = $2
    AND ($3 = '' OR $3 IS NULL OR f.collection_uid::text = $3)
    AND (
      $4::bigint[] IS NULL
      OR f.collection_uid = ANY($4::bigint[])
      OR f.collection_uid IS NULL
    )
`;

// Specialization hierarchy - finds paths from an entity to the top (730000)
// This is complex in SQL and might need multiple approaches
export const specializationHierarchy = `
  WITH RECURSIVE hierarchy AS (
    -- Direct specialization to entity (730000)
    SELECT
      f.fact_uid,
      f.lh_object_uid as start_uid,
      f.rh_object_uid as end_uid,
      f.rel_type_uid,
      ARRAY[f.fact_uid] as path,
      ARRAY[f.lh_object_uid, f.rh_object_uid] as node_path,
      1 as depth
    FROM facts f
    WHERE f.lh_object_uid = $1
      AND f.rel_type_uid = ANY($2::bigint[])
      AND f.rh_object_uid = 730000

    UNION ALL

    -- Recursive specializations
    SELECT
      f.fact_uid,
      h.start_uid,
      f.rh_object_uid as end_uid,
      f.rel_type_uid,
      h.path || f.fact_uid,
      h.node_path || f.rh_object_uid,
      h.depth + 1
    FROM facts f
    INNER JOIN hierarchy h ON f.lh_object_uid = h.end_uid
    WHERE f.rel_type_uid = 1146  -- only follow specialization relations
      AND NOT f.rh_object_uid = ANY(h.node_path)  -- prevent cycles
      AND h.depth < 100  -- max depth
  )
  SELECT * FROM hierarchy
  WHERE end_uid = 730000  -- only paths that reach the top
`;

// All subtype paths - finds all entities that specialize the given entity
export const allSubtypePaths = `
  WITH RECURSIVE subtypes AS (
    -- Direct subtypes
    SELECT
      f.fact_uid,
      f.lh_object_uid,
      f.rh_object_uid,
      ARRAY[f.fact_uid] as path,
      ARRAY[f.lh_object_uid] as node_path,
      1 as depth
    FROM facts f
    WHERE f.rh_object_uid = $1
      AND f.rel_type_uid = 1146  -- specialization relation

    UNION ALL

    -- Recursive subtypes (entities that specialize the subtypes)
    SELECT
      f.fact_uid,
      f.lh_object_uid,
      f.rh_object_uid,
      s.path || f.fact_uid,
      s.node_path || f.lh_object_uid,
      s.depth + 1
    FROM facts f
    INNER JOIN subtypes s ON f.rh_object_uid = s.lh_object_uid
    WHERE f.rel_type_uid = 1146
      AND NOT f.lh_object_uid = ANY(s.node_path)  -- prevent cycles
      AND s.depth < 10  -- max depth as in original query
  )
  SELECT * FROM subtypes
`;

// Specialization fact for a specific entity
// $2: visibleCollections (bigint[] | null) — null bypasses filter (internal use)
export const specializationFact = `
  SELECT * FROM facts
  WHERE rel_type_uid = 1146 AND lh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Qualification fact (aspect/property)
// $2: visibleCollections (bigint[] | null)
export const qualificationFact = `
  SELECT * FROM facts
  WHERE rel_type_uid = 1726 AND lh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Qualifications of an entity (where entity is qualified by something)
// $2: visibleCollections (bigint[] | null)
export const qualificationsFact = `
  SELECT * FROM facts
  WHERE rel_type_uid = 1726 AND rh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get supertypes of an entity
// $2: visibleCollections (bigint[] | null)
export const supertypes = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 1146
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get subtypes of an entity (specializations or qualifications)
// $2: visibleCollections (bigint[] | null)
export const subtypes = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND (rel_type_uid = 1146 OR rel_type_uid = 1726)
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get entities classified as the given type
// $2: visibleCollections (bigint[] | null)
export const classified = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = 1225
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get entities classified as any of the given types (optimized for recursive case)
// $2: visibleCollections (bigint[] | null)
export const classifiedMultiple = `
  SELECT * FROM facts
  WHERE rh_object_uid = ANY($1::bigint[]) AND rel_type_uid = 1225
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Classification fact for an entity
// $2: visibleCollections (bigint[] | null)
export const classificationFact = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 1225
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Required role 1
// $2: visibleCollections (bigint[] | null)
export const requiredRole1 = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 4731
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Required role 2
// $2: visibleCollections (bigint[] | null)
export const requiredRole2 = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 4733
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Relations requiring a specific role
// $2: visibleCollections (bigint[] | null)
export const requiringRelations = `
  SELECT * FROM facts
  WHERE (rel_type_uid = 4731 OR rel_type_uid = 4733) AND rh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get fact by fact_uid
// $2: visibleCollections (bigint[] | null)
export const factFromFactUID = `
  SELECT * FROM facts
  WHERE fact_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Possible role players
// $2: visibleCollections (bigint[] | null)
export const possibleRolePlayers = `
  SELECT * FROM facts
  WHERE rel_type_uid = 4714 AND rh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Possible roles
// $2: visibleCollections (bigint[] | null)
export const possibleRoles = `
  SELECT * FROM facts
  WHERE rel_type_uid = 4714 AND lh_object_uid = $1
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Synonyms (self-referential)
// $2: visibleCollections (bigint[] | null)
export const synonyms = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid = 1981
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Inverses (self-referential)
// $2: visibleCollections (bigint[] | null)
export const inverses = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rh_object_uid = $1 AND rel_type_uid = 1986
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Create fact - PostgreSQL INSERT
export const createFact = `
  INSERT INTO facts (
    fact_uid, lh_object_uid, rh_object_uid, rel_type_uid,
    lh_object_name, rh_object_name, rel_type_name,
    partial_definition, full_definition,
    collection_uid, collection_name,
    language_uid, language,
    approval_status, author, reference,
    sequence,
    lh_context_uid, lh_context_name, lh_role_uid, lh_role_name, lh_cardinalities,
    rh_role_uid, rh_role_name, rh_cardinalities,
    uom_uid, uom_name,
    remarks, successor_uid,
    effective_from, latest_update,
    validity_context_uid, validity_context_name,
    intention,
    created_at, updated_at
  ) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
    $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
    $31, $32, $33, $34,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
  RETURNING *
`;

// Get highest UID within a range
export const highestUID = `
  SELECT MAX(uid) as highestValue FROM (
    SELECT fact_uid as uid FROM facts
    WHERE fact_uid > $1 AND fact_uid < $2
    UNION ALL
    SELECT lh_object_uid as uid FROM facts
    WHERE lh_object_uid > $1 AND lh_object_uid < $2
    UNION ALL
    SELECT rh_object_uid as uid FROM facts
    WHERE rh_object_uid > $1 AND rh_object_uid < $2
  ) as all_uids
`;

// Facts about an individual entity
// $2: visibleCollections (bigint[] | null)
export const factsAboutIndividual = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Intrinsic aspects definition
// $2: visibleCollections (bigint[] | null)
export const intrinsicAspectsDef = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 5848
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Qualitative aspects definition
// $2: visibleCollections (bigint[] | null)
export const qualitativeAspectsDef = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = 5283
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Qualifications of an aspect
// $2: visibleCollections (bigint[] | null)
export const qualificationsOfAspect = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = 1726
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Intended functions definition
export const intendedFunctionsDef = `
  SELECT * FROM facts
  WHERE rel_type_uid = 5536
`;

// Parts definition
// $2: visibleCollections (bigint[] | null)
export const partsDef = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1) AND rel_type_uid = 5519
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Collections definition
// $2: visibleCollections (bigint[] | null)
export const collectionsDef = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
    AND (rel_type_uid = 5713 OR rel_type_uid = 5013)
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// All facts involving an entity
// $2: visibleCollections (bigint[] | null)
export const allFactsInvolvingEntity = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

/////////////////////////////////////////////////////////////
// DELETE/UPDATE Queries
/////////////////////////////////////////////////////////////

// Delete fact
export const deleteFactQuery = `
  DELETE FROM facts WHERE fact_uid = $1 RETURNING *
`;

// Delete entity - removes all facts involving this entity
export const deleteEntityQuery = `
  DELETE FROM facts
  WHERE lh_object_uid = $1 OR rh_object_uid = $1
  RETURNING *
`;

// Batch queries for cache building
export const getFactsBatch = `
  SELECT * FROM facts
  ORDER BY fact_uid ASC
  OFFSET $1 LIMIT $2
`;

// Get facts batch filtered by relation type
export const getFactsBatchOnRelationType = `
  SELECT * FROM facts
  WHERE rel_type_uid = ANY($1::bigint[])
  ORDER BY fact_uid ASC
  OFFSET $2 LIMIT $3
`;

// Get total facts count
export const getFactsCount = `
  SELECT COUNT(*) as count FROM facts
`;

// Fact instances of a relation type (exact or cone), collection-scoped, paginated
// $1: relation type uids (bigint[]), $2: visibleCollections (bigint[] | null), $3: offset, $4: limit
export const factsByRelationTypeQuery = `
  SELECT * FROM facts
  WHERE rel_type_uid = ANY($1::bigint[])
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
  ORDER BY fact_uid ASC
  OFFSET $3 LIMIT $4
`;

// Companion count for factsByRelationTypeQuery
export const countFactsByRelationTypeQuery = `
  SELECT COUNT(*) as total FROM facts
  WHERE rel_type_uid = ANY($1::bigint[])
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Update fact definitions
export const updateFactDefinitionQuery = `
  UPDATE facts
  SET full_definition = $2,
      partial_definition = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE fact_uid = $1
  RETURNING *
`;

// Update fact collection
export const updateFactCollectionQuery = `
  UPDATE facts
  SET collection_uid = $2,
      collection_name = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE fact_uid = $1
  RETURNING *
`;

// Update fact name
export const updateFactNameQuery = `
  UPDATE facts
  SET lh_object_name = $2,
      updated_at = CURRENT_TIMESTAMP
  WHERE fact_uid = $1
  RETURNING *
`;

// Update both fact names
export const updateFactNamesQuery = `
  UPDATE facts
  SET lh_object_name = $2,
      rh_object_name = $3,
      updated_at = CURRENT_TIMESTAMP
  WHERE fact_uid = $1
  RETURNING *
`;

/////////////////////////////////////////////////////////////
// Kind management queries
/////////////////////////////////////////////////////////////

// Get list of kinds with sorting and pagination
// $5: visibleCollections (bigint[] | null)
export const getListOfKindsQuery = `
  SELECT * FROM facts
  WHERE (rel_type_uid = 1146 OR rel_type_uid = 1726)
    AND ($5::bigint[] IS NULL OR collection_uid = ANY($5::bigint[]) OR collection_uid IS NULL)
  ORDER BY
    CASE WHEN $1 = 'ASC' THEN
      CASE $2
        WHEN 'lh_object_name' THEN lh_object_name
        WHEN 'rh_object_name' THEN rh_object_name
        WHEN 'fact_uid' THEN fact_uid::text
        ELSE lh_object_name
      END
    END ASC,
    CASE WHEN $1 = 'DESC' THEN
      CASE $2
        WHEN 'lh_object_name' THEN lh_object_name
        WHEN 'rh_object_name' THEN rh_object_name
        WHEN 'fact_uid' THEN fact_uid::text
        ELSE lh_object_name
      END
    END DESC
  OFFSET $3 LIMIT $4
`;

// Count kinds
// $1: visibleCollections (bigint[] | null)
export const countKindsQuery = `
  SELECT COUNT(*) as total FROM facts
  WHERE (rel_type_uid = 1146 OR rel_type_uid = 1726)
    AND ($1::bigint[] IS NULL OR collection_uid = ANY($1::bigint[]) OR collection_uid IS NULL)
`;

// Remove supertype
export const removeSupertypeQuery = `
  DELETE FROM facts
  WHERE lh_object_uid = $1
    AND rh_object_uid = $2
    AND rel_type_uid = 1146
  RETURNING *
`;

// All related facts between two entities
// $3: visibleCollections (bigint[] | null)
export const allRelatedFactsQuery = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rh_object_uid = $2
    AND ($3::bigint[] IS NULL OR collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// All related facts (reverse direction)
// $3: visibleCollections (bigint[] | null)
export const allRelatedFactsQueryb = `
  SELECT * FROM facts
  WHERE lh_object_uid = $2 AND rh_object_uid = $1
    AND ($3::bigint[] IS NULL OR collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// All related facts with specific relation types
// $3: visibleCollections (bigint[] | null)
export const allRelatedFactsQueryc = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])
    AND ($3::bigint[] IS NULL OR collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// The facts of exactly these relation types with $1 on EITHER end (#1251),
// in the caller's collections: Archivist's core sample. Which end plays which
// role is the caller's to read (Clarity2's readings, #1248). Two arms so each
// uses its uid index; the second leaves out the facts the first returns.
// $3: visibleCollections (bigint[])
export const factsOnEitherEndQuery = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])
    AND (collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
  UNION ALL
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND lh_object_uid <> $1
    AND rel_type_uid = ANY($2::bigint[])
    AND (collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// All related facts with specific relation types (reverse)
// $3: visibleCollections (bigint[] | null)
export const allRelatedFactsQueryd = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])
    AND ($3::bigint[] IS NULL OR collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// Specialization hierarchy for linearization (inline version)
// This returns the facts that form the specialization path from an entity to 730000.
// Every ancestor's full parent set is returned; the row order within a level is
// unspecified, and calculateLineage orders parents itself (orderParents, #1059).
export const specializationHierarchyInline = `
  WITH RECURSIVE hierarchy AS (
    -- Start from the given entity
    SELECT f.*, 1 as level, ARRAY[f.fact_uid] as path_facts
    FROM facts f
    WHERE f.lh_object_uid = $1
    AND f.rel_type_uid = ANY($2::bigint[])
    AND ($3::bigint[] IS NULL OR f.collection_uid = ANY($3::bigint[]) OR f.collection_uid IS NULL)

    UNION ALL

    -- Recursively follow specialization relationships
    SELECT f2.*, h.level + 1, h.path_facts || f2.fact_uid
    FROM facts f2
    JOIN hierarchy h ON f2.lh_object_uid = h.rh_object_uid
    WHERE f2.rel_type_uid = ANY($2::bigint[])
    AND ($3::bigint[] IS NULL OR f2.collection_uid = ANY($3::bigint[]) OR f2.collection_uid IS NULL)
    AND h.level < 100
    AND NOT (f2.fact_uid = ANY(h.path_facts))  -- Prevent cycles
  )
  SELECT * FROM hierarchy
  ORDER BY level
`;

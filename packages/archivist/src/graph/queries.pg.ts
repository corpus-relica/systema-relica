import { isDateUidSql, uidOrderSql } from "@relica/types";
import { byFactUid } from "./uid-order";

/**
 * SQL: the name a fact row gives its left-hand thing, which for a library symbol
 * is the text on the right.
 */
export const nameTextOf = (alias: string) =>
  `(CASE WHEN ${alias}.rel_type_uid = '5523' AND ${alias}.rel_type_name = 'is symbolised by' THEN ${alias}.rh_object_name ELSE ${alias}.lh_object_name END)`;

const FACT_NAME_TEXT = nameTextOf("f");

const NAME_MATCH = `
      CASE
        WHEN $2 = true THEN ${FACT_NAME_TEXT} ILIKE replace(replace(replace($3, '\\', '\\\\'), '%', '\\%'), '_', '\\_')
        ELSE ${FACT_NAME_TEXT} ILIKE '%' || $3 || '%'
      END`;

export const textSearchQuery = `
  SELECT * FROM facts f
  WHERE f.rel_type_uid = ANY($1::text[])
    AND (${NAME_MATCH}
    )
    AND ($4 = '' OR $4 IS NULL OR f.collection_uid = $4)
    AND (
      $5::text[] IS NULL
      OR cardinality($5::text[]) = 0
      OR f.lh_object_uid = ANY($5::text[])
    )
    AND (
      $8::text[] IS NULL
      OR f.collection_uid = ANY($8::text[])
      OR f.collection_uid IS NULL
    )
  ORDER BY ${FACT_NAME_TEXT}
  OFFSET $6 LIMIT $7
`;

/** SQL: a term as an ILIKE pattern that matches its wildcards as plain characters. */
const literalPattern = (param: string) =>
  `replace(replace(replace(${param}, '\\', '\\\\'), '%', '\\%'), '_', '\\_')`;

/** SQL: whether fact `alias` is global or in the caller's collections. */
const inScope = (alias: string, scope = "$4") =>
  `(${alias}.collection_uid = ANY(${scope}::text[]) OR ${alias}.collection_uid IS NULL)`;

/** SQL: whether a thing has a fact in scope of relation `rel` on its left. */
const has = (uid: string, rel: string, extra = "", scope = "$4") =>
  `EXISTS (SELECT 1 FROM facts h WHERE h.lh_object_uid = ${uid} AND h.rel_type_uid = '${rel}'${extra} AND ${inScope("h", scope)})`;

/** SQL: whether a thing is a value, with a 1726 fact and no 1146 fact in scope. */
const isValue = (uid: string, scope = "$4") =>
  `(${has(uid, "1726", "", scope)} AND NOT ${has(uid, "1146", "", scope)})`;

interface ThingRuleParams {
  scope: string;
  temporalKinds: string;
  individualsOnly: string;
  individualKinds: string;
  valuesOf: string;
  kindCone: string;
  informationKinds: string;
}

/**
 * SQL: whether a search may answer a thing, by name or by meaning. Dates and
 * temporal individuals never; values only when their kind's are asked for, or
 * when they are pieces of information and no kind cone is given.
 */
const thingRules = (uid: string, p: ThingRuleParams) => `
    NOT ${isDateUidSql(uid)}
    AND NOT ${has(uid, "1225", ` AND h.rh_object_uid = ANY(${p.temporalKinds}::text[])`, p.scope)}
    AND (
      NOT ${p.individualsOnly}
      OR ${has(uid, "1225", ` AND (${p.individualKinds}::text[] IS NULL OR h.rh_object_uid = ANY(${p.individualKinds}::text[]))`, p.scope)}
    )
    AND (
      CASE
        WHEN ${p.valuesOf}::text[] IS NULL THEN NOT ${isValue(uid, p.scope)}
          OR (${p.kindCone}::text[] IS NULL
            AND ${has(uid, "1726", ` AND h.rh_object_uid = ANY(${p.informationKinds}::text[])`, p.scope)})
        ELSE ${isValue(uid, p.scope)}
          AND ${has(uid, "1726", ` AND h.rh_object_uid = ANY(${p.valuesOf}::text[])`, p.scope)}
      END
    )`;

export const hybridSearchQuery = `
  WITH matches AS (
    SELECT f.lh_object_uid AS uid, f.fact_uid, f.rel_type_uid AS via,
      ${FACT_NAME_TEXT} AS matched_name,
      CASE
        WHEN f.rel_type_uid = '5523' AND f.rel_type_name = 'is symbolised by'
          THEN f.lh_object_name
        WHEN f.rel_type_uid = ANY($3::text[]) THEN f.rh_object_name
        ELSE f.lh_object_name
      END AS name,
      CASE
        WHEN lower(${FACT_NAME_TEXT}) = lower($1) THEN 1
        ELSE word_similarity($1, ${FACT_NAME_TEXT})
      END AS score,
      similarity($1, ${FACT_NAME_TEXT}) AS whole
    FROM facts f
    WHERE f.rel_type_uid = ANY($2::text[])
      AND ${inScope("f")}
      AND ($13::text[] IS NULL OR f.collection_uid = ANY($13::text[]))
      AND (
        CASE $5
          WHEN 'exact' THEN ${FACT_NAME_TEXT} ILIKE ${literalPattern("$1")}
          WHEN 'prefix' THEN ${FACT_NAME_TEXT} ILIKE ${literalPattern("$1")} || '%'
          ELSE $1 <% ${FACT_NAME_TEXT}
        END
      )
      AND ($6::text[] IS NULL OR f.lh_object_uid = ANY($6::text[]))
  ),
  best AS (
    SELECT DISTINCT ON (uid) *
    FROM matches
    ORDER BY uid, score DESC, whole DESC, (via = ANY($3::text[])), ${byFactUid()}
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
      OR NOT ${has("b.uid", "1726", " AND h.rh_object_uid = ANY($10::text[])")}
    )
  ORDER BY b.score DESC, b.whole DESC, b.name, ${uidOrderSql("b.uid")}
  LIMIT $12
`;

export const vectorSearchQuery = `
  WITH near AS (
    SELECT e.uid, 1 - (e.embedding <=> $1::vector) AS similarity
    FROM entity_embeddings e
    WHERE e.model_id = $2
      AND ($5::text[] IS NULL OR e.uid = ANY($5::text[]))
      AND EXISTS (
        SELECT 1 FROM facts d
        WHERE d.lh_object_uid = e.uid AND d.rel_type_uid IN ('1146', '1225', '1726')
          AND ${inScope("d")}
          AND ($11::text[] IS NULL OR d.collection_uid = ANY($11::text[]))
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
      AND NOT ${has("e.uid", "1726", " AND h.rh_object_uid = ANY($9::text[])")}
    ORDER BY e.embedding <=> $1::vector
    LIMIT $3
  )
  SELECT n.uid, own.name, own.via, n.similarity
  FROM near n
  CROSS JOIN LATERAL (
    SELECT o.lh_object_name AS name, o.rel_type_uid AS via
    FROM facts o
    WHERE o.lh_object_uid = n.uid AND o.rel_type_uid IN ('1146', '1225', '1726')
      AND ${inScope("o")}
    ORDER BY CASE o.rel_type_uid WHEN '1146' THEN 0 WHEN '1225' THEN 1 ELSE 2 END,
      ${byFactUid("o.fact_uid")}
    LIMIT 1
  ) own
  WHERE n.similarity >= $12
  ORDER BY n.similarity DESC, ${uidOrderSql("n.uid")}
`;

export const VECTOR_SEARCH_SETTINGS = {
  "hnsw.ef_search": "100",
  "hnsw.iterative_scan": "relaxed_order",
  "hnsw.max_scan_tuples": "50000",
};

export const entityDefinitionsQuery = `
  SELECT f.lh_object_uid AS uid,
    (array_agg(COALESCE(f.partial_definition, '') ORDER BY
      (COALESCE(f.partial_definition, '') = ''),
      CASE f.rel_type_uid WHEN '1146' THEN 0 WHEN '1225' THEN 1 ELSE 2 END,
      ${byFactUid("f.fact_uid")}))[1] AS definition,
    json_agg(json_build_object(
      'uid', f.rh_object_uid,
      'name', COALESCE(f.rh_object_name, ''),
      'via', f.rel_type_uid
    ) ORDER BY ${byFactUid("f.fact_uid")}) AS parents
  FROM facts f
  WHERE f.lh_object_uid = ANY($1::text[])
    AND f.rel_type_uid IN ('1146', '1225', '1726')
    AND (f.collection_uid = ANY($2::text[]) OR f.collection_uid IS NULL)
  GROUP BY f.lh_object_uid
`;

/**
 * SQL: the things that get an embedding. Dates, temporal individuals and values
 * of number kinds don't. Its four parameters start at `$n`.
 */
const embeddableThingsWhere = (n: number) => `
  FROM facts f
  WHERE f.rel_type_uid IN ('1146', '1225', '1726')
    AND ($${n}::text[] IS NULL OR f.lh_object_uid = ANY($${n}::text[]))
    AND ($${n + 1}::text IS NULL OR EXISTS (
      SELECT 1 FROM facts c
      WHERE c.lh_object_uid = f.lh_object_uid AND c.collection_uid = $${n + 1}::text))
    AND NOT ${isDateUidSql("f.lh_object_uid")}
    AND NOT EXISTS (
      SELECT 1 FROM facts h
      WHERE h.lh_object_uid = f.lh_object_uid AND h.rel_type_uid = '1225'
        AND h.rh_object_uid = ANY($${n + 2}::text[]))
    AND NOT EXISTS (
      SELECT 1 FROM facts h
      WHERE h.lh_object_uid = f.lh_object_uid AND h.rel_type_uid = '1726'
        AND h.rh_object_uid = ANY($${n + 3}::text[]))
`;

export const embeddableThingsQuery = `
  SELECT DISTINCT f.lh_object_uid AS uid
  ${embeddableThingsWhere(3)}
    AND f.lh_object_uid > $1::text
  ORDER BY f.lh_object_uid
  LIMIT $2
`;

export const countEmbeddableThingsQuery = `
  SELECT count(DISTINCT f.lh_object_uid)::int AS total
  ${embeddableThingsWhere(1)}
`;

export const embedTextPartsQuery = `
  WITH rows AS (
    SELECT f.fact_uid, f.lh_object_uid AS uid, f.rel_type_uid, f.collection_uid,
      f.lh_object_name, f.rh_object_name, f.full_definition,
      ${nameTextOf("f")} AS name_text,
      f.rel_type_uid IN ('1146', '1225', '1726') AS defining
    FROM facts f
    WHERE f.lh_object_uid = ANY($1::text[])
      AND (
        f.rel_type_uid IN ('1146', '1225', '1726')
        OR (f.rel_type_uid = ANY($3::text[])
          AND (f.lh_object_uid = f.rh_object_uid OR f.rel_type_uid = '5523'))
      )
  ),
  public_things AS (
    SELECT DISTINCT uid FROM rows
    WHERE defining
      AND (collection_uid IS NULL OR collection_uid = ANY($2::text[]))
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
          THEN r.collection_uid = ANY($2::text[])
        ELSE EXISTS (
          SELECT 1 FROM own_collections o
          WHERE o.uid = r.uid AND o.collection_uid = r.collection_uid)
      END
  )
  SELECT uid,
    (array_agg(lh_object_name ORDER BY ${byFactUid()}) FILTER (WHERE defining))[1] AS name,
    COALESCE(array_agg(name_text ORDER BY ${byFactUid()}) FILTER (WHERE NOT defining), '{}')
      || COALESCE(array_agg(lh_object_name ORDER BY ${byFactUid()})
        FILTER (WHERE NOT defining AND name_text <> lh_object_name), '{}') AS names,
    (array_agg(full_definition ORDER BY
        CASE rel_type_uid WHEN '1146' THEN 0 WHEN '1225' THEN 1 ELSE 2 END, ${byFactUid()})
      FILTER (WHERE defining AND COALESCE(full_definition, '') NOT IN ('', '0')))[1] AS definition,
    COALESCE(array_agg(rh_object_name ORDER BY ${byFactUid()}) FILTER (WHERE defining), '{}') AS parents
  FROM readable
  GROUP BY uid
`;

export const individualsOfKindsQuery = `
  SELECT * FROM (
    SELECT DISTINCT ON (f.lh_object_uid) f.*
    FROM facts f
    WHERE f.rel_type_uid = '1225'
      AND ($1::text[] IS NULL OR f.rh_object_uid = ANY($1::text[]))
      AND lower(COALESCE(f.lh_object_name, '')) LIKE lower('%' || $2 || '%')
      AND ($3 = '' OR f.collection_uid = $3)
      AND (f.collection_uid = ANY($4::text[]) OR f.collection_uid IS NULL)
    ORDER BY f.lh_object_uid, ${byFactUid("f.fact_uid")}
  ) individuals
  ORDER BY individuals.lh_object_name, individuals.lh_object_uid
  OFFSET $5 LIMIT $6
`;

export const countIndividualsOfKindsQuery = `
  SELECT COUNT(DISTINCT f.lh_object_uid)::int AS total
  FROM facts f
  WHERE f.rel_type_uid = '1225'
    AND ($1::text[] IS NULL OR f.rh_object_uid = ANY($1::text[]))
    AND lower(COALESCE(f.lh_object_name, '')) LIKE lower('%' || $2 || '%')
    AND ($3 = '' OR f.collection_uid = $3)
    AND (f.collection_uid = ANY($4::text[]) OR f.collection_uid IS NULL)
`;

export const countTextSearchQuery = `
  SELECT COUNT(*)::int as total
  FROM facts f
  WHERE f.rel_type_uid = ANY($1::text[])
    AND (${NAME_MATCH}
    )
    AND ($4 = '' OR $4 IS NULL OR f.collection_uid = $4)
    AND (
      $5::text[] IS NULL
      OR cardinality($5::text[]) = 0
      OR f.lh_object_uid = ANY($5::text[])
    )
    AND (
      $6::text[] IS NULL
      OR f.collection_uid = ANY($6::text[])
      OR f.collection_uid IS NULL
    )
`;

export const uidSearchQuery = `
  SELECT * FROM facts f
  WHERE f.rel_type_uid = ANY($1::text[])
    AND f.lh_object_uid = $2
    AND ($3 = '' OR $3 IS NULL OR f.collection_uid = $3)
    AND (
      $6::text[] IS NULL
      OR f.collection_uid = ANY($6::text[])
      OR f.collection_uid IS NULL
    )
  ORDER BY f.lh_object_name
  OFFSET $4 LIMIT $5
`;

export const countUIDSearchQuery = `
  SELECT COUNT(*)::int as total
  FROM facts f
  WHERE f.rel_type_uid = ANY($1::text[])
    AND f.lh_object_uid = $2
    AND ($3 = '' OR $3 IS NULL OR f.collection_uid = $3)
    AND (
      $4::text[] IS NULL
      OR f.collection_uid = ANY($4::text[])
      OR f.collection_uid IS NULL
    )
`;

export const supertypes = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = '1146'
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const subtypes = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND (rel_type_uid = '1146' OR rel_type_uid = '1726')
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const classified = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = '1225'
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const classifiedMultiple = `
  SELECT * FROM facts
  WHERE rh_object_uid = ANY($1::text[]) AND rel_type_uid = '1225'
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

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
    creator_uid, author_uid,
    created_at, updated_at
  ) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16,
    $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30,
    $31, $32, $33, $34, $35, $36,
    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  )
  RETURNING *
`;

export const factsAboutIndividual = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const allFactsInvolvingEntity = `
  SELECT * FROM facts
  WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const deleteFactQuery = `
  DELETE FROM facts WHERE fact_uid = $1 RETURNING *
`;

export const deleteEntityQuery = `
  DELETE FROM facts
  WHERE lh_object_uid = $1 OR rh_object_uid = $1
  RETURNING *
`;

export const getFactsBatch = `
  SELECT * FROM facts
  ORDER BY ${byFactUid()}
  OFFSET $1 LIMIT $2
`;

export const getFactsBatchOnRelationType = `
  SELECT * FROM facts
  WHERE rel_type_uid = ANY($1::text[])
  ORDER BY ${byFactUid()}
  OFFSET $2 LIMIT $3
`;

export const getFactsCount = `
  SELECT COUNT(*)::int as count FROM facts
`;

export const factsByRelationTypeQuery = `
  SELECT * FROM facts
  WHERE rel_type_uid = ANY($1::text[])
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
  ORDER BY ${byFactUid()}
  OFFSET $3 LIMIT $4
`;

export const countFactsByRelationTypeQuery = `
  SELECT COUNT(*)::int as total FROM facts
  WHERE rel_type_uid = ANY($1::text[])
    AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

export const allRelatedFactsQuery = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rh_object_uid = $2
    AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
`;

export const allRelatedFactsQueryb = `
  SELECT * FROM facts
  WHERE lh_object_uid = $2 AND rh_object_uid = $1
    AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
`;

export const allRelatedFactsQueryc = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = ANY($2::text[])
    AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
`;

export const factsOnEitherEndQuery = `
  SELECT * FROM facts
  WHERE lh_object_uid = $1 AND rel_type_uid = ANY($2::text[])
    AND (collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
  UNION ALL
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND lh_object_uid <> $1
    AND rel_type_uid = ANY($2::text[])
    AND (collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
`;

export const allRelatedFactsQueryd = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = ANY($2::text[])
    AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
`;

export const specializationHierarchyInline = `
  WITH RECURSIVE hierarchy AS (
    SELECT f.*, 1 as level, ARRAY[f.fact_uid] as path_facts
    FROM facts f
    WHERE f.lh_object_uid = $1
    AND f.rel_type_uid = ANY($2::text[])
    AND ($3::text[] IS NULL OR f.collection_uid = ANY($3::text[]) OR f.collection_uid IS NULL)

    UNION ALL

    SELECT f2.*, h.level + 1, h.path_facts || f2.fact_uid
    FROM facts f2
    JOIN hierarchy h ON f2.lh_object_uid = h.rh_object_uid
    WHERE f2.rel_type_uid = ANY($2::text[])
    AND ($3::text[] IS NULL OR f2.collection_uid = ANY($3::text[]) OR f2.collection_uid IS NULL)
    AND h.level < 100
    AND NOT (f2.fact_uid = ANY(h.path_facts))
  )
  SELECT * FROM hierarchy
  ORDER BY level
`;

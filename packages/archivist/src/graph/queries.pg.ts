/**
 * PostgreSQL query equivalents for Neo4j Cypher queries
 * These map to the facts table structure in PostgreSQL
 */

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

// Text search query with various filters
export const textSearchQuery = `
  SELECT * FROM facts f
  WHERE f.rel_type_uid = ANY($1::bigint[])
    AND (
      CASE
        WHEN $2 = true THEN lower(f.lh_object_name) = lower($3)
        ELSE lower(f.lh_object_name) LIKE lower('%' || $3 || '%')
      END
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
  ORDER BY f.lh_object_name
  OFFSET $6 LIMIT $7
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
    AND (
      CASE
        WHEN $2 = true THEN lower(f.lh_object_name) = lower($3)
        ELSE lower(f.lh_object_name) LIKE lower('%' || $3 || '%')
      END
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

// All related facts with specific relation types (reverse)
// $3: visibleCollections (bigint[] | null)
export const allRelatedFactsQueryd = `
  SELECT * FROM facts
  WHERE rh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])
    AND ($3::bigint[] IS NULL OR collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
`;

// Get subtypes cone - all subtypes of a given entity
// $2: visibleCollections (bigint[] | null)
export const subtypesCone = `
  SELECT DISTINCT lh_object_uid as uid
  FROM facts
  WHERE rh_object_uid = $1
  AND rel_type_uid = 1146
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
`;

// Get supertypes - all supertypes of a given entity
// $2: visibleCollections (bigint[] | null)
export const supertypesQuery = `
  SELECT DISTINCT rh_object_uid as uid
  FROM facts
  WHERE lh_object_uid = $1
  AND rel_type_uid = 1146
    AND ($2::bigint[] IS NULL OR collection_uid = ANY($2::bigint[]) OR collection_uid IS NULL)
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

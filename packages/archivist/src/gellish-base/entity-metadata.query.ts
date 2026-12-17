// Scope constrains defining facts AND every traversed edge; global cones cannot
// provide this guarantee. NULL collection facts retain existing read semantics.
const SEEDS = `
definitive AS (
  SELECT lh_object_uid AS uid, rel_type_uid, rh_object_uid
  FROM facts
  WHERE lh_object_uid = ANY($1::text[])
    AND rel_type_uid IN ('1146', '1225', '1726')
    AND (collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
), natures AS (
  SELECT uid, CASE WHEN uid = '730000' THEN 'anything'
    WHEN bool_or(rel_type_uid = '1146') THEN 'kind'
    WHEN bool_or(rel_type_uid = '1225') THEN 'individual'
    ELSE 'qualification' END AS nature
  FROM definitive GROUP BY uid
  UNION
  SELECT '730000', 'anything'
  WHERE '730000' = ANY($1::text[]) AND EXISTS (
    SELECT 1 FROM facts
    WHERE (lh_object_uid = '730000' OR rh_object_uid = '730000')
      AND (collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
  )
), seeds AS (
  SELECT n.uid, CASE WHEN n.nature = 'individual' THEN d.rh_object_uid
    ELSE n.uid END AS ancestor
  FROM natures n LEFT JOIN definitive d
    ON d.uid = n.uid AND d.rel_type_uid = '1225'
)`;

// UNION deduplicates stable (entity, ancestor) pairs, terminating even on cycles.
export const ENTITY_METADATA_QUERY = `
WITH RECURSIVE ${SEEDS.trim()}, ancestry(uid, ancestor) AS (
  SELECT uid, ancestor FROM seeds
  UNION
  SELECT a.uid, f.rh_object_uid
  FROM ancestry a JOIN facts f ON f.lh_object_uid = a.ancestor
  WHERE f.rel_type_uid IN ('1146', '1726')
    AND (f.collection_uid = ANY($2::text[]) OR f.collection_uid IS NULL)
)
SELECT n.uid, n.nature,
  min(array_position($3::text[], a.ancestor)) AS category_index
FROM natures n JOIN ancestry a ON a.uid = n.uid
GROUP BY n.uid, n.nature
`;

/**
 * How far the depth walk goes. Counting steps makes every (entity, ancestor,
 * steps) row distinct, so a cycle no longer ends the walk; one that reaches
 * the cap gives no depth.
 */
export const ENTITY_DEPTH_CAP = 100;

// The same walk, counting steps (#1401). The category is chosen as above; the
// depth is the longest route to that category's root, or to 730000 for things
// in "anything". Individuals start at their kinds, so they stand at their
// deepest kind's depth.
export const ENTITY_METADATA_DEPTH_QUERY = `
WITH RECURSIVE ${SEEDS.trim()}, ancestry(uid, ancestor, steps) AS (
  SELECT uid, ancestor, 0 FROM seeds
  UNION
  SELECT a.uid, f.rh_object_uid, a.steps + 1
  FROM ancestry a JOIN facts f ON f.lh_object_uid = a.ancestor
  WHERE f.rel_type_uid IN ('1146', '1726')
    AND (f.collection_uid = ANY($2::text[]) OR f.collection_uid IS NULL)
    AND a.steps < ${ENTITY_DEPTH_CAP}
), categorized AS (
  SELECT n.uid, n.nature,
    min(array_position($3::text[], a.ancestor)) AS category_index,
    max(a.steps) AS reach
  FROM natures n JOIN ancestry a ON a.uid = n.uid
  GROUP BY n.uid, n.nature
)
SELECT c.uid, c.nature, c.category_index,
  CASE WHEN c.reach < ${ENTITY_DEPTH_CAP} THEN max(a.steps) END AS depth
FROM categorized c LEFT JOIN ancestry a ON a.uid = c.uid
  AND a.ancestor = CASE
    WHEN c.nature = 'anything' OR c.category_index IS NULL THEN '730000'
    ELSE ($3::text[])[c.category_index] END
GROUP BY c.uid, c.nature, c.category_index, c.reach
`;

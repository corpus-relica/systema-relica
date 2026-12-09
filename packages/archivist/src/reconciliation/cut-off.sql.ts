import { byFactUid, byUid } from "../graph/uid-order";
/**
 * Things cut off from 730000 "anything" (#1397), listed by their BREAK.
 *
 * A thing is grounded by #1073's rule (`fact/grounding.ts`): its own 1146/1726
 * chain reaches 730000, or a kind it is classified as (1225) has one; the
 * subtypes of 1146 and 1726 (e.g. 5277) don't count, as the taxonomy caches
 * don't read them (#1207). Here the rule runs over the whole graph at once,
 * DOWN from the root, instead of up from a few things.
 *
 * Every cut-off thing hangs below a break:
 * - a dead end: something a cut-off thing points at (1146, 1726 or 1225)
 *   that has no 1146/1726 of its own, usually a kind nobody ever defined;
 * - a loop: cut-off kinds whose supertypes lead only round in a circle,
 *   reported once, by its lowest member.
 * What hangs below a break is the cut-off things that reach it going down
 * (their subtypes, values and what is classified as them); a thing with
 * another, grounded parent isn't below anything.
 *
 * Deciding what is cut off is unscoped (being grounded is a property of the
 * thing, #1073); what the answer NAMES is not: $1 = the caller's visible
 * collections, and a thing (or break) counts as visible when a defining fact
 * naming it is in one of them or global. A break is named from, and placed
 * in the collection of, the lowest visible fact pointing at it. ~1 s on dev.
 * Internal only: the service filters and counts what the caller can't see.
 */
export const cutOffBreaksQuery = `
WITH RECURSIVE
tax AS MATERIALIZED (
  SELECT DISTINCT lh_object_uid AS lh, rh_object_uid AS rh, rel_type_uid AS rel
  FROM facts WHERE rel_type_uid IN ('1146', '1726')
),
cls AS MATERIALIZED (
  SELECT DISTINCT lh_object_uid AS lh, rh_object_uid AS rh
  FROM facts WHERE rel_type_uid = '1225'
),
links AS MATERIALIZED (
  SELECT lh, rh FROM tax UNION SELECT lh, rh FROM cls
),
reach(u) AS (
  SELECT '730000' COLLATE "C"
  UNION SELECT t.lh FROM tax t JOIN reach r ON t.rh = r.u
),
grounded AS MATERIALIZED (
  SELECT u FROM reach
  UNION SELECT c.lh FROM cls c JOIN reach r ON c.rh = r.u
),
cut AS MATERIALIZED (
  SELECT x FROM (SELECT lh AS x FROM links UNION SELECT rh FROM links) t
  WHERE NOT EXISTS (SELECT 1 FROM grounded g WHERE g.u = t.x)
),
dead AS MATERIALIZED (
  SELECT DISTINCT l.rh AS b FROM links l JOIN cut c ON c.x = l.lh
  WHERE NOT EXISTS (SELECT 1 FROM tax t WHERE t.lh = l.rh)
),
up(s, u) AS (
  SELECT t.lh, t.rh FROM tax t JOIN cut c ON c.x = t.lh
  UNION SELECT up.s, t.rh FROM up JOIN tax t ON t.lh = up.u
),
looped AS MATERIALIZED (
  SELECT s FROM up GROUP BY s
  HAVING NOT bool_or(u IN (SELECT b FROM dead))
),
cyclic AS MATERIALIZED (SELECT DISTINCT s FROM up WHERE u = s),
loop_of AS MATERIALIZED (
  SELECT l.s AS x,
    (SELECT up.u FROM up WHERE up.s = l.s
       AND up.u IN (SELECT s FROM cyclic)
      ORDER BY ${byUid("up.u")} LIMIT 1) AS rep
  FROM looped l
),
breaks AS MATERIALIZED (
  SELECT b, 'dead-end' AS shape FROM dead
  UNION SELECT DISTINCT rep, 'loop' FROM loop_of WHERE rep IS NOT NULL
),
members AS MATERIALIZED (
  SELECT lo.rep AS b, lo.x FROM loop_of lo
  WHERE lo.x IN (SELECT s FROM cyclic)
    AND EXISTS (SELECT 1 FROM up WHERE up.s = lo.rep AND up.u = lo.x)
),
down(b, u) AS (
  SELECT b, b FROM breaks
  UNION SELECT m.b, m.x FROM members m
  UNION SELECT d.b, l.lh FROM down d
    JOIN links l ON l.rh = d.u JOIN cut c ON c.x = l.lh
),
below AS MATERIALIZED (
  SELECT d.b, d.u,
    CASE WHEN EXISTS (SELECT 1 FROM tax t WHERE t.lh = d.u AND t.rel = '1146') THEN 'kind'
         WHEN EXISTS (SELECT 1 FROM tax t WHERE t.lh = d.u) THEN 'value'
         ELSE 'individual' END AS class,
    (SELECT f.lh_object_name FROM facts f
      WHERE f.lh_object_uid = d.u AND f.rel_type_uid IN ('1146', '1726', '1225')
        AND (f.collection_uid IS NULL OR f.collection_uid = ANY($1::text[]))
      ORDER BY ${byFactUid("f.fact_uid")} LIMIT 1) AS name,
    EXISTS (SELECT 1 FROM facts f
      WHERE f.lh_object_uid = d.u AND f.rel_type_uid IN ('1146', '1726', '1225')
        AND (f.collection_uid IS NULL OR f.collection_uid = ANY($1::text[])))
      AS visible,
    EXISTS (SELECT 1 FROM members m WHERE m.b = d.b AND m.x = d.u) AS member,
    EXISTS (SELECT 1 FROM links l WHERE l.lh = d.u
             AND (l.rh = d.b
                  OR l.rh IN (SELECT m.x FROM members m WHERE m.b = d.b)))
      AS direct
  FROM down d WHERE d.u <> d.b
),
pointing AS MATERIALIZED (
  SELECT DISTINCT ON (br.b) br.b, f.rh_object_name AS name,
    f.collection_uid AS collection_uid,
    f.collection_name
  FROM breaks br
  JOIN facts f ON f.rh_object_uid = br.b AND f.rel_type_uid IN ('1146', '1726', '1225')
  WHERE f.collection_uid IS NULL OR f.collection_uid = ANY($1::text[])
  ORDER BY br.b, ${byFactUid("f.fact_uid")}
)
SELECT br.b AS uid, br.shape, p.name, p.collection_uid, p.collection_name,
  (p.b IS NOT NULL) AS visible,
  count(bl.u) FILTER (WHERE bl.visible AND NOT bl.member AND bl.class = 'kind')::int AS kinds,
  count(bl.u) FILTER (WHERE bl.visible AND NOT bl.member AND bl.class = 'value')::int AS "values",
  count(bl.u) FILTER (WHERE bl.visible AND NOT bl.member AND bl.class = 'individual')::int AS individuals,
  count(bl.u) FILTER (WHERE NOT bl.visible)::int AS hidden_below,
  COALESCE(json_agg(json_build_object('uid', bl.u, 'name', bl.name, 'class', bl.class)
           ORDER BY ${byUid("bl.u")}) FILTER (WHERE bl.visible AND bl.member), '[]') AS members,
  COALESCE(json_agg(json_build_object('uid', bl.u, 'name', bl.name, 'class', bl.class)
           ORDER BY ${byUid("bl.u")}) FILTER (WHERE bl.visible AND bl.direct AND NOT bl.member), '[]') AS sample
FROM breaks br
LEFT JOIN pointing p ON p.b = br.b
LEFT JOIN below bl ON bl.b = br.b
GROUP BY br.b, br.shape, p.b, p.name, p.collection_uid, p.collection_name
ORDER BY ${byUid("br.b")}
`;

/**
 * One thing ($1) for an attach: its name and collection from the lowest
 * visible ($2) fact pointing at it (as the list names a break), its name
 * from its own lowest visible defining fact, whether it has a 1146 on its
 * left (a kind), and whether it has any supertype (1146/1726). Being a kind
 * is a property of the thing, so those two are unscoped.
 */
export const attachEndQuery = `
  SELECT
    (SELECT json_build_object(
        'name', f.rh_object_name,
        'collection_uid', f.collection_uid,
        'collection_name', f.collection_name)
       FROM facts f
      WHERE f.rh_object_uid = $1 AND f.rel_type_uid IN ('1146', '1726', '1225')
        AND (f.collection_uid IS NULL OR f.collection_uid = ANY($2::text[]))
      ORDER BY ${byFactUid("f.fact_uid")} LIMIT 1) AS pointed,
    (SELECT f.lh_object_name FROM facts f
      WHERE f.lh_object_uid = $1 AND f.rel_type_uid IN ('1146', '1726', '1225')
        AND (f.collection_uid IS NULL OR f.collection_uid = ANY($2::text[]))
      ORDER BY ${byFactUid("f.fact_uid")} LIMIT 1) AS own_name,
    EXISTS (SELECT 1 FROM facts f
             WHERE f.lh_object_uid = $1 AND f.rel_type_uid = '1146') AS kind,
    EXISTS (SELECT 1 FROM facts f
             WHERE f.lh_object_uid = $1 AND f.rel_type_uid IN ('1146', '1726'))
      AS has_supertype
`;

/**
 * For the things $1: kind (a 1146 on the left), value (a 1726 and no 1146)
 * or individual, and whether a defining fact on their left is visible ($2)
 * or global.
 */
export const thingClassesQuery = `
  SELECT t.uid,
    CASE WHEN EXISTS (SELECT 1 FROM facts f
                       WHERE f.lh_object_uid = t.uid AND f.rel_type_uid = '1146')
           THEN 'kind'
         WHEN EXISTS (SELECT 1 FROM facts f
                       WHERE f.lh_object_uid = t.uid AND f.rel_type_uid = '1726')
           THEN 'value'
         ELSE 'individual' END AS class,
    EXISTS (SELECT 1 FROM facts f
             WHERE f.lh_object_uid = t.uid
               AND f.rel_type_uid IN ('1146', '1726', '1225')
               AND (f.collection_uid IS NULL
                    OR f.collection_uid = ANY($2::text[]))) AS visible
  FROM unnest($1::text[]) AS t(uid)
`;

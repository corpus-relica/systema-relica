-- Migration 021: methods of a kind and methods of its individuals (#1304)
--
-- A method is wired to a kind by 2069 ("can have as aspect a": the kind's
-- INDIVIDUALS have it) or 1727 ("has aspect": the KIND ITSELF has it). Since
-- #1304 the runtime keeps them apart: a kind is offered and sent only 1727
-- methods, an individual only 2069 methods. A method for both is wired twice.
--
-- 1. Methods called on a kind, rewired 2069 -> 1727 (fact UIDs kept):
--      create (physical object, occurrence, anything), createKind (physical
--      object, aspect, occurrence, role, relation), createOccurrence
--      (occurrence), openPeriod (period in time), findOrCreatePoint (point in
--      time), getSupertypes, getSubtypes (anything).
--    Method bodies (enterState, openPeriod, setDeadline, say, ...), Sightcone
--    (create, createKind) and the NOUS importer call them with a kind.
-- 2. Methods for both kinds and individuals, given a 1727 wiring on anything
--    next to their 2069 one:
--      rename, addAlias, getEntity, relateTo, getDescriptions, addDepiction,
--      getDepictions, linkDepiction
--    The new wiring copies the 2069 row (collection included), author
--    "Relica (#1304)".
--
-- APPLY BEFORE THE CODE. Older code matches 2069 and 1727 alike, so this
-- changes nothing for it; #1304's code without this data refuses every
-- create/createOccurrence/openPeriod/findOrCreatePoint called on a kind.
-- Idempotent: a rewire acts only on a 2069 wiring, an insert only where the
-- 1727 wiring is missing. Not taxonomy facts: no reconcile, no embeddings.
-- The same changes are in seed_xls/099 and seed_xls_bak/100.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/021_method_sides.sql

BEGIN;

-- 1. Kind-side methods: the 2069 wiring becomes a 1727 wiring.
UPDATE facts w
   SET rel_type_uid = 1727, rel_type_name = 'has aspect', updated_at = CURRENT_TIMESTAMP
  FROM facts m
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('create', 'createKind', 'createOccurrence', 'openPeriod',
                            'findOrCreatePoint', 'getSupertypes', 'getSubtypes')
   AND w.rel_type_uid = 2069 AND w.rh_object_uid = m.lh_object_uid;

-- 2. Methods for both: a 1727 wiring next to the 2069 one on anything.
INSERT INTO facts (fact_uid, sequence, language_uid, language, lh_context_uid, lh_context_name,
                   lh_object_uid, lh_cardinalities, lh_object_name, rel_type_uid, rel_type_name,
                   rh_object_uid, rh_cardinalities, rh_object_name, partial_definition, full_definition,
                   approval_status, author, reference, collection_uid, collection_name,
                   effective_from, latest_update, created_at, updated_at)
SELECT nextval('fact_uid_seq'), w.sequence, w.language_uid, w.language, w.lh_context_uid, w.lh_context_name,
       w.lh_object_uid, w.lh_cardinalities, w.lh_object_name, 1727, 'has aspect',
       w.rh_object_uid, w.rh_cardinalities, w.rh_object_name, '', '',
       w.approval_status, 'Relica (#1304)', 'Corpus Relica #1304', w.collection_uid, w.collection_name,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM facts m
  JOIN facts w ON w.rh_object_uid = m.lh_object_uid AND w.rel_type_uid = 2069 AND w.lh_object_uid = 730000
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('rename', 'addAlias', 'getEntity', 'relateTo', 'getDescriptions',
                            'addDepiction', 'getDepictions', 'linkDepiction')
   AND NOT EXISTS (SELECT 1 FROM facts s
                    WHERE s.rel_type_uid = 1727 AND s.lh_object_uid = 730000
                      AND s.rh_object_uid = m.lh_object_uid);

COMMIT;

-- Report: how each method is wired (side: individuals = 2069, kind = 1727).
SELECT m.lh_object_name AS method,
       CASE w.rel_type_uid WHEN 2069 THEN 'individuals' ELSE 'kind' END AS side,
       w.lh_object_uid AS mounted_on, w.lh_object_name AS kind, w.fact_uid
  FROM facts m
  JOIN facts w ON w.rh_object_uid = m.lh_object_uid AND w.rel_type_uid IN (2069, 1727)
 WHERE m.rel_type_uid = 1225 AND m.rh_object_name = 'Relica method definition'
   AND m.lh_object_name IN ('create', 'createKind', 'createOccurrence', 'openPeriod',
                            'findOrCreatePoint', 'getSupertypes', 'getSubtypes',
                            'rename', 'addAlias', 'getEntity', 'relateTo', 'getDescriptions',
                            'addDepiction', 'getDepictions', 'linkDepiction')
 ORDER BY m.lh_object_name, w.rel_type_uid, w.lh_object_uid;

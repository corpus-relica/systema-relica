-- Migration 009: a state can be in time (#1266)
--
-- 4872 "occurrence during period" and 4871 "occurrence within period" put a
-- thing in time; the library grants their role 1 ("occurring" 4859,
-- "occurred" 5210) to occurrence (193671) only (facts 1006968, 1006969; the
-- same in Gellish Aug 2008 and Oct 2012). Formal English (§7.5.3) puts a
-- state in time the same ways, Relica's state methods write
-- `state > 4872 > period` (enterStateAt, changeInto, transitionState,
-- anchorBegin, anchorWithPeriod, recordWeather, recordPopulation) and
-- setDeadline `state > 4871 > period`, and 38 of dev's 49 states already
-- carry a 4872. Without these grants Submit's check refuses every one of
-- them, which blocks enforcing it on method writes (#1266).
--
-- Grants both roles to state (790123). Occurrence is a state, so it stays
-- covered. Relica-authored (no Gellish version has the triple): allocator
-- UIDs, and a guard so the migration is idempotent. Same rows as
-- seed_xls/900_states in time, Relica-authored (#1266).
--
-- Not a taxonomy fact (4714): no taxonomy reconcile is needed.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/009_states_in_time_role_grants.sql

BEGIN;

INSERT INTO facts (fact_uid, sequence, language_uid, language, lh_context_uid, lh_context_name, lh_object_uid, lh_cardinalities, lh_object_name, lh_role_uid, lh_role_name, rel_type_uid, rel_type_name, rh_object_uid, rh_cardinalities, rh_object_name, rh_role_uid, rh_role_name, partial_definition, full_definition, uom_uid, uom_name, remarks, approval_status, successor_uid, effective_from, latest_update, author, reference, collection_uid, collection_name, validity_context_uid, validity_context_name, intention, created_at, updated_at)
SELECT nextval('fact_uid_seq'), NULL, '910036', 'English', NULL, NULL, '790123', NULL, 'state', NULL, NULL, '4714', 'can have a role as a', '4859', NULL, 'occurring', NULL, NULL, NULL, NULL, NULL, NULL, '#1266 curated: a state can occur during a period (4872), as an occurrence can (fact 1006968); Formal English §7.5.3', 'proposed', NULL, NULL, NULL, 'Relica (#1266)', NULL, '1047', 'facts about conceptual relations between individual things', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  WHERE NOT EXISTS (SELECT 1 FROM facts WHERE lh_object_uid = '790123' AND rel_type_uid = '4714' AND rh_object_uid = '4859');

INSERT INTO facts (fact_uid, sequence, language_uid, language, lh_context_uid, lh_context_name, lh_object_uid, lh_cardinalities, lh_object_name, lh_role_uid, lh_role_name, rel_type_uid, rel_type_name, rh_object_uid, rh_cardinalities, rh_object_name, rh_role_uid, rh_role_name, partial_definition, full_definition, uom_uid, uom_name, remarks, approval_status, successor_uid, effective_from, latest_update, author, reference, collection_uid, collection_name, validity_context_uid, validity_context_name, intention, created_at, updated_at)
SELECT nextval('fact_uid_seq'), NULL, '910036', 'English', NULL, NULL, '790123', NULL, 'state', NULL, NULL, '4714', 'can have a role as a', '5210', NULL, 'occurred', NULL, NULL, NULL, NULL, NULL, NULL, '#1266 curated: a state can occur within a period (4871), as an occurrence can (fact 1006969); Formal English §7.5.3', 'proposed', NULL, NULL, NULL, 'Relica (#1266)', NULL, '1045', 'facts about conceptual relations', NULL, NULL, NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  WHERE NOT EXISTS (SELECT 1 FROM facts WHERE lh_object_uid = '790123' AND rel_type_uid = '4714' AND rh_object_uid = '5210');

COMMIT;

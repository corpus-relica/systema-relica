-- 005: move #1049's curated library facts out of the entity UID range (#1096)
--
-- Migration 003 gave the 60 curated rows invented literal fact UIDs
-- 1049000001–1049000060. That is the ENTITY range (1B–2B, entity_uid_seq); Relica
-- facts are 2B–3B (fact_uid_seq) and Gellish UIDs < 1B. The two ranges are kept
-- apart only by convention, and TypeDetector checks facts first, so an entity
-- allocated there would resolve as the fact.
--
-- Renumbers the 60 in place (nothing stores a fact UID as a reference; no FK):
--   * 12 rows are the same fact as a Gellish row whose UID is free in our DB:
--     they take that Gellish fact UID (seed_xls/033 carries the same UIDs);
--   * the other 48 are Relica-authored: nextval('fact_uid_seq'), like every
--     fact Relica writes (seed_xls/900 has them as placeholders, so a reseed
--     numbers them after 099/199; seed and live UIDs differ, as for any
--     Relica-written fact).
--
-- Refuses (and rolls back) if a target Gellish UID holds a different fact, if a
-- band row doesn't hold the expected triple, or if an Aperture environment still
-- holds a band fact. Idempotent: a second run finds no band rows and changes
-- nothing. Ends by checking that no fact UID is left outside < 1B and 2B–3B.
--
-- No cache work: none of the 60 kinds has a second supertype, so no lineage
-- order (lowest fact UID breaks ties) can change. The drift audit confirms it.

BEGIN;

CREATE TEMP TABLE gellish_1096 (band bigint, gellish bigint, lh bigint, rel bigint, rh bigint) ON COMMIT DROP;
INSERT INTO gellish_1096 VALUES
  (1049000011, 1196707, 195370, 1146, 190897),  -- rendering ⊂ to deliver (2020)
  (1049000012, 1196779, 370891, 1146, 190010),  -- design and engineering ⊂ business process (2020)
  (1049000013, 1495753, 490877, 1146, 911636),  -- painting specification ⊂ specification (2020)
  (1049000015, 1495599, 493640, 1146, 910002),  -- work procedure ⊂ procedure (2020)
  (1049000016, 1495600, 970966, 1146, 490061),  -- cause and effect diagram ⊂ diagram (2020)
  (1049000018, 1928750, 928380, 1146, 4679),    -- model ⊂ correlation (2020)
  (1049000028, 1561398, 920042, 1726, 4679),    -- y = a * b 1726 correlation (2020)
  (1049000056, 1400134, 400084, 1146, 160177),  -- layer ⊂ material (2008)
  (1049000057, 1400281, 400150, 1146, 731017),  -- protective device ⊂ device (2020)
  (1049000058, 1400378, 400216, 1225, 970178),  -- facts about connections (2020)
  (1049000059, 1400379, 400217, 1225, 970178),  -- facts about protection (2020)
  (1049000060, 1400380, 400218, 1225, 970178);  -- facts about piping (2020)

DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(f.fact_uid || ' holds ' || f.lh_object_uid || '|' || f.rel_type_uid || '|' || f.rh_object_uid, '; ') INTO bad
  FROM gellish_1096 g JOIN facts f ON f.fact_uid = g.gellish
  WHERE (f.lh_object_uid, f.rel_type_uid, f.rh_object_uid) IS DISTINCT FROM (g.lh, g.rel, g.rh);
  IF bad IS NOT NULL THEN RAISE EXCEPTION '#1096: Gellish fact UID already used by a different fact: %', bad; END IF;

  SELECT string_agg(f.fact_uid::text, ', ') INTO bad
  FROM gellish_1096 g JOIN facts f ON f.fact_uid = g.band
  WHERE (f.lh_object_uid, f.rel_type_uid, f.rh_object_uid) IS DISTINCT FROM (g.lh, g.rel, g.rh);
  IF bad IS NOT NULL THEN RAISE EXCEPTION '#1096: band rows hold an unexpected fact: %', bad; END IF;

  SELECT string_agg(e.id::text, ', ') INTO bad FROM environments e
  WHERE jsonb_path_exists(e.facts, '$[*] ? (@.fact_uid >= 1049000001 && @.fact_uid <= 1049000060)');
  IF bad IS NOT NULL THEN RAISE EXCEPTION '#1096: environments hold band facts (reload them after migrating): %', bad; END IF;
END $$;

-- 12 → their Gellish fact UIDs
UPDATE facts f SET fact_uid = g.gellish, updated_at = CURRENT_TIMESTAMP
FROM gellish_1096 g
WHERE f.fact_uid = g.band
  AND NOT EXISTS (SELECT 1 FROM facts x WHERE x.fact_uid = g.gellish);

-- A row whose triple already exists under its Gellish UID is a duplicate: drop it.
DELETE FROM facts f USING gellish_1096 g
WHERE f.fact_uid = g.band
  AND EXISTS (SELECT 1 FROM facts x WHERE x.fact_uid = g.gellish);

-- 48 → the fact allocator, in band order
UPDATE facts f SET fact_uid = n.new_uid, updated_at = CURRENT_TIMESTAMP
FROM (SELECT fact_uid, nextval('fact_uid_seq') AS new_uid
      FROM (SELECT fact_uid FROM facts WHERE fact_uid BETWEEN 1049000001 AND 1049000060 ORDER BY fact_uid) s) n
WHERE f.fact_uid = n.fact_uid;

DO $$
DECLARE n bigint;
BEGIN
  SELECT count(*) INTO n FROM facts
  WHERE fact_uid >= 3000000000 OR (fact_uid >= 1000000000 AND fact_uid < 2000000000);
  IF n > 0 THEN RAISE EXCEPTION '#1096: % fact UIDs still outside < 1B and 2B–3B', n; END IF;
END $$;

COMMIT;

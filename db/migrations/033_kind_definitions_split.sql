-- Migration 033: Marc's Facts kinds' definitions split as the library's are (#1144)
--
-- The library stores a defining fact's definition in two parts (#1110):
-- partial_definition = the clause ("that …", "of …", "in which …") and
-- full_definition = "is a(n) <supertype> " + the clause (for a value: + the
-- kind it qualifies). Since #1267 createKind, defineRelationKind and
-- addQualification write it that way (migration 010), and the Modelling forms
-- did since #1110. Older Relica writes put one text in both columns.
--
-- This rewrites the 95 such facts in Marc's Facts (1000000000): 92 kinds'
-- 1146 facts and the 3 intention values' 1726 facts (active, fulfilled,
-- abandoned). Each clause was drafted by hand and reviewed by the operator:
-- modelling notes ("role-2 of …", "stored city-first …") are left out of the
-- definitions, and the units of measure, whose old text was only their name,
-- got real wording (ctx 1144-…/definitions-review.md). The Minecraft lab
-- collection's 160 kinds are left as they are (operator, 2026-10-21).
--
-- Each UPDATE applies only while BOTH columns still hold the old text, so a
-- second run changes nothing and a definition edited since is left alone. The
-- same text is in seed_xls/099 for the facts that came from it.
--
-- No code dependency: apply any time. Afterwards, run the embeddings backfill
-- (embed text reads full_definition; only changed texts are re-embedded):
--   yarn workspace @relica/archivist embeddings:backfill
-- Triples don't change, so the taxonomy caches need nothing. Environments
-- holding these facts show the old text until they reload them.
--
--   docker exec -i postgres psql -U postgres -d postgres < db/migrations/033_kind_definitions_split.sql

BEGIN;

-- priority ⊂ aspect
UPDATE facts SET partial_definition = 'that is the level of priority assigned to an occurrence or task',
       full_definition = 'is an aspect that is the level of priority assigned to an occurrence or task',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002534 AND lh_object_uid = 1000003794 AND rel_type_uid = 1146
   AND partial_definition = 'Qualitative aspect: the priority level assigned to an occurrence or task.'
   AND full_definition = 'Qualitative aspect: the priority level assigned to an occurrence or task.';

-- sentiment ⊂ aspect
UPDATE facts SET partial_definition = 'that is the felt sentiment associated with an occurrence',
       full_definition = 'is an aspect that is the felt sentiment associated with an occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002535 AND lh_object_uid = 1000003795 AND rel_type_uid = 1146
   AND partial_definition = 'Qualitative aspect: the felt sentiment associated with an occurrence.'
   AND full_definition = 'Qualitative aspect: the felt sentiment associated with an occurrence.';

-- focus level ⊂ aspect
UPDATE facts SET partial_definition = 'that is the level of focus during an occurrence, on a rational scale',
       full_definition = 'is an aspect that is the level of focus during an occurrence, on a rational scale',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002536 AND lh_object_uid = 1000003796 AND rel_type_uid = 1146
   AND partial_definition = 'Quantitative aspect: the level of focus during an occurrence, on a rational scale.'
   AND full_definition = 'Quantitative aspect: the level of focus during an occurrence, on a rational scale.';

-- review status ⊂ aspect
UPDATE facts SET partial_definition = 'that is the review status carried by a version of a document',
       full_definition = 'is an aspect that is the review status carried by a version of a document',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002537 AND lh_object_uid = 1000003797 AND rel_type_uid = 1146
   AND partial_definition = 'Qualitative aspect: the review status carried by a document version slice.'
   AND full_definition = 'Qualitative aspect: the review status carried by a document version slice.';

-- facilitator ⊂ role
UPDATE facts SET partial_definition = 'of the party who facilitates an occurrence such as a meeting',
       full_definition = 'is a role of the party who facilitates an occurrence such as a meeting',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002538 AND lh_object_uid = 1000003798 AND rel_type_uid = 1146
   AND partial_definition = 'Role: the party who facilitates an occurrence such as a meeting.'
   AND full_definition = 'Role: the party who facilitates an occurrence such as a meeting.';

-- high ⊂ priority
UPDATE facts SET partial_definition = 'that is high',
       full_definition = 'is a priority that is high',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002539 AND lh_object_uid = 1000003799 AND rel_type_uid = 1146
   AND partial_definition = 'Priority qualification: high.'
   AND full_definition = 'Priority qualification: high.';

-- medium ⊂ priority
UPDATE facts SET partial_definition = 'that is medium',
       full_definition = 'is a priority that is medium',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002540 AND lh_object_uid = 1000003800 AND rel_type_uid = 1146
   AND partial_definition = 'Priority qualification: medium.'
   AND full_definition = 'Priority qualification: medium.';

-- pleased ⊂ sentiment
UPDATE facts SET partial_definition = 'of being pleased',
       full_definition = 'is a sentiment of being pleased',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002541 AND lh_object_uid = 1000003801 AND rel_type_uid = 1146
   AND partial_definition = 'Sentiment qualification: pleased.'
   AND full_definition = 'Sentiment qualification: pleased.';

-- in progress ⊂ review status
UPDATE facts SET partial_definition = 'that says the review is in progress',
       full_definition = 'is a review status that says the review is in progress',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002542 AND lh_object_uid = 1000003802 AND rel_type_uid = 1146
   AND partial_definition = 'Review status qualification: in progress.'
   AND full_definition = 'Review status qualification: in progress.';

-- low ⊂ priority
UPDATE facts SET partial_definition = 'that is low',
       full_definition = 'is a priority that is low',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002543 AND lh_object_uid = 1000003803 AND rel_type_uid = 1146
   AND partial_definition = 'Priority qualification: low.'
   AND full_definition = 'Priority qualification: low.';

-- frustrated ⊂ sentiment
UPDATE facts SET partial_definition = 'of being frustrated',
       full_definition = 'is a sentiment of being frustrated',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002544 AND lh_object_uid = 1000003804 AND rel_type_uid = 1146
   AND partial_definition = 'Sentiment qualification: frustrated.'
   AND full_definition = 'Sentiment qualification: frustrated.';

-- under review ⊂ review status
UPDATE facts SET partial_definition = 'that says the version is under review',
       full_definition = 'is a review status that says the version is under review',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002545 AND lh_object_uid = 1000003805 AND rel_type_uid = 1146
   AND partial_definition = 'Review status qualification: under review.'
   AND full_definition = 'Review status qualification: under review.';

-- involvement as facilitator ⊂ involvement in an occurrence
UPDATE facts SET partial_definition = 'in which a party facilitates the occurrence',
       full_definition = 'is an involvement in an occurrence in which a party facilitates the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002546 AND lh_object_uid = 1000003806 AND rel_type_uid = 1146
   AND partial_definition = 'Involvement of a party as facilitator in an occurrence; role-2 (player) is facilitator, role-1 (occurrence) inherited from ''is involved in'' (4767).'
   AND full_definition = 'Involvement of a party as facilitator in an occurrence; role-2 (player) is facilitator, role-1 (occurrence) inherited from ''is involved in'' (4767).';

-- towel ⊂ physical object
UPDATE facts SET partial_definition = 'that is intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper',
       full_definition = 'is a physical object that is intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000002696 AND lh_object_uid = 1000003872 AND rel_type_uid = 1146
   AND partial_definition = 'An object intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper.'
   AND full_definition = 'An object intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper.';

-- landmarked place ⊂ place
UPDATE facts SET partial_definition = 'that has a landmark present within or associated with it',
       full_definition = 'is a place that has a landmark present within or associated with it',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003249 AND lh_object_uid = 1000004328 AND rel_type_uid = 1146
   AND partial_definition = 'role of a place that has a landmark present within or associated with it; role-1 of ''having as landmark'''
   AND full_definition = 'role of a place that has a landmark present within or associated with it; role-1 of ''having as landmark''';

-- landmark ⊂ located physical object
UPDATE facts SET partial_definition = 'that serves as a recognizable point of reference for a place',
       full_definition = 'is a located physical object that serves as a recognizable point of reference for a place',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003250 AND lh_object_uid = 1000004329 AND rel_type_uid = 1146
   AND partial_definition = 'role of a physical object serving as a recognizable point of reference for a place; role-2 of ''having as landmark'''
   AND full_definition = 'role of a physical object serving as a recognizable point of reference for a place; role-2 of ''having as landmark''';

-- depicting information ⊂ informer
UPDATE facts SET partial_definition = 'that is visual information depicting a subject',
       full_definition = 'is an informer that is visual information depicting a subject',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003251 AND lh_object_uid = 1000004330 AND rel_type_uid = 1146
   AND partial_definition = 'role of visual information that depicts a subject; role-2 of ''is depicted in'''
   AND full_definition = 'role of visual information that depicts a subject; role-2 of ''is depicted in''';

-- having as landmark ⊂ being located relative to a physical object
UPDATE facts SET partial_definition = 'in which a place has a physical object as a landmark',
       full_definition = 'is a being located relative to a physical object in which a place has a physical object as a landmark',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003252 AND lh_object_uid = 1000004331 AND rel_type_uid = 1146
   AND partial_definition = 'relation whereby a place has a physical object as a landmark; stored city-first: place > having as landmark > landmark'
   AND full_definition = 'relation whereby a place has a physical object as a landmark; stored city-first: place > having as landmark > landmark';

-- is depicted in ⊂ inclusion of information about an individual thing
UPDATE facts SET partial_definition = 'in which a thing is depicted in visual information',
       full_definition = 'is an inclusion of information about an individual thing in which a thing is depicted in visual information',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003255 AND lh_object_uid = 1000004332 AND rel_type_uid = 1146
   AND partial_definition = 'relation whereby a thing is depicted in visual information; stored subject-first: thing > is depicted in > depicting information'
   AND full_definition = 'relation whereby a thing is depicted in visual information; stored subject-first: thing > is depicted in > depicting information';

-- URL address of a physical object ⊂ address of a physical object
UPDATE facts SET partial_definition = 'whose address is a URL',
       full_definition = 'is an address of a physical object whose address is a URL',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003257 AND lh_object_uid = 1000004333 AND rel_type_uid = 1146
   AND partial_definition = 'address relation whose address is a URL; stored file-first: physical object > has URL address > URL string'
   AND full_definition = 'address relation whose address is a URL; stored file-first: physical object > has URL address > URL string';

-- weather state ⊂ state
UPDATE facts SET partial_definition = 'of a place with respect to its atmospheric conditions, possessing qualitative and quantitative weather aspects',
       full_definition = 'is a state of a place with respect to its atmospheric conditions, possessing qualitative and quantitative weather aspects',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003262 AND lh_object_uid = 1000004334 AND rel_type_uid = 1146
   AND partial_definition = 'state of a place with respect to atmospheric conditions; possesses qualified and quantified weather aspects'
   AND full_definition = 'state of a place with respect to atmospheric conditions; possesses qualified and quantified weather aspects';

-- resident population ⊂ property
UPDATE facts SET partial_definition = 'of a place that is the number of persons residing in it',
       full_definition = 'is a property of a place that is the number of persons residing in it',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003263 AND lh_object_uid = 1000004335 AND rel_type_uid = 1146
   AND partial_definition = 'property of a place: the number of persons residing in it'
   AND full_definition = 'property of a place: the number of persons residing in it';

-- sky condition ⊂ quality
UPDATE facts SET partial_definition = 'of a weather state that describes cloud cover (WMO 0-3 collapse)',
       full_definition = 'is a quality of a weather state that describes cloud cover (WMO 0-3 collapse)',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003264 AND lh_object_uid = 1000004336 AND rel_type_uid = 1146
   AND partial_definition = 'qualitative aspect of a weather state describing cloud cover (WMO 0-3 collapse)'
   AND full_definition = 'qualitative aspect of a weather state describing cloud cover (WMO 0-3 collapse)';

-- weather phenomenon ⊂ quality
UPDATE facts SET partial_definition = 'of a weather state that describes an active phenomenon (WMO bucket), several of which may hold at once',
       full_definition = 'is a quality of a weather state that describes an active phenomenon (WMO bucket), several of which may hold at once',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003265 AND lh_object_uid = 1000004337 AND rel_type_uid = 1146
   AND partial_definition = 'qualitative aspect of a weather state describing an active phenomenon (WMO bucket); 0..N concurrent'
   AND full_definition = 'qualitative aspect of a weather state describing an active phenomenon (WMO bucket); 0..N concurrent';

-- theater ⊂ building
UPDATE facts SET partial_definition = 'for dramatic or cinematic performances',
       full_definition = 'is a building for dramatic or cinematic performances',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003266 AND lh_object_uid = 1000004338 AND rel_type_uid = 1146
   AND partial_definition = 'building for dramatic or cinematic performances'
   AND full_definition = 'building for dramatic or cinematic performances';

-- tower ⊂ building
UPDATE facts SET partial_definition = 'that is tall and narrow',
       full_definition = 'is a building that is tall and narrow',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003267 AND lh_object_uid = 1000004339 AND rel_type_uid = 1146
   AND partial_definition = 'tall, narrow building or structure'
   AND full_definition = 'tall, narrow building or structure';

-- public square ⊂ geographical area
UPDATE facts SET partial_definition = 'that is open to the public, in a settlement',
       full_definition = 'is a geographical area that is open to the public, in a settlement',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003268 AND lh_object_uid = 1000004340 AND rel_type_uid = 1146
   AND partial_definition = 'open public geographical area in a settlement'
   AND full_definition = 'open public geographical area in a settlement';

-- URL string ⊂ character string
UPDATE facts SET partial_definition = 'encoding a uniform resource locator',
       full_definition = 'is a character string encoding a uniform resource locator',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003269 AND lh_object_uid = 1000004341 AND rel_type_uid = 1146
   AND partial_definition = 'character string encoding a uniform resource locator; can play the url address role'
   AND full_definition = 'character string encoding a uniform resource locator; can play the url address role';

-- persons ⊂ unit of measure
UPDATE facts SET partial_definition = 'for counting persons',
       full_definition = 'is an unit of measure for counting persons',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003270 AND lh_object_uid = 1000004342 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: persons'
   AND full_definition = 'unit of measure: persons';

-- degree Fahrenheit ⊂ unit of measure
UPDATE facts SET partial_definition = 'of temperature on the Fahrenheit scale',
       full_definition = 'is an unit of measure of temperature on the Fahrenheit scale',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003271 AND lh_object_uid = 1000004343 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: degree Fahrenheit'
   AND full_definition = 'unit of measure: degree Fahrenheit';

-- percent ⊂ unit of measure
UPDATE facts SET partial_definition = 'for a ratio expressed in hundredths',
       full_definition = 'is an unit of measure for a ratio expressed in hundredths',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003272 AND lh_object_uid = 1000004344 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: percent'
   AND full_definition = 'unit of measure: percent';

-- mile per hour ⊂ unit of measure
UPDATE facts SET partial_definition = 'of speed, one mile travelled in one hour',
       full_definition = 'is an unit of measure of speed, one mile travelled in one hour',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003273 AND lh_object_uid = 1000004345 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: mile per hour'
   AND full_definition = 'unit of measure: mile per hour';

-- hectopascal ⊂ unit of measure
UPDATE facts SET partial_definition = 'of pressure equal to 100 pascals',
       full_definition = 'is an unit of measure of pressure equal to 100 pascals',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003274 AND lh_object_uid = 1000004346 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: hectopascal'
   AND full_definition = 'unit of measure: hectopascal';

-- millimetre ⊂ unit of measure
UPDATE facts SET partial_definition = 'of length equal to one thousandth of a metre',
       full_definition = 'is an unit of measure of length equal to one thousandth of a metre',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003275 AND lh_object_uid = 1000004347 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: millimetre'
   AND full_definition = 'unit of measure: millimetre';

-- degree (angle) ⊂ unit of measure
UPDATE facts SET partial_definition = 'of plane angle equal to 1/360 of a full turn',
       full_definition = 'is an unit of measure of plane angle equal to 1/360 of a full turn',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003276 AND lh_object_uid = 1000004348 AND rel_type_uid = 1146
   AND partial_definition = 'unit of measure: degree (angle)'
   AND full_definition = 'unit of measure: degree (angle)';

-- weather change ⊂ natural process
UPDATE facts SET partial_definition = 'in which the weather condition of a geographical object changes from one weather state to a successor weather state',
       full_definition = 'is a natural process in which the weather condition of a geographical object changes from one weather state to a successor weather state',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003411 AND lh_object_uid = 1000004410 AND rel_type_uid = 1146
   AND partial_definition = 'A natural process in which the weather condition of a geographical object changes from one weather state to a successor weather state.'
   AND full_definition = 'A natural process in which the weather condition of a geographical object changes from one weather state to a successor weather state.';

-- apparent temperature ⊂ temperature
UPDATE facts SET partial_definition = 'that is the temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature)',
       full_definition = 'is a temperature that is the temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature)',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003412 AND lh_object_uid = 1000004411 AND rel_type_uid = 1146
   AND partial_definition = 'The temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature).'
   AND full_definition = 'The temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature).';

-- precipitation accumulation ⊂ property
UPDATE facts SET partial_definition = 'that is the accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth',
       full_definition = 'is a property that is the accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003413 AND lh_object_uid = 1000004412 AND rel_type_uid = 1146
   AND partial_definition = 'The accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth.'
   AND full_definition = 'The accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth.';

-- bridge ⊂ artefact
UPDATE facts SET partial_definition = 'that is a structure carrying a path or roadway across an obstacle such as water, a valley, or another road',
       full_definition = 'is an artefact that is a structure carrying a path or roadway across an obstacle such as water, a valley, or another road',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003845 AND lh_object_uid = 1000004609 AND rel_type_uid = 1146
   AND partial_definition = 'structure carrying a path or roadway across an obstacle such as water, a valley, or another road'
   AND full_definition = 'structure carrying a path or roadway across an obstacle such as water, a valley, or another road';

-- campus ⊂ geographical area
UPDATE facts SET partial_definition = 'comprising the grounds and buildings of a university or other institution',
       full_definition = 'is a geographical area comprising the grounds and buildings of a university or other institution',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003846 AND lh_object_uid = 1000004610 AND rel_type_uid = 1146
   AND partial_definition = 'geographical area comprising the grounds and buildings of a university or other institution'
   AND full_definition = 'geographical area comprising the grounds and buildings of a university or other institution';

-- park ⊂ geographical area
UPDATE facts SET partial_definition = 'of preserved or landscaped land set aside for public recreation and nature',
       full_definition = 'is a geographical area of preserved or landscaped land set aside for public recreation and nature',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003847 AND lh_object_uid = 1000004611 AND rel_type_uid = 1146
   AND partial_definition = 'geographical area of preserved or landscaped land set aside for public recreation and nature'
   AND full_definition = 'geographical area of preserved or landscaped land set aside for public recreation and nature';

-- demographic state ⊂ state
UPDATE facts SET partial_definition = 'of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history',
       full_definition = 'is a state of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003928 AND lh_object_uid = 1000004653 AND rel_type_uid = 1146
   AND partial_definition = 'A state of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history.'
   AND full_definition = 'A state of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history.';

-- census ⊂ process
UPDATE facts SET partial_definition = 'that an administration performs to enumerate the population of a geographical or administrative area, producing a demographic observation; it is the occurrence via which one demographic state changes into the next',
       full_definition = 'is a process that an administration performs to enumerate the population of a geographical or administrative area, producing a demographic observation; it is the occurrence via which one demographic state changes into the next',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000003929 AND lh_object_uid = 1000004654 AND rel_type_uid = 1146
   AND partial_definition = 'An administrative process that enumerates the population of a geographical or administrative area, producing a demographic observation; serves as the occurrence via which one demographic state transitions to the next.'
   AND full_definition = 'An administrative process that enumerates the population of a geographical or administrative area, producing a demographic observation; serves as the occurrence via which one demographic state transitions to the next.';

-- product ⊂ output
UPDATE facts SET partial_definition = 'of being brought into existence by the occurrence',
       full_definition = 'is an output of being brought into existence by the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007804 AND lh_object_uid = 1000006589 AND rel_type_uid = 1146
   AND partial_definition = 'is an output of being brought into existence by the occurrence'
   AND full_definition = 'is an output of being brought into existence by the occurrence';

-- consumed ⊂ input
UPDATE facts SET partial_definition = 'of being consumed and thereby terminated by the occurrence',
       full_definition = 'is an input of being consumed and thereby terminated by the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007805 AND lh_object_uid = 1000006590 AND rel_type_uid = 1146
   AND partial_definition = 'is an input of being consumed and thereby terminated by the occurrence'
   AND full_definition = 'is an input of being consumed and thereby terminated by the occurrence';

-- involvement as product ⊂ involvement as output
UPDATE facts SET partial_definition = 'that indicates that the involved object is brought into existence by the occurrence',
       full_definition = 'is an involvement as output that indicates that the involved object is brought into existence by the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007806 AND lh_object_uid = 1000006591 AND rel_type_uid = 1146
   AND partial_definition = 'is an involvement as output that indicates that the involved object is brought into existence by the occurrence. Individual-level realization of conceptual involvement as product (5173).'
   AND full_definition = 'is an involvement as output that indicates that the involved object is brought into existence by the occurrence. Individual-level realization of conceptual involvement as product (5173).';

-- involvement as consumed ⊂ involvement as input
UPDATE facts SET partial_definition = 'that indicates that the involved object is consumed and thereby terminated by the occurrence',
       full_definition = 'is an involvement as input that indicates that the involved object is consumed and thereby terminated by the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007808 AND lh_object_uid = 1000006592 AND rel_type_uid = 1146
   AND partial_definition = 'is an involvement as input that indicates that the involved object is consumed and thereby terminated by the occurrence. Individual-level realization of conceptual involvement as consumed (5172).'
   AND full_definition = 'is an involvement as input that indicates that the involved object is consumed and thereby terminated by the occurrence. Individual-level realization of conceptual involvement as consumed (5172).';

-- residing in ⊂ being located in a physical object
UPDATE facts SET partial_definition = 'that indicates that a party habitually dwells in the located-in object (their residence)',
       full_definition = 'is a being located in a physical object that indicates that a party habitually dwells in the located-in object (their residence)',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007824 AND lh_object_uid = 1000006595 AND rel_type_uid = 1146
   AND partial_definition = 'is a being located in a physical object that indicates that a party habitually dwells in the located-in object (their residence). DEMO SIMPLIFICATION: residence is a persistent habitual relationship, not a spatial-position claim — a resident is not continuously present. A deeper model would treat habitation as a state/occurrence with temporal bounds; see corpus-relica/systema-relica residence-modelling follow-up.'
   AND full_definition = 'is a being located in a physical object that indicates that a party habitually dwells in the located-in object (their residence). DEMO SIMPLIFICATION: residence is a persistent habitual relationship, not a spatial-position claim — a resident is not continuously present. A deeper model would treat habitation as a state/occurrence with temporal bounds; see corpus-relica/systema-relica residence-modelling follow-up.';

-- Kettle ⊂ physical object
UPDATE facts SET partial_definition = 'that is intended to heat liquids, typically water, by applying thermal energy to a vessel',
       full_definition = 'is a physical object that is intended to heat liquids, typically water, by applying thermal energy to a vessel',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007871 AND lh_object_uid = 1000006614 AND rel_type_uid = 1146
   AND partial_definition = 'A physical object intended to heat liquids, typically water, by applying thermal energy to a vessel.'
   AND full_definition = 'A physical object intended to heat liquids, typically water, by applying thermal energy to a vessel.';

-- Hot State ⊂ state
UPDATE facts SET partial_definition = 'in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature',
       full_definition = 'is a state in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007872 AND lh_object_uid = 1000006615 AND rel_type_uid = 1146
   AND partial_definition = 'A condition in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature.'
   AND full_definition = 'A condition in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature.';

-- Cold State ⊂ state
UPDATE facts SET partial_definition = 'in which an object is at a low temperature relative to its normal operating range or its surrounding environment',
       full_definition = 'is a state in which an object is at a low temperature relative to its normal operating range or its surrounding environment',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007873 AND lh_object_uid = 1000006616 AND rel_type_uid = 1146
   AND partial_definition = 'A condition in which an object is at a low temperature relative to its normal operating range or its surrounding environment.'
   AND full_definition = 'A condition in which an object is at a low temperature relative to its normal operating range or its surrounding environment.';

-- car ⊂ motor vehicle
UPDATE facts SET partial_definition = 'that carries passengers, typically with four wheels',
       full_definition = 'is a motor vehicle that carries passengers, typically with four wheels',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007951 AND lh_object_uid = 1000006647 AND rel_type_uid = 1146
   AND partial_definition = 'passenger motor vehicle with typically four wheels'
   AND full_definition = 'passenger motor vehicle with typically four wheels';

-- road intersection ⊂ artefact
UPDATE facts SET partial_definition = 'that is a place where two or more roads cross or meet at grade',
       full_definition = 'is an artefact that is a place where two or more roads cross or meet at grade',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007952 AND lh_object_uid = 1000006648 AND rel_type_uid = 1146
   AND partial_definition = 'place where two or more roads cross or meet at grade'
   AND full_definition = 'place where two or more roads cross or meet at grade';

-- motor vehicle collision ⊂ accident
UPDATE facts SET partial_definition = 'in which a motor vehicle collides with another vehicle, person, or object',
       full_definition = 'is an accident in which a motor vehicle collides with another vehicle, person, or object',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007953 AND lh_object_uid = 1000006649 AND rel_type_uid = 1146
   AND partial_definition = 'accident in which a motor vehicle collides with another vehicle, person, or object'
   AND full_definition = 'accident in which a motor vehicle collides with another vehicle, person, or object';

-- legal proceeding ⊂ activity
UPDATE facts SET partial_definition = 'conducted before a court or tribunal to resolve a legal dispute',
       full_definition = 'is an activity conducted before a court or tribunal to resolve a legal dispute',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007954 AND lh_object_uid = 1000006650 AND rel_type_uid = 1146
   AND partial_definition = 'activity conducted before a court or tribunal to resolve a legal dispute'
   AND full_definition = 'activity conducted before a court or tribunal to resolve a legal dispute';

-- court filing ⊂ act
UPDATE facts SET partial_definition = 'of submitting a document to a court to initiate or advance a proceeding',
       full_definition = 'is an act of submitting a document to a court to initiate or advance a proceeding',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007955 AND lh_object_uid = 1000006651 AND rel_type_uid = 1146
   AND partial_definition = 'act of submitting a document to a court to initiate or advance a proceeding'
   AND full_definition = 'act of submitting a document to a court to initiate or advance a proceeding';

-- legal discovery ⊂ activity
UPDATE facts SET partial_definition = 'before trial in which parties exchange information and evidence',
       full_definition = 'is an activity before trial in which parties exchange information and evidence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007956 AND lh_object_uid = 1000006652 AND rel_type_uid = 1146
   AND partial_definition = 'pre-trial activity in which parties exchange information and evidence'
   AND full_definition = 'pre-trial activity in which parties exchange information and evidence';

-- legal deposition ⊂ activity
UPDATE facts SET partial_definition = 'of sworn out-of-court questioning of a witness, recorded for later use in a proceeding',
       full_definition = 'is an activity of sworn out-of-court questioning of a witness, recorded for later use in a proceeding',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007957 AND lh_object_uid = 1000006653 AND rel_type_uid = 1146
   AND partial_definition = 'sworn out-of-court questioning of a witness, recorded for later use in a proceeding'
   AND full_definition = 'sworn out-of-court questioning of a witness, recorded for later use in a proceeding';

-- legal settlement ⊂ activity
UPDATE facts SET partial_definition = 'concluding a dispute by agreement of the parties without final adjudication',
       full_definition = 'is an activity concluding a dispute by agreement of the parties without final adjudication',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007958 AND lh_object_uid = 1000006654 AND rel_type_uid = 1146
   AND partial_definition = 'activity concluding a dispute by agreement of the parties without final adjudication'
   AND full_definition = 'activity concluding a dispute by agreement of the parties without final adjudication';

-- police report ⊂ report
UPDATE facts SET partial_definition = 'produced by a police officer documenting an incident and its findings',
       full_definition = 'is a report produced by a police officer documenting an incident and its findings',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007959 AND lh_object_uid = 1000006655 AND rel_type_uid = 1146
   AND partial_definition = 'report produced by a police officer documenting an incident and its findings'
   AND full_definition = 'report produced by a police officer documenting an incident and its findings';

-- medical record ⊂ document
UPDATE facts SET partial_definition = 'recording the medical examination, diagnosis and treatment of a patient',
       full_definition = 'is a document recording the medical examination, diagnosis and treatment of a patient',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007960 AND lh_object_uid = 1000006656 AND rel_type_uid = 1146
   AND partial_definition = 'document recording the medical examination, diagnosis and treatment of a patient'
   AND full_definition = 'document recording the medical examination, diagnosis and treatment of a patient';

-- damage assessment report ⊂ report
UPDATE facts SET partial_definition = 'assessing the nature, extent and cost of damage to property',
       full_definition = 'is a report assessing the nature, extent and cost of damage to property',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007961 AND lh_object_uid = 1000006657 AND rel_type_uid = 1146
   AND partial_definition = 'report assessing the nature, extent and cost of damage to property'
   AND full_definition = 'report assessing the nature, extent and cost of damage to property';

-- witness statement ⊂ statement
UPDATE facts SET partial_definition = 'by a witness recounting what they observed',
       full_definition = 'is a statement by a witness recounting what they observed',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007962 AND lh_object_uid = 1000006658 AND rel_type_uid = 1146
   AND partial_definition = 'statement by a witness recounting what they observed'
   AND full_definition = 'statement by a witness recounting what they observed';

-- finding ⊂ proposition
UPDATE facts SET partial_definition = 'that is a single assertion included in a larger record, independently addressable and citable',
       full_definition = 'is a proposition that is a single assertion included in a larger record, independently addressable and citable',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007963 AND lh_object_uid = 1000006659 AND rel_type_uid = 1146
   AND partial_definition = 'single assertion included in a larger record; independently addressable and citable'
   AND full_definition = 'single assertion included in a larger record; independently addressable and citable';

-- legal claim ⊂ proposition
UPDATE facts SET partial_definition = 'that is contestable and produced by an assertion act, about something in a lower layer',
       full_definition = 'is a proposition that is contestable and produced by an assertion act, about something in a lower layer',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007964 AND lh_object_uid = 1000006660 AND rel_type_uid = 1146
   AND partial_definition = 'contestable proposition produced by an assertion act, about something in a lower layer'
   AND full_definition = 'contestable proposition produced by an assertion act, about something in a lower layer';

-- negligence claim ⊂ legal claim
UPDATE facts SET partial_definition = 'that a party''s failure to exercise reasonable care caused harm',
       full_definition = 'is a legal claim that a party''s failure to exercise reasonable care caused harm',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007965 AND lh_object_uid = 1000006661 AND rel_type_uid = 1146
   AND partial_definition = 'legal claim that a party''s failure to exercise reasonable care caused harm'
   AND full_definition = 'legal claim that a party''s failure to exercise reasonable care caused harm';

-- legal element ⊂ proposition
UPDATE facts SET partial_definition = 'that is a constituent that a kind of claim can include',
       full_definition = 'is a proposition that is a constituent that a kind of claim can include',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007966 AND lh_object_uid = 1000006662 AND rel_type_uid = 1146
   AND partial_definition = 'constituent proposition that a kind of claim can include; declared at kind level, instantiated per claim'
   AND full_definition = 'constituent proposition that a kind of claim can include; declared at kind level, instantiated per claim';

-- duty of care ⊂ legal element
UPDATE facts SET partial_definition = 'that the defendant owed the plaintiff a duty of reasonable care',
       full_definition = 'is a legal element that the defendant owed the plaintiff a duty of reasonable care',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007967 AND lh_object_uid = 1000006663 AND rel_type_uid = 1146
   AND partial_definition = 'legal element: the defendant owed the plaintiff a duty of reasonable care'
   AND full_definition = 'legal element: the defendant owed the plaintiff a duty of reasonable care';

-- breach of duty ⊂ legal element
UPDATE facts SET partial_definition = 'that the defendant''s conduct fell short of the duty of care',
       full_definition = 'is a legal element that the defendant''s conduct fell short of the duty of care',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007968 AND lh_object_uid = 1000006664 AND rel_type_uid = 1146
   AND partial_definition = 'legal element: the defendant''s conduct fell short of the duty of care'
   AND full_definition = 'legal element: the defendant''s conduct fell short of the duty of care';

-- causation ⊂ legal element
UPDATE facts SET partial_definition = 'that the breach caused the harm complained of',
       full_definition = 'is a legal element that the breach caused the harm complained of',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007969 AND lh_object_uid = 1000006665 AND rel_type_uid = 1146
   AND partial_definition = 'legal element: the breach caused the harm complained of'
   AND full_definition = 'legal element: the breach caused the harm complained of';

-- damages ⊂ legal element
UPDATE facts SET partial_definition = 'that the plaintiff suffered compensable harm',
       full_definition = 'is a legal element that the plaintiff suffered compensable harm',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007970 AND lh_object_uid = 1000006666 AND rel_type_uid = 1146
   AND partial_definition = 'legal element: the plaintiff suffered compensable harm'
   AND full_definition = 'legal element: the plaintiff suffered compensable harm';

-- driver ⊂ actor
UPDATE facts SET partial_definition = 'that is a person operating a vehicle',
       full_definition = 'is an actor that is a person operating a vehicle',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007971 AND lh_object_uid = 1000006667 AND rel_type_uid = 1146
   AND partial_definition = 'role of a person operating a vehicle; role-2 of ''involvement as driver'''
   AND full_definition = 'role of a person operating a vehicle; role-2 of ''involvement as driver''';

-- witness ⊂ actor
UPDATE facts SET partial_definition = 'that is a person who perceived an occurrence',
       full_definition = 'is an actor that is a person who perceived an occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007972 AND lh_object_uid = 1000006668 AND rel_type_uid = 1146
   AND partial_definition = 'role of a person who perceived an occurrence; role-2 of ''involvement as witness'''
   AND full_definition = 'role of a person who perceived an occurrence; role-2 of ''involvement as witness''';

-- plaintiff ⊂ actor
UPDATE facts SET partial_definition = 'that is a party bringing a legal claim',
       full_definition = 'is an actor that is a party bringing a legal claim',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007973 AND lh_object_uid = 1000006669 AND rel_type_uid = 1146
   AND partial_definition = 'role of a party bringing a legal claim; role-2 of ''involvement as plaintiff'''
   AND full_definition = 'role of a party bringing a legal claim; role-2 of ''involvement as plaintiff''';

-- defendant ⊂ actor
UPDATE facts SET partial_definition = 'that is a party against whom a legal claim is brought',
       full_definition = 'is an actor that is a party against whom a legal claim is brought',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007974 AND lh_object_uid = 1000006670 AND rel_type_uid = 1146
   AND partial_definition = 'role of a party against whom a legal claim is brought; role-2 of ''involvement as defendant'''
   AND full_definition = 'role of a party against whom a legal claim is brought; role-2 of ''involvement as defendant''';

-- evidence ⊂ relator
UPDATE facts SET partial_definition = 'that is information bearing on a legal element',
       full_definition = 'is a relator that is information bearing on a legal element',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007975 AND lh_object_uid = 1000006671 AND rel_type_uid = 1146
   AND partial_definition = 'role of information bearing on a legal element; role-1 of ''is evidence bearing on'''
   AND full_definition = 'role of information bearing on a legal element; role-1 of ''is evidence bearing on''';

-- evidenced ⊂ related
UPDATE facts SET partial_definition = 'that is the proposition that evidence bears on',
       full_definition = 'is a related that is the proposition that evidence bears on',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007976 AND lh_object_uid = 1000006672 AND rel_type_uid = 1146
   AND partial_definition = 'role of the proposition that evidence bears on; role-2 of ''is evidence bearing on'''
   AND full_definition = 'role of the proposition that evidence bears on; role-2 of ''is evidence bearing on''';

-- belief state ⊂ state
UPDATE facts SET partial_definition = 'of a bearer possessing a privately held item of information; revising a belief is a change of state',
       full_definition = 'is a state of a bearer possessing a privately held item of information; revising a belief is a change of state',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007977 AND lh_object_uid = 1000006673 AND rel_type_uid = 1146
   AND partial_definition = 'state of a bearer possessing a privately held item of information; revision is a state transition'
   AND full_definition = 'state of a bearer possessing a privately held item of information; revision is a state transition';

-- claim status ⊂ aspect
UPDATE facts SET partial_definition = 'of a legal claim that describes its procedural status (e.g. filed, settled)',
       full_definition = 'is an aspect of a legal claim that describes its procedural status (e.g. filed, settled)',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007978 AND lh_object_uid = 1000006674 AND rel_type_uid = 1146
   AND partial_definition = 'aspect of a legal claim describing its procedural status (e.g. filed, settled)'
   AND full_definition = 'aspect of a legal claim describing its procedural status (e.g. filed, settled)';

-- involvement as driver ⊂ involvement in an occurrence
UPDATE facts SET partial_definition = 'in which a person operates a vehicle in the occurrence',
       full_definition = 'is an involvement in an occurrence in which a person operates a vehicle in the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007979 AND lh_object_uid = 1000006675 AND rel_type_uid = 1146
   AND partial_definition = 'involvement whereby a person operates a vehicle in an occurrence; stored occurrence-first'
   AND full_definition = 'involvement whereby a person operates a vehicle in an occurrence; stored occurrence-first';

-- involvement as witness ⊂ involvement in an occurrence
UPDATE facts SET partial_definition = 'in which a person perceives the occurrence',
       full_definition = 'is an involvement in an occurrence in which a person perceives the occurrence',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007981 AND lh_object_uid = 1000006676 AND rel_type_uid = 1146
   AND partial_definition = 'involvement whereby a person perceives an occurrence; stored occurrence-first'
   AND full_definition = 'involvement whereby a person perceives an occurrence; stored occurrence-first';

-- involvement as plaintiff ⊂ involvement in an occurrence
UPDATE facts SET partial_definition = 'in which a party brings the claim in a legal proceeding',
       full_definition = 'is an involvement in an occurrence in which a party brings the claim in a legal proceeding',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007983 AND lh_object_uid = 1000006677 AND rel_type_uid = 1146
   AND partial_definition = 'involvement whereby a party brings the claim in a legal proceeding; stored occurrence-first'
   AND full_definition = 'involvement whereby a party brings the claim in a legal proceeding; stored occurrence-first';

-- involvement as defendant ⊂ involvement in an occurrence
UPDATE facts SET partial_definition = 'in which a party defends against the claim in a legal proceeding',
       full_definition = 'is an involvement in an occurrence in which a party defends against the claim in a legal proceeding',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007985 AND lh_object_uid = 1000006678 AND rel_type_uid = 1146
   AND partial_definition = 'involvement whereby a party defends against the claim in a legal proceeding; stored occurrence-first'
   AND full_definition = 'involvement whereby a party defends against the claim in a legal proceeding; stored occurrence-first';

-- is evidence bearing on ⊂ relation between individual things
UPDATE facts SET partial_definition = 'in which information bears evidentially on a proposition',
       full_definition = 'is a relation between individual things in which information bears evidentially on a proposition',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007987 AND lh_object_uid = 1000006679 AND rel_type_uid = 1146
   AND partial_definition = 'relation whereby information bears evidentially on a proposition; stored evidence-first: evidence > is evidence bearing on > proposition'
   AND full_definition = 'relation whereby information bears evidentially on a proposition; stored evidence-first: evidence > is evidence bearing on > proposition';

-- supports ⊂ is evidence bearing on
UPDATE facts SET partial_definition = 'in which the evidence tends to establish the proposition',
       full_definition = 'is an is evidence bearing on in which the evidence tends to establish the proposition',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007990 AND lh_object_uid = 1000006680 AND rel_type_uid = 1146
   AND partial_definition = 'evidentiary bearing in which the evidence tends to establish the proposition'
   AND full_definition = 'evidentiary bearing in which the evidence tends to establish the proposition';

-- contradicts ⊂ is evidence bearing on
UPDATE facts SET partial_definition = 'in which the evidence tends to negate the proposition',
       full_definition = 'is an is evidence bearing on in which the evidence tends to negate the proposition',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000007991 AND lh_object_uid = 1000006681 AND rel_type_uid = 1146
   AND partial_definition = 'evidentiary bearing in which the evidence tends to negate the proposition'
   AND full_definition = 'evidentiary bearing in which the evidence tends to negate the proposition';

-- allegation ⊂ proposition
UPDATE facts SET partial_definition = 'that is a contestable assertion by an interested party, included in that party''s own statement, and is epistemically distinct from an investigator''s finding',
       full_definition = 'is a proposition that is a contestable assertion by an interested party, included in that party''s own statement, and is epistemically distinct from an investigator''s finding',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008206 AND lh_object_uid = 1000006764 AND rel_type_uid = 1146
   AND partial_definition = 'contestable assertion by an interested party, included in that party''s own statement; epistemically distinct from an investigator''s finding'
   AND full_definition = 'contestable assertion by an interested party, included in that party''s own statement; epistemically distinct from an investigator''s finding';

-- drivership ⊂ usage of a physical object by a party
UPDATE facts SET partial_definition = 'in which the party drives or operates the vehicle used; a borrowed car has a driver who is not its owner',
       full_definition = 'is an usage of a physical object by a party in which the party drives or operates the vehicle used; a borrowed car has a driver who is not its owner',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008209 AND lh_object_uid = 1000006765 AND rel_type_uid = 1146
   AND partial_definition = 'usage of a vehicle by the party who drives/operates it; party-first like its 5542 parent (user > drivership > used); distinct from 4907 ownership — a borrowed car has a driver who is not the owner'
   AND full_definition = 'usage of a vehicle by the party who drives/operates it; party-first like its 5542 parent (user > drivership > used); distinct from 4907 ownership — a borrowed car has a driver who is not the owner';

-- Roof ⊂ physical object
UPDATE facts SET partial_definition = 'that is designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements',
       full_definition = 'is a physical object that is designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008298 AND lh_object_uid = 1000006814 AND rel_type_uid = 1146
   AND partial_definition = 'A physical object designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements.'
   AND full_definition = 'A physical object designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements.';

-- intended being in state ⊂ binary relation between individual things
UPDATE facts SET partial_definition = 'that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided',
       full_definition = 'is a binary relation between individual things that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008473 AND lh_object_uid = 1000006900 AND rel_type_uid = 1146
   AND partial_definition = 'indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided.'
   AND full_definition = 'indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided.';

-- kitchen oven ⊂ physical object
UPDATE facts SET partial_definition = 'that is intended to provide a controlled thermal environment for baking, roasting, or heating food',
       full_definition = 'is a physical object that is intended to provide a controlled thermal environment for baking, roasting, or heating food',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008662 AND lh_object_uid = 1000006995 AND rel_type_uid = 1146
   AND partial_definition = 'An object intended to provide a controlled thermal environment for baking, roasting, or heating food.'
   AND full_definition = 'An object intended to provide a controlled thermal environment for baking, roasting, or heating food.';

-- choppedness ⊂ aspect
UPDATE facts SET partial_definition = 'that is how chopped someone is',
       full_definition = 'is an aspect that is how chopped someone is',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000021880 AND lh_object_uid = 1900977743 AND rel_type_uid = 1146
   AND partial_definition = 'how chopped someone is'
   AND full_definition = 'how chopped someone is';

-- active (a value of intention)
UPDATE facts SET partial_definition = 'that is held and not yet realized or given up',
       full_definition = 'is an intention that is held and not yet realized or given up',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008292 AND lh_object_uid = 1000006809 AND rel_type_uid = 1726
   AND partial_definition = 'Intention lifecycle: the intention is held and not yet realized or given up.'
   AND full_definition = 'Intention lifecycle: the intention is held and not yet realized or given up.';

-- fulfilled (a value of intention)
UPDATE facts SET partial_definition = 'whose intended state or occurrence became actual',
       full_definition = 'is an intention whose intended state or occurrence became actual',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008293 AND lh_object_uid = 1000006810 AND rel_type_uid = 1726
   AND partial_definition = 'Intention lifecycle: the intended state or occurrence became actual.'
   AND full_definition = 'Intention lifecycle: the intended state or occurrence became actual.';

-- abandoned (a value of intention)
UPDATE facts SET partial_definition = 'that was given up without being realized',
       full_definition = 'is an intention that was given up without being realized',
       updated_at = CURRENT_TIMESTAMP
 WHERE fact_uid = 2000008294 AND lh_object_uid = 1000006811 AND rel_type_uid = 1726
   AND partial_definition = 'Intention lifecycle: the intention was given up without being realized.'
   AND full_definition = 'Intention lifecycle: the intention was given up without being realized.';

COMMIT;

-- Report 1: every row should read "split" ("not on this database" is fine
-- where a kind was made after this database's snapshot).
WITH expected(fact_uid, lh, partial, full_text) AS (VALUES
  (2000002534, 1000003794, 'that is the level of priority assigned to an occurrence or task', 'is an aspect that is the level of priority assigned to an occurrence or task'),
  (2000002535, 1000003795, 'that is the felt sentiment associated with an occurrence', 'is an aspect that is the felt sentiment associated with an occurrence'),
  (2000002536, 1000003796, 'that is the level of focus during an occurrence, on a rational scale', 'is an aspect that is the level of focus during an occurrence, on a rational scale'),
  (2000002537, 1000003797, 'that is the review status carried by a version of a document', 'is an aspect that is the review status carried by a version of a document'),
  (2000002538, 1000003798, 'of the party who facilitates an occurrence such as a meeting', 'is a role of the party who facilitates an occurrence such as a meeting'),
  (2000002539, 1000003799, 'that is high', 'is a priority that is high'),
  (2000002540, 1000003800, 'that is medium', 'is a priority that is medium'),
  (2000002541, 1000003801, 'of being pleased', 'is a sentiment of being pleased'),
  (2000002542, 1000003802, 'that says the review is in progress', 'is a review status that says the review is in progress'),
  (2000002543, 1000003803, 'that is low', 'is a priority that is low'),
  (2000002544, 1000003804, 'of being frustrated', 'is a sentiment of being frustrated'),
  (2000002545, 1000003805, 'that says the version is under review', 'is a review status that says the version is under review'),
  (2000002546, 1000003806, 'in which a party facilitates the occurrence', 'is an involvement in an occurrence in which a party facilitates the occurrence'),
  (2000002696, 1000003872, 'that is intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper', 'is a physical object that is intended to absorb moisture from a surface or body by contact with an absorbent material such as cloth or paper'),
  (2000003249, 1000004328, 'that has a landmark present within or associated with it', 'is a place that has a landmark present within or associated with it'),
  (2000003250, 1000004329, 'that serves as a recognizable point of reference for a place', 'is a located physical object that serves as a recognizable point of reference for a place'),
  (2000003251, 1000004330, 'that is visual information depicting a subject', 'is an informer that is visual information depicting a subject'),
  (2000003252, 1000004331, 'in which a place has a physical object as a landmark', 'is a being located relative to a physical object in which a place has a physical object as a landmark'),
  (2000003255, 1000004332, 'in which a thing is depicted in visual information', 'is an inclusion of information about an individual thing in which a thing is depicted in visual information'),
  (2000003257, 1000004333, 'whose address is a URL', 'is an address of a physical object whose address is a URL'),
  (2000003262, 1000004334, 'of a place with respect to its atmospheric conditions, possessing qualitative and quantitative weather aspects', 'is a state of a place with respect to its atmospheric conditions, possessing qualitative and quantitative weather aspects'),
  (2000003263, 1000004335, 'of a place that is the number of persons residing in it', 'is a property of a place that is the number of persons residing in it'),
  (2000003264, 1000004336, 'of a weather state that describes cloud cover (WMO 0-3 collapse)', 'is a quality of a weather state that describes cloud cover (WMO 0-3 collapse)'),
  (2000003265, 1000004337, 'of a weather state that describes an active phenomenon (WMO bucket), several of which may hold at once', 'is a quality of a weather state that describes an active phenomenon (WMO bucket), several of which may hold at once'),
  (2000003266, 1000004338, 'for dramatic or cinematic performances', 'is a building for dramatic or cinematic performances'),
  (2000003267, 1000004339, 'that is tall and narrow', 'is a building that is tall and narrow'),
  (2000003268, 1000004340, 'that is open to the public, in a settlement', 'is a geographical area that is open to the public, in a settlement'),
  (2000003269, 1000004341, 'encoding a uniform resource locator', 'is a character string encoding a uniform resource locator'),
  (2000003270, 1000004342, 'for counting persons', 'is an unit of measure for counting persons'),
  (2000003271, 1000004343, 'of temperature on the Fahrenheit scale', 'is an unit of measure of temperature on the Fahrenheit scale'),
  (2000003272, 1000004344, 'for a ratio expressed in hundredths', 'is an unit of measure for a ratio expressed in hundredths'),
  (2000003273, 1000004345, 'of speed, one mile travelled in one hour', 'is an unit of measure of speed, one mile travelled in one hour'),
  (2000003274, 1000004346, 'of pressure equal to 100 pascals', 'is an unit of measure of pressure equal to 100 pascals'),
  (2000003275, 1000004347, 'of length equal to one thousandth of a metre', 'is an unit of measure of length equal to one thousandth of a metre'),
  (2000003276, 1000004348, 'of plane angle equal to 1/360 of a full turn', 'is an unit of measure of plane angle equal to 1/360 of a full turn'),
  (2000003411, 1000004410, 'in which the weather condition of a geographical object changes from one weather state to a successor weather state', 'is a natural process in which the weather condition of a geographical object changes from one weather state to a successor weather state'),
  (2000003412, 1000004411, 'that is the temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature)', 'is a temperature that is the temperature equivalent perceived by humans, combining air temperature, relative humidity and wind speed (''feels like'' temperature)'),
  (2000003413, 1000004412, 'that is the accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth', 'is a property that is the accumulated amount of precipitation (rain, drizzle, snow water equivalent) over a reference period, typically expressed as a depth'),
  (2000003845, 1000004609, 'that is a structure carrying a path or roadway across an obstacle such as water, a valley, or another road', 'is an artefact that is a structure carrying a path or roadway across an obstacle such as water, a valley, or another road'),
  (2000003846, 1000004610, 'comprising the grounds and buildings of a university or other institution', 'is a geographical area comprising the grounds and buildings of a university or other institution'),
  (2000003847, 1000004611, 'of preserved or landscaped land set aside for public recreation and nature', 'is a geographical area of preserved or landscaped land set aside for public recreation and nature'),
  (2000003928, 1000004653, 'of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history', 'is a state of a geographical or administrative object characterized by its demographic properties (e.g. resident population) as observed at a point in time; successive demographic states form the object''s demographic history'),
  (2000003929, 1000004654, 'that an administration performs to enumerate the population of a geographical or administrative area, producing a demographic observation; it is the occurrence via which one demographic state changes into the next', 'is a process that an administration performs to enumerate the population of a geographical or administrative area, producing a demographic observation; it is the occurrence via which one demographic state changes into the next'),
  (2000007804, 1000006589, 'of being brought into existence by the occurrence', 'is an output of being brought into existence by the occurrence'),
  (2000007805, 1000006590, 'of being consumed and thereby terminated by the occurrence', 'is an input of being consumed and thereby terminated by the occurrence'),
  (2000007806, 1000006591, 'that indicates that the involved object is brought into existence by the occurrence', 'is an involvement as output that indicates that the involved object is brought into existence by the occurrence'),
  (2000007808, 1000006592, 'that indicates that the involved object is consumed and thereby terminated by the occurrence', 'is an involvement as input that indicates that the involved object is consumed and thereby terminated by the occurrence'),
  (2000007824, 1000006595, 'that indicates that a party habitually dwells in the located-in object (their residence)', 'is a being located in a physical object that indicates that a party habitually dwells in the located-in object (their residence)'),
  (2000007871, 1000006614, 'that is intended to heat liquids, typically water, by applying thermal energy to a vessel', 'is a physical object that is intended to heat liquids, typically water, by applying thermal energy to a vessel'),
  (2000007872, 1000006615, 'in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature', 'is a state in which an object is at a temperature significantly higher than its ambient environment or its standard operating temperature'),
  (2000007873, 1000006616, 'in which an object is at a low temperature relative to its normal operating range or its surrounding environment', 'is a state in which an object is at a low temperature relative to its normal operating range or its surrounding environment'),
  (2000007951, 1000006647, 'that carries passengers, typically with four wheels', 'is a motor vehicle that carries passengers, typically with four wheels'),
  (2000007952, 1000006648, 'that is a place where two or more roads cross or meet at grade', 'is an artefact that is a place where two or more roads cross or meet at grade'),
  (2000007953, 1000006649, 'in which a motor vehicle collides with another vehicle, person, or object', 'is an accident in which a motor vehicle collides with another vehicle, person, or object'),
  (2000007954, 1000006650, 'conducted before a court or tribunal to resolve a legal dispute', 'is an activity conducted before a court or tribunal to resolve a legal dispute'),
  (2000007955, 1000006651, 'of submitting a document to a court to initiate or advance a proceeding', 'is an act of submitting a document to a court to initiate or advance a proceeding'),
  (2000007956, 1000006652, 'before trial in which parties exchange information and evidence', 'is an activity before trial in which parties exchange information and evidence'),
  (2000007957, 1000006653, 'of sworn out-of-court questioning of a witness, recorded for later use in a proceeding', 'is an activity of sworn out-of-court questioning of a witness, recorded for later use in a proceeding'),
  (2000007958, 1000006654, 'concluding a dispute by agreement of the parties without final adjudication', 'is an activity concluding a dispute by agreement of the parties without final adjudication'),
  (2000007959, 1000006655, 'produced by a police officer documenting an incident and its findings', 'is a report produced by a police officer documenting an incident and its findings'),
  (2000007960, 1000006656, 'recording the medical examination, diagnosis and treatment of a patient', 'is a document recording the medical examination, diagnosis and treatment of a patient'),
  (2000007961, 1000006657, 'assessing the nature, extent and cost of damage to property', 'is a report assessing the nature, extent and cost of damage to property'),
  (2000007962, 1000006658, 'by a witness recounting what they observed', 'is a statement by a witness recounting what they observed'),
  (2000007963, 1000006659, 'that is a single assertion included in a larger record, independently addressable and citable', 'is a proposition that is a single assertion included in a larger record, independently addressable and citable'),
  (2000007964, 1000006660, 'that is contestable and produced by an assertion act, about something in a lower layer', 'is a proposition that is contestable and produced by an assertion act, about something in a lower layer'),
  (2000007965, 1000006661, 'that a party''s failure to exercise reasonable care caused harm', 'is a legal claim that a party''s failure to exercise reasonable care caused harm'),
  (2000007966, 1000006662, 'that is a constituent that a kind of claim can include', 'is a proposition that is a constituent that a kind of claim can include'),
  (2000007967, 1000006663, 'that the defendant owed the plaintiff a duty of reasonable care', 'is a legal element that the defendant owed the plaintiff a duty of reasonable care'),
  (2000007968, 1000006664, 'that the defendant''s conduct fell short of the duty of care', 'is a legal element that the defendant''s conduct fell short of the duty of care'),
  (2000007969, 1000006665, 'that the breach caused the harm complained of', 'is a legal element that the breach caused the harm complained of'),
  (2000007970, 1000006666, 'that the plaintiff suffered compensable harm', 'is a legal element that the plaintiff suffered compensable harm'),
  (2000007971, 1000006667, 'that is a person operating a vehicle', 'is an actor that is a person operating a vehicle'),
  (2000007972, 1000006668, 'that is a person who perceived an occurrence', 'is an actor that is a person who perceived an occurrence'),
  (2000007973, 1000006669, 'that is a party bringing a legal claim', 'is an actor that is a party bringing a legal claim'),
  (2000007974, 1000006670, 'that is a party against whom a legal claim is brought', 'is an actor that is a party against whom a legal claim is brought'),
  (2000007975, 1000006671, 'that is information bearing on a legal element', 'is a relator that is information bearing on a legal element'),
  (2000007976, 1000006672, 'that is the proposition that evidence bears on', 'is a related that is the proposition that evidence bears on'),
  (2000007977, 1000006673, 'of a bearer possessing a privately held item of information; revising a belief is a change of state', 'is a state of a bearer possessing a privately held item of information; revising a belief is a change of state'),
  (2000007978, 1000006674, 'of a legal claim that describes its procedural status (e.g. filed, settled)', 'is an aspect of a legal claim that describes its procedural status (e.g. filed, settled)'),
  (2000007979, 1000006675, 'in which a person operates a vehicle in the occurrence', 'is an involvement in an occurrence in which a person operates a vehicle in the occurrence'),
  (2000007981, 1000006676, 'in which a person perceives the occurrence', 'is an involvement in an occurrence in which a person perceives the occurrence'),
  (2000007983, 1000006677, 'in which a party brings the claim in a legal proceeding', 'is an involvement in an occurrence in which a party brings the claim in a legal proceeding'),
  (2000007985, 1000006678, 'in which a party defends against the claim in a legal proceeding', 'is an involvement in an occurrence in which a party defends against the claim in a legal proceeding'),
  (2000007987, 1000006679, 'in which information bears evidentially on a proposition', 'is a relation between individual things in which information bears evidentially on a proposition'),
  (2000007990, 1000006680, 'in which the evidence tends to establish the proposition', 'is an is evidence bearing on in which the evidence tends to establish the proposition'),
  (2000007991, 1000006681, 'in which the evidence tends to negate the proposition', 'is an is evidence bearing on in which the evidence tends to negate the proposition'),
  (2000008206, 1000006764, 'that is a contestable assertion by an interested party, included in that party''s own statement, and is epistemically distinct from an investigator''s finding', 'is a proposition that is a contestable assertion by an interested party, included in that party''s own statement, and is epistemically distinct from an investigator''s finding'),
  (2000008209, 1000006765, 'in which the party drives or operates the vehicle used; a borrowed car has a driver who is not its owner', 'is an usage of a physical object by a party in which the party drives or operates the vehicle used; a borrowed car has a driver who is not its owner'),
  (2000008298, 1000006814, 'that is designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements', 'is a physical object that is designed to provide an upper covering for a building or structure to protect the interior from weather and environmental elements'),
  (2000008473, 1000006900, 'that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided', 'is a binary relation between individual things that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided'),
  (2000008662, 1000006995, 'that is intended to provide a controlled thermal environment for baking, roasting, or heating food', 'is a physical object that is intended to provide a controlled thermal environment for baking, roasting, or heating food'),
  (2000021880, 1900977743, 'that is how chopped someone is', 'is an aspect that is how chopped someone is'),
  (2000008292, 1000006809, 'that is held and not yet realized or given up', 'is an intention that is held and not yet realized or given up'),
  (2000008293, 1000006810, 'whose intended state or occurrence became actual', 'is an intention whose intended state or occurrence became actual'),
  (2000008294, 1000006811, 'that was given up without being realized', 'is an intention that was given up without being realized')
)
SELECT CASE WHEN f.fact_uid IS NULL THEN 'not on this database'
            WHEN f.partial_definition = e.partial AND f.full_definition = e.full_text THEN 'split'
            WHEN f.partial_definition = f.full_definition THEN 'NOT CHANGED: the old text differs from the expected one'
            ELSE 'not changed: edited since' END AS state, count(*)
  FROM expected e LEFT JOIN facts f ON f.fact_uid = e.fact_uid AND f.lh_object_uid = e.lh
 GROUP BY 1 ORDER BY 1;

-- Report 2: defining facts in Marc's Facts still holding one text in both
-- columns (0 expected).
SELECT count(*) AS same_text_left
  FROM facts
 WHERE rel_type_uid IN (1146, 1726) AND collection_uid = 1000000000
   AND coalesce(partial_definition, '') <> ''
   AND partial_definition = full_definition;

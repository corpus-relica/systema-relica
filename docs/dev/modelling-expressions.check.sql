-- Checks docs/dev/modelling-expressions.md against the database (#1108).
-- Read-only. Prints only mismatches: no rows means every relation and kind the
-- page cites still has the name, supertype, required roles and phrases it says
-- (a forward phrase: 6066 on Gellish 2020, #17, 1981 on 2012; and for a
-- relation the page cites by its inverse 1986 phrase, that one).
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/modelling-expressions.check.sql
--
-- A role is "<uid> <name>@<relation that declares it>", found closest-first up
-- the 1146 chain through 5944/5945 (Gellish 2020, #16). When the page
-- changes, change the expectations here too.
--
-- Runs on a text-UID install, and every row carries Gellish 2020's names,
-- supertypes and roles (#21). A kind's supertypes are read from 1146 and
-- 1726, since 2020 makes some kinds the page cites values (statement and
-- proposition are qualifications of communicative intent and statement).
-- 1388 and 5630 read role 1 as 2020 has it (successor, included), against
-- the phrase Relica writes (#42 moves Relica's 1388 to successor first).

WITH RECURSIVE
expected_relation(uid, name, supertypes, role1, role2, phrase, inverse) AS (VALUES
  ('1146'::text COLLATE "C", 'specialisation relation between kinds', '5052,5520,5912', '3818 subtype@1146', '3817 supertype@1146', 'is a specialization of', NULL),
  ('1199', 'change relation between states', '5814', '3930 prestate@1199', '3929 poststate@1199', NULL, NULL),
  ('1190', 'assembly relation of a part in a whole individual physical object', '4662', '5871 assembled part@1190', '3826 assembled whole@1190', 'is an assembled part of', 'is an assembly of'),
  ('1225', 'classification of an individual thing', '4719,5912,5913,5981', '3821 classified individual thing@1225', '3822 classifier for an individual thing@1225', NULL, NULL),
  ('1254', 'composition of an occurrence', '1260', '3998 partial occurrence@1254', '3997 whole occurrence@1254', NULL, NULL),
  ('1255', 'conceptual composition of an occurrence', '1261', '4004 conceptual part of an occurrence@1255', '4003 conceptual whole occurrence@1255', NULL, NULL),
  ('1260', 'being the capital of a geographic area | composition relation between an individual thing and a composed individual thing', '4658', '730035 component@1260', '3823 whole@1260', NULL, NULL),
  ('1261', 'conceptual composition relation between an individual thing and a composed individual thing', '1231', '3829 conceptual component@1261', '3830 conceptual whole@1261', NULL, NULL),
  ('1273', 'qualitative information about an individual thing', '5586', '4174 about@1273', '4173 informative@5586', 'is described by information', NULL),
  ('1281', 'relation between an end point and a period in time', '5827', '3915 ending period in time@1281', '3916 end point in time@1281', 'terminates at', NULL),
  ('1384', 'relation between a start point and a period in time', '5827', '3917 starting period in time@1384', '3918 start point in time@1384', 'begins at', NULL),
  ('1388', 'temporal sequence relation between occurrences', '5703,5815', '3980 temporal successing occurrence@1388', '3979 temporal predecessing occurrence@1388', NULL, 'occurs before'),
  ('1393', 'version relation between objects', '5935', '4477 version@1393', '4476 original@1393', 'is a next version of', NULL),
  ('1407', 'conceptual connection relation', '1231', '4038 conceptually connected from@1407', '4039 conceptually connected to@1407', NULL, NULL),
  ('1726', 'being a qualitative subtype of a concept', '1146', '4328 qualitative subtype@1726', '4329 nature@1726', NULL, NULL),
  ('1727', 'possession of an aspect by an individual thing', '4658', '4290 possessor of an aspect@1727', '4289 intrinsic aspect@1727', 'has aspect', NULL),
  ('1741', 'being a purpose of a segregation', '4889', '640081 means@4889', '4897 intended relation as purpose@4889', NULL, NULL),
  ('1910', 'conceptual information about objects of a specific kind', '1231', '4516 conceptually described@1910', '4515 conceptual description@1910', 'can be described by a', NULL),
  ('1980', 'alias for a term for something', '5935', '4551 alias denotation@1980', '4552 base denotation@1980', NULL, NULL),
  ('1981', 'synonym for a term for something', '1980', '5605 synonym denotation@1981', '4552 base denotation@1980', 'is a synonym of', NULL),
  ('1982', 'abbreviation as alias for a term for something', '1980', '5606 abbreviated denotation@1982', '4552 base denotation@1980', 'is an abbreviation of', NULL),
  ('1983', 'code as alias for a term for something', '1980', '5971 coded denotation@1983', '4552 base denotation@1980', 'is a code for', NULL),
  ('1984', 'noun name as alias for a term for a kind of occurrence', '1980', '5611 noun denotation for an occurrence@1984', '4552 base denotation@1980', 'is a noun form of', NULL),
  ('1985', 'active name as alias for a passive name for a kind of occurrence', '1980', '5614 active verb denotation@1985', '5613 passive verb denotation@1985', NULL, 'is an active form of'),
  ('1986', 'inverse phrase as alias for a term for a kind of relation', '1981', '5615 inverse phrase@1986', '4552 base denotation@1980', 'is an inverse phrase for', NULL),
  ('5523', 'symbol as alias for a term for something', '1980', '5618 symbolic denotation@5523', '4552 base denotation@1980', 'is a symbol for', NULL),
  ('2069', 'conceptual possession of an aspect by an individual thing', '1231', '4705 conceptual possessor of an aspect@2069', '4620 conceptual intrinsic aspect@2069', NULL, NULL),
  ('2850', 'relation', '2852', '5954 first role in a relation@2850', '5955 second role in a relation@2850', NULL, NULL),
  -- Gellish 2020's required-role relations (#16); their forward phrases are 6066 rows
  ('5944', 'by definition being a first role in a relation', '5761', '4806 conceptual requirer of a role in relation@4732', '4620 conceptual intrinsic aspect@2069', NULL, NULL),
  ('5945', 'by definition being a second role in a relation', '5761', '4806 conceptual requirer of a role in relation@4732', '4620 conceptual intrinsic aspect@2069', NULL, NULL),
  ('4648', 'conceptual involvement in an occurrence', '4900', '4766 conceptual involver as occurrence@4648', '4765 conceptually involved in an occurrence@4648', 'can involve a', NULL),
  ('4671', 'being the cause of the begin of a state', '1922', '3941 cause@1922', '3940 effect@1922', NULL, NULL),
  ('4672', 'being the cause of the end of a state', '1922', '3941 cause@1922', '3940 effect@1922', NULL, NULL),
  ('4761', 'involvement as performer', '5644,5687', '5529 performed@4761', '640020 performer@4761', 'is performed by', NULL),
  ('4767', 'involvement in an occurrence', '4961', '4773 involving occurrence@4767', '4546 involved@4767', NULL, NULL),
  ('4785', 'involvement as input', '4767', '4773 involving occurrence@4767', '640016 input@4785', NULL, NULL),
  ('4786', 'involvement as output', '4767', '5533 generating process@4786', '640019 output@4786', 'has as output', NULL),
  ('4800', 'being located in time', '1727', '4330 possessor of time aspect@4800', '4331 intrinsic time aspect@4800', NULL, NULL),
  ('4871', 'state being the case within a period', '4800', '5210 occurred@4871', '640128 time frame of occurrence@4871', NULL, NULL),
  ('4872', 'being in a state during a period', '4800', '4859 being the case@4872', '640126 occurrence period@4872', 'occurs during', NULL),
  ('4996', 'presentation of information on physical object', '4719', '4998 presenter of information@4996', '4997 presented information@4996', 'is a presenter of', NULL),
  ('5020', 'equality of an aspect to a qualitative aspect', '4703', '3846 classified aspect@1287', '4854 qualifying aspect@4703', 'is qualified as', NULL),
  ('5025', 'equality between the magnitude of an aspect and a number on a scale', '5786', '4353 quantified characteristic@5786', '4354 quantifying scale value@5786', 'maps on scale to', NULL),
  ('5046', 'inclusion of information about an individual thing', '1273', '4174 about@1273', '4173 informative@5586', 'is described in', NULL),
  ('5870', 'specification of an individual thing', '1273', '4174 about@1273', '4173 informative@5586', 'is specified by', NULL),
  ('5082', 'expecting an occurrence during a period', '4872', '4859 being the case@4872', '640126 occurrence period@4872', NULL, NULL),
  ('5083', 'involvement as place of occurrence', '4767', '4773 involving occurrence@4767', '5084 place of occurrence@5083', 'has as place of occurrence', NULL),
  ('5198', 'occurrence at a date', '4871', '5210 occurred@4871', '640129 date of occurrence@5198', 'occurs at', NULL),
  ('5138', 'being located in a physical object', '4668,5520', '5137 reference location@4668', '5361 located@4668', NULL, NULL),
  ('5283', 'by definition being a qualification of an aspect', '4987,5736', '4903 conceptual compliancy criterion@4902', '4951 conceptually compliant@4902', 'is by definition qualified as', NULL),
  ('5343', 'by definition being a role of an individual thing', '5736,6024', '2078 conceptual player of a role@4714', '2077 conceptually played role@4714', NULL, 'is by definition a role of a'),
  ('5630', 'inclusion of qualitative information in a larger quantity of information', '1912', '5443 included@5630', '5442 includer@5630', 'includes as information', 'is information that is included in'),
  ('5448', 'being in a state', '4658', '5450 adopter of state@5448', '5451 adopted state@5448', 'is in state', NULL),
  ('5519', 'by definition being a composition of an individual thing', '4901,5736', '3829 conceptual component@1261', '3830 conceptual whole@1261', 'is by definition a possible part of a', NULL),
  ('5530', 'by definition being involved as concerned', '5017,5736', '4766 conceptual involver as occurrence@4648', '4768 conceptually concerned@4649', NULL, 'is by definition concerning a'),
  ('5531', 'by definition being involved as performer', '5019,5736,5758', '5002 conceptual relator@1231', '4769 conceptual performer@4650', NULL, 'has by definition as possible performer a'),
  ('5536', 'by definition being an intended function for a physical object', '5689,5736', '4766 conceptual involver as occurrence@4648', '5690 conceptual mechanism@5689', 'is by definition intended to be suitable for a', NULL),
  ('5620', 'by definition being qualitative information about objects of a specified kind', '1910,5736', '4516 conceptually described@1910', '4515 conceptual description@1910', 'is a kind that is described by', 'is by definition information about a'),
  ('5644', 'involvement as participant', '4767', '4773 involving occurrence@4767', '640118 participant@5644', 'has as participant', NULL),
  ('5652', 'conceptual possession of a distinguishing aspect', '2069', '4705 conceptual possessor of an aspect@2069', '4620 conceptual intrinsic aspect@2069', 'has subtypes that have as discriminating aspect a', NULL),
  ('5750', 'by definition being involved as facilitator', '5732,5736,5758', '5002 conceptual relator@1231', '5688 conceptual facilitator@5170', NULL, 'has by definition as possible facilitator a'),
  ('5758', 'by definition being involved as mechanism', '5736,5759', '4766 conceptual involver as occurrence@4648', '5690 conceptual mechanism@5689', NULL, 'has by definition as possible mechanism a'),
  ('5795', 'by definition being involved as output in an occurrence', '5418,5736', '4766 conceptual involver as occurrence@4648', '4765 conceptually involved in an occurrence@4648', NULL, 'has by definition as output a'),
  ('5737', 'by definition equality between a magnitude of an aspect and a number on a scale', '5492,5736', '4390 conceptually quantified characteristic@1791', '4949 conceptual quantifier of a characteristic@1791', NULL, NULL),
  ('5738', 'conceptual being defined as being intrinsic for a kind', '5282', '4705 conceptual possessor of an aspect@2069', '4620 conceptual intrinsic aspect@2069', 'has by definition as possible intrinsic aspect a', NULL),
  ('1777', 'being a coordinate in a coordinates point', '5719', '5367 involver of a coordinate@1777', '4541 coordinate@1777', NULL, NULL),
  ('1876', 'being a coordinates point in a coordinate system', '5719', '5365 defined coordinates point@1876', '6056 defining coordinate system@1876', 'is defined in coordinate system', NULL),
  ('4962', 'involvement as parameter in a correlation', '5719', '5720 involving correlation@5719', '550983 parameter@4962', 'has as parameter', NULL),
  ('5714', 'modeling of an object by a correlation', '5776', '5733 correlator@5714', '5734 modelled@5714', 'is a correlation that models', NULL),
  ('5716', 'relation between an individual property space and a dimension', '4719', '4893 relating individual thing@4719', '4894 related kind@4719', 'is a dimension of', NULL),
  ('5722', 'involvement as reference object in a correlation', '5719', '5720 involving correlation@5719', '5721 involved as correlated@5719', 'has as reference object', NULL),
  ('5825', 'involvement as positioned object in a positioning relation', '4886', '4887 governing correlation@4886', '4681 subject of correlation@4886', 'has as positioned object', NULL),
  ('5841', 'orientation in a coordinates point', '5719', '5842 possessor of orientation@5841', '5843 direction angle@5841', 'has as orientation', NULL)
),
expected_kind(uid, name, supertypes) AS (VALUES
  -- A number's kind follows from how it is written (#28, MDR-003). The names
  -- are Gellish 2020's (#18): 2012 named 920005 "integer number" and 928236
  -- "rational number with four decimal".
  ('920245'::text COLLATE "C", 'natural number', '910132'),
  ('920005', 'whole number', '910132'),
  ('928233', 'rational number with one decimal', '920008'),
  ('928234', 'rational number with two decimals', '920008'),
  ('928235', 'rational number with three decimals', '920008'),
  ('928236', 'rational number with four decimals', '920008'),
  ('1733', 'scale', '1791'),
  ('5467', 'unit of measure', '1733'),
  ('920008', 'rational number', '910132'),
  -- Relica's own kind: its UID differs per install, so it is found by name
  ((SELECT lh_object_uid FROM facts WHERE rel_type_uid = '1146'
      AND lh_object_name = 'time in milliseconds' AND rh_object_uid = '4690' LIMIT 1),
   'time in milliseconds', '4690,920260'),
  ('550023', 'point in time', '1358'),
  ('2064', 'period in time', '1358'),
  ('550571', 'date', '2064'),
  ('790123', 'state', '5517'),
  ('160170', 'role', '5991'),
  ('970002', 'information', '790229'),
  ('553991', 'assertion', '491285,911619'),
  ('490535', 'physical document', '730063'),
  ('970028', 'proposition', '491285'),
  ('790229', 'aspect', '730067'),
  ('730044', 'physical object', '1394'),
  ('193671', 'occurrence', '790123'),
  ('4289', 'intrinsic aspect', '4821'),
  ('4729', 'relator', '5954'),
  ('4824', 'related', '5955'),
  ('910035', 'natural language', '911052'),
  ('730063', 'artefact', '730019,731005'),
  ('193437', 'acting', '191861'),
  ('191226', 'expressing', '193358'),
  ('190668', 'communicating', '191197'),
  ('193211', 'conversing', '190668'),
  ('493670', 'speech', '431746,5534'),
  ('491285', 'statement', '552861'),
  ('190995', 'displaying', '192886'),
  ('70449', 'visual display unit', '70107'),
  ('610425', 'text', '610416'),
  ('910107', 'message', '910003'),
  ('550029', 'angle', '552251'),
  ('553777', 'wind direction', '5843'),
  ('550256', 'shape', '1355'),
  ('911239', 'solid block', '911241'),
  ('911478', 'geometric model', '910128,910980'),
  ('5382', '3D property space', '551977'),
  ('551212', 'distance in x-direction', '550018'),
  ('551213', 'distance in y-direction', '550018'),
  ('551214', 'distance in z-direction', '550018'),
  ('5718', 'positioning in a 3D space', '1772'),
  ('553729', 'displacement in 3D', '550583'),
  ('553790', '3D rotation angles', '553791'),
  ('553727', 'orientation in 3D', '550662'),
  ('920263', 'triple of real numbers', '2035'),
  ('928370', 'ordered triple of numbers', '928351')
),
chain(rel, anc, lvl, path) AS (
  SELECT uid, uid, 0, ARRAY[uid] FROM expected_relation
  UNION ALL
  SELECT c.rel, f.rh_object_uid, c.lvl + 1, c.path || f.rh_object_uid
  FROM chain c
  JOIN facts f ON f.lh_object_uid = c.anc AND f.rel_type_uid = '1146' AND f.rh_object_uid <> c.anc
  WHERE c.lvl < 30 AND NOT f.rh_object_uid = ANY(c.path)
),
roles AS (
  SELECT DISTINCT ON (c.rel, f.rel_type_uid)
    c.rel, f.rel_type_uid AS slot, f.rh_object_uid || ' ' || f.rh_object_name || '@' || c.anc AS role
  FROM chain c
  JOIN facts f ON f.lh_object_uid = c.anc AND f.rel_type_uid IN ('5944', '5945')
  ORDER BY c.rel, f.rel_type_uid, c.lvl, length(f.fact_uid), f.fact_uid
),
defined AS (
  SELECT f.lh_object_uid AS uid,
    string_agg(DISTINCT f.lh_object_name, ' | ' ORDER BY f.lh_object_name) AS name,
    string_agg(DISTINCT f.rh_object_uid, ',' ORDER BY f.rh_object_uid) AS supertypes
  FROM facts f
  WHERE f.rel_type_uid IN ('1146', '1726')
    AND f.lh_object_uid IN (SELECT uid FROM expected_relation UNION SELECT uid FROM expected_kind)
  GROUP BY f.lh_object_uid
),
actual_relation AS (
  SELECT e.uid, d.name, d.supertypes, r1.role AS role1, r2.role AS role2,
    CASE WHEN e.phrase IS NULL OR EXISTS (
      SELECT 1 FROM facts f
      WHERE f.lh_object_uid = e.uid AND f.rh_object_uid = e.uid
        AND f.rel_type_uid IN ('6066', '1981') AND f.lh_object_name = e.phrase
    ) THEN e.phrase ELSE '(no such forward phrase)' END AS phrase,
    CASE WHEN e.inverse IS NULL OR EXISTS (
      SELECT 1 FROM facts f
      WHERE f.lh_object_uid = e.uid AND f.rh_object_uid = e.uid
        AND f.rel_type_uid = '1986' AND f.lh_object_name = e.inverse
    ) THEN e.inverse ELSE '(no such 1986 phrase)' END AS inverse
  FROM expected_relation e
  LEFT JOIN defined d ON d.uid = e.uid
  LEFT JOIN roles r1 ON r1.rel = e.uid AND r1.slot = '5944'
  LEFT JOIN roles r2 ON r2.rel = e.uid AND r2.slot = '5945'
)
SELECT 'relation' AS what, e.uid,
  concat_ws(' · ', e.name, e.supertypes, e.role1, e.role2, e.phrase, e.inverse) AS expected,
  concat_ws(' · ', a.name, a.supertypes, a.role1, a.role2, a.phrase, a.inverse) AS actual
FROM expected_relation e JOIN actual_relation a ON a.uid = e.uid
WHERE (e.name, e.supertypes, e.role1, e.role2, e.phrase, e.inverse)
  IS DISTINCT FROM (a.name, a.supertypes, a.role1, a.role2, a.phrase, a.inverse)
UNION ALL
SELECT 'kind', e.uid,
  concat_ws(' · ', e.name, e.supertypes),
  concat_ws(' · ', d.name, d.supertypes)
FROM expected_kind e LEFT JOIN defined d ON d.uid = e.uid
WHERE (e.name, e.supertypes) IS DISTINCT FROM (d.name, d.supertypes)
ORDER BY 1, 2;

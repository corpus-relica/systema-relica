-- Kinds in two categories that don't nest, on the Gellish 2020 library (#20).
-- Prints only problems: 0 rows means the install matches the accepted list.
--
--   docker exec -i postgres psql -U postgres -d postgres < docs/dev/non-nesting-kinds.check.sql
--
-- Needs a 2020 install with text UIDs (`text-uids`). The decisions and their
-- reasons are in docs/dev/non-nesting-kinds.md.
--
-- A thing's categories are the quintessential roots its 1146/1726 chain
-- reaches, less any root that another reached root is under (role and
-- information are under aspect; occurrence under state, state under
-- relation), so "role + aspect" is just role. A thing in two or more is a
-- breach of Relica's rule; it is ENTERED where none of its supertypes has
-- the same categories. Everything below an entry point inherits its breach,
-- so the list names entry points only (2,164 things hang from the 281).
--
-- Checks:
--   unlisted-entry-point         an entry point not on the accepted list, or
--                                listed with other categories
--   stale-accepted               a listed UID that is no longer an entry point
--   root-nesting-changed         the seven roots nest otherwise than above
--   language-moved               English 910036 or Dutch 910037 isn't a value
--                                (1726) of 910035 natural language, or 589211
--                                international isn't a value of 911678 coding
--                                system: Add Name and its checks read them so
--   method-kind-not-information  "Relica method definition" (1146 > 911621)
--                                is missing, doesn't reach 970002 information,
--                                or reaches physical object or role, which
--                                rank before information
--
-- The accepted list is generated from the install, never typed by hand
-- (ctx 20-kinds-in-two-categories-that-dont-nest/scripts/gen-list.py); after
-- a new import or a curation (#19), run that again and review the change.

WITH RECURSIVE
roots(uid, cat, bit) AS (
  VALUES ('730044'::text COLLATE "C", 'physical object', 1), ('160170', 'role', 2),
         ('970002', 'information', 4), ('790229', 'aspect', 8), ('193671', 'occurrence', 16),
         ('790123', 'state', 32), ('2850', 'relation', 64)
),
-- inner root, outer root: as the categories nest in Relica
expected_nesting(inner_uid, outer_uid) AS (
  VALUES ('970002'::text COLLATE "C", '790229'::text COLLATE "C"), ('160170', '790229'),
         ('193671', '790123'), ('193671', '2850'), ('790123', '2850')
),
accepted(uid, cats, name) AS (
  VALUES
    -- prescription
    ('493740', 'information + relation', 'prescription'),
    -- drawing
    ('490196', 'information + physical object', 'drawing'),
    -- uid used twice
    ('44234', 'physical object + role', 'kennel'),
    ('341048', 'physical object + role', 'body of a rivet'),
    ('400094', 'physical object + role', 'polyvinylchloride tube'),
    ('400095', 'physical object + role', 'sewer tube'),
    ('553900', 'relation + role', 'PCE'),
    ('911985', 'information + role', 'Australian'),
    -- aspect + occurrence
    ('586698', 'aspect + occurrence', 'external leakage'),
    -- aspect + physical object
    ('41809', 'aspect + physical object', 'glaze finish'),
    ('41810', 'aspect + physical object', 'engobe finish'),
    ('41814', 'aspect + physical object', 'micromortar finish'),
    ('42097', 'aspect + physical object', 'anodic oxide coat'),
    ('42100', 'aspect + physical object', 'chrome finish'),
    ('42101', 'aspect + physical object', 'zinc finish'),
    ('42742', 'aspect + physical object', 'melamine facing'),
    ('42743', 'aspect + physical object', 'veneer facing'),
    ('43070', 'aspect + physical object', 'insulation mortar'),
    ('44472', 'aspect + physical object', 'cardboard facing'),
    ('44474', 'aspect + physical object', 'metal foil facing'),
    ('44475', 'aspect + physical object', 'glass fibre facing'),
    ('44487', 'aspect + physical object', 'paper facing'),
    ('131119', 'aspect + physical object', 'semi-open pump impeller'),
    ('131120', 'aspect + physical object', 'open pump impeller'),
    ('131121', 'aspect + physical object', 'closed pump impeller'),
    ('131205', 'aspect + physical object', 'double suction pump impeller'),
    ('131326', 'aspect + physical object', 'bearing pedestal mounted pump'),
    ('131363', 'aspect + physical object', 'in-line pump'),
    ('131392', 'aspect + physical object', 'skirt mounted pump'),
    ('131400', 'aspect + physical object', 'suspended pump'),
    ('131406', 'aspect + physical object', 'vertical frame mounted pump'),
    ('131512', 'aspect + physical object', 'flange mounted pump'),
    ('131565', 'aspect + physical object', 'lantern mounted pump'),
    ('131711', 'aspect + physical object', 'wall mounted pump'),
    ('131797', 'aspect + physical object', 'barrel mounted vertical pump casing'),
    ('553991', 'aspect + physical object', 'assertion'),
    ('586921', 'aspect + physical object', 'zinc-epoxy high build coating'),
    ('610692', 'aspect + physical object', 'spacing'),
    ('990252', 'aspect + physical object', 'gene'),
    ('990254', 'aspect + physical object', 'protein'),
    ('102002011', 'aspect + physical object', 'floating suction'),
    -- aspect + relation
    ('1752', 'aspect + relation', 'mathematical point'),
    ('551285', 'aspect + relation', 'flash point'),
    -- information + physical object
    ('492047', 'information + physical object', 'character set'),
    ('493411', 'information + physical object', 'plant site''s copy design and engineering document'),
    ('493421', 'information + physical object', 'engineering contractor''s copy of a design and engineering document'),
    ('493422', 'information + physical object', 'local head office''s copy of a design and engineering document'),
    ('493423', 'information + physical object', 'principal office''s copy of a design and engineering document'),
    ('493424', 'information + physical object', 'purchasing office''s copy of a design and engineering document'),
    -- information + physical object + role
    ('493370', 'information + physical object + role', 'vendor schematic diagram'),
    -- information + role
    ('490592', 'information + role', 'vendor document'),
    ('970081', 'information + role', 'vendor data set'),
    ('970161', 'information + role', 'inspection and condition monitoring baseline'),
    -- occurrence + role
    ('190564', 'occurrence + role', 'chemical cleaning'),
    ('587946', 'occurrence + role', 'mechanical cleaning'),
    -- physical object + role
    ('40039', 'physical object + role', 'control room'),
    ('40040', 'physical object + role', 'corridor'),
    ('40050', 'physical object + role', 'elevator shaft'),
    ('40073', 'physical object + role', 'floor covering'),
    ('40083', 'physical object + role', 'garage (parking)'),
    ('40147', 'physical object + role', 'leasure area'),
    ('40158', 'physical object + role', 'roofing work'),
    ('40185', 'physical object + role', 'stairwell'),
    ('40218', 'physical object + role', 'wall covering'),
    ('40924', 'physical object + role', 'breakwater'),
    ('40957', 'physical object + role', 'rabbet section'),
    ('41078', 'physical object + role', 'cupboard'),
    ('41115', 'physical object + role', 'timber window/door panel section'),
    ('41179', 'physical object + role', 'gate lock'),
    ('41219', 'physical object + role', 'door handle'),
    ('41220', 'physical object + role', 'window handle'),
    ('41221', 'physical object + role', 'panic handle'),
    ('41222', 'physical object + role', 'timber-metal upper door sill'),
    ('41224', 'physical object + role', 'plastic upper door sill'),
    ('41225', 'physical object + role', 'aluminium upper door sill'),
    ('41226', 'physical object + role', 'timber-metal lower door sill'),
    ('41228', 'physical object + role', 'plastic lower door sill'),
    ('41229', 'physical object + role', 'aluminium lower door sill'),
    ('41230', 'physical object + role', 'timber-metal door stacking sill'),
    ('41232', 'physical object + role', 'plastic door stacking sill'),
    ('41233', 'physical object + role', 'aluminium door stacking sill'),
    ('41234', 'physical object + role', 'timber-metal door jamb'),
    ('41236', 'physical object + role', 'plastic door jamb'),
    ('41237', 'physical object + role', 'aluminium door jamb'),
    ('41251', 'physical object + role', 'timber-metal window jamb'),
    ('41253', 'physical object + role', 'plastic window jamb'),
    ('41254', 'physical object + role', 'aluminium window jamb'),
    ('41255', 'physical object + role', 'timber mounting frame section'),
    ('41467', 'physical object + role', 'timber strip'),
    ('41529', 'physical object + role', 'tile covering'),
    ('41539', 'physical object + role', 'plaster layer'),
    ('41586', 'physical object + role', 'steel plate upper door sill'),
    ('41597', 'physical object + role', 'hardcore'),
    ('41751', 'physical object + role', 'steel door jamb'),
    ('41753', 'physical object + role', 'steel lower door sill'),
    ('41755', 'physical object + role', 'steel upper door sill'),
    ('41757', 'physical object + role', 'steel window jamb'),
    ('41785', 'physical object + role', 'windowsill tile'),
    ('41786', 'physical object + role', 'dripstone'),
    ('41787', 'physical object + role', 'windowsill panel'),
    ('42021', 'physical object + role', 'skirting'),
    ('42095', 'physical object + role', 'chink sealing tape'),
    ('42096', 'physical object + role', 'chink sealing brush'),
    ('42131', 'physical object + role', 'handrail'),
    ('42155', 'physical object + role', 'inspection chamber'),
    ('42166', 'physical object + role', 'ventilation grid'),
    ('42202', 'physical object + role', 'gully'),
    ('42242', 'physical object + role', 'valve chamber'),
    ('42245', 'physical object + role', 'meter chamber'),
    ('42508', 'physical object + role', 'protection hose'),
    ('42570', 'physical object + role', 'signaller'),
    ('42596', 'physical object + role', 'marking post'),
    ('42630', 'physical object + role', 'thermal insulation layer'),
    ('42640', 'physical object + role', 'workbench'),
    ('42643', 'physical object + role', 'storage furniture'),
    ('42717', 'physical object + role', 'plasterboard sheeting'),
    ('42817', 'physical object + role', 'demineralisation system'),
    ('42818', 'physical object + role', 'air purifying system'),
    ('42822', 'physical object + role', 'water purifying system'),
    ('42945', 'physical object + role', 'covering section'),
    ('42946', 'physical object + role', 'mortar covering'),
    ('42947', 'physical object + role', 'brickwork covering'),
    ('42959', 'physical object + role', 'chimney cowl'),
    ('42964', 'physical object + role', 'chimney lining tube'),
    ('42988', 'physical object + role', 'vegatation covering'),
    ('43010', 'physical object + role', 'fire door'),
    ('43041', 'physical object + role', 'soil separation layer'),
    ('43088', 'physical object + role', 'paperwork'),
    ('43260', 'physical object + role', 'camping ground'),
    ('43271', 'physical object + role', 'parking area'),
    ('43292', 'physical object + role', 'transshipment area'),
    ('43369', 'physical object + role', 'pedestrian street'),
    ('43380', 'physical object + role', 'hangar'),
    ('43381', 'physical object + role', 'dock'),
    ('43398', 'physical object + role', 'satellite ground station'),
    ('43440', 'physical object + role', 'fishpond'),
    ('43441', 'physical object + role', 'storage shed'),
    ('43487', 'physical object + role', 'parliament building'),
    ('43502', 'physical object + role', 'auction hall (building)'),
    ('43503', 'physical object + role', 'safe'),
    ('43506', 'physical object + role', 'exchange room'),
    ('43507', 'physical object + role', 'auction hall'),
    ('43508', 'physical object + role', 'market hall'),
    ('43527', 'physical object + role', 'gallery'),
    ('43538', 'physical object + role', 'robing room'),
    ('43539', 'physical object + role', 'fitting room'),
    ('43543', 'physical object + role', 'fortification'),
    ('43548', 'physical object + role', 'fire hose tower'),
    ('43561', 'physical object + role', 'internment camp'),
    ('43562', 'physical object + role', 'prison'),
    ('43577', 'physical object + role', 'surgery'),
    ('43579', 'physical object + role', 'patients room'),
    ('43582', 'physical object + role', 'recovery room'),
    ('43583', 'physical object + role', 'awakening room'),
    ('43601', 'physical object + role', 'party hall'),
    ('43615', 'physical object + role', 'boathouse'),
    ('43628', 'physical object + role', 'gymnasium'),
    ('43632', 'physical object + role', 'lodging house'),
    ('43637', 'physical object + role', 'study'),
    ('43642', 'physical object + role', 'bathing room'),
    ('43646', 'physical object + role', 'ironing room'),
    ('43647', 'physical object + role', 'cooling room'),
    ('43651', 'physical object + role', 'milking parlour'),
    ('43669', 'physical object + role', 'sleeping room'),
    ('43671', 'physical object + role', 'dining room'),
    ('43672', 'physical object + role', 'hotel room'),
    ('43674', 'physical object + role', 'waiting room'),
    ('43675', 'physical object + role', 'lay out room'),
    ('43676', 'physical object + role', 'dark room'),
    ('43679', 'physical object + role', 'scullery'),
    ('43683', 'physical object + role', 'shower cubicle'),
    ('43685', 'physical object + role', 'shop-window'),
    ('43687', 'physical object + role', 'computer room'),
    ('43696', 'physical object + role', 'theater hall'),
    ('43697', 'physical object + role', 'dormitory'),
    ('43698', 'physical object + role', 'ward'),
    ('43699', 'physical object + role', 'interpreter room'),
    ('43734', 'physical object + role', 'parking garage'),
    ('43775', 'physical object + role', 'skylight'),
    ('43780', 'physical object + role', 'cove'),
    ('43807', 'physical object + role', 'garbage chute'),
    ('43852', 'physical object + role', 'central ventilation system'),
    ('43901', 'physical object + role', 'conference system'),
    ('43905', 'physical object + role', 'loudspeaker system'),
    ('43915', 'physical object + role', 'closed television circuit'),
    ('43918', 'physical object + role', 'projection screen'),
    ('43951', 'physical object + role', 'information panel'),
    ('43955', 'physical object + role', 'doorbell system'),
    ('43975', 'physical object + role', 'poster'),
    ('43976', 'physical object + role', 'illuminated advertisement'),
    ('43994', 'physical object + role', 'bath set'),
    ('43995', 'physical object + role', 'bidet set'),
    ('43996', 'physical object + role', 'toilet pan set'),
    ('43997', 'physical object + role', 'shower set'),
    ('43998', 'physical object + role', 'water tap system'),
    ('44000', 'physical object + role', 'fountain set'),
    ('44001', 'physical object + role', 'sink set'),
    ('44002', 'physical object + role', 'urinal set'),
    ('44004', 'physical object + role', 'washing system'),
    ('44005', 'physical object + role', 'wash basin set'),
    ('44010', 'physical object + role', 'mirror'),
    ('44068', 'physical object + role', 'flag'),
    ('44070', 'physical object + role', 'fountain system'),
    ('44071', 'physical object + role', 'fountain'),
    ('44076', 'physical object + role', 'flower box'),
    ('44087', 'physical object + role', 'bicycle covering'),
    ('44088', 'physical object + role', 'smokers covering'),
    ('44090', 'physical object + role', 'garden house'),
    ('44098', 'physical object + role', 'pergola'),
    ('44123', 'physical object + role', 'signalling system'),
    ('44128', 'physical object + role', 'lubricating pit'),
    ('44145', 'physical object + role', 'cattle grid'),
    ('44146', 'physical object + role', 'shopping centre'),
    ('44151', 'physical object + role', 'runway lights'),
    ('44195', 'physical object + role', 'groyne'),
    ('44216', 'physical object + role', 'auction complex'),
    ('44219', 'physical object + role', 'shoe-repair'),
    ('44236', 'physical object + role', 'stable'),
    ('44237', 'physical object + role', 'cowhouse'),
    ('44238', 'physical object + role', 'pigsty'),
    ('44239', 'physical object + role', 'fold'),
    ('44254', 'physical object + role', 'convent cell'),
    ('44298', 'physical object + role', 'dressing cubicle'),
    ('44437', 'physical object + role', 'advertising projection system'),
    ('44438', 'physical object + role', 'illuminated news trailer system'),
    ('44444', 'physical object + role', 'floor tile'),
    ('44445', 'physical object + role', 'wall tile'),
    ('44479', 'physical object + role', 'ventilation opening'),
    ('44507', 'physical object + role', 'refelective grid'),
    ('44558', 'physical object + role', 'construction screen'),
    ('44559', 'physical object + role', 'dust screen'),
    ('44562', 'physical object + role', 'avalange protection'),
    ('44608', 'physical object + role', 'moisture repellent covering'),
    ('44760', 'physical object + role', 'external insulation layer'),
    ('44852', 'physical object + role', 'joint filling'),
    ('44976', 'physical object + role', 'wall covering stone'),
    ('45098', 'physical object + role', 'mould'),
    ('45101', 'physical object + role', 'architrave'),
    ('45192', 'physical object + role', 'ministry'),
    ('45202', 'physical object + role', 'sports hall'),
    ('45206', 'physical object + role', 'church hall'),
    ('45207', 'physical object + role', 'church building'),
    ('45209', 'physical object + role', 'temple building'),
    ('45210', 'physical object + role', 'mosque building'),
    ('45211', 'physical object + role', 'synagogue building'),
    ('45213', 'physical object + role', 'lead through'),
    ('45218', 'physical object + role', 'pedestrian crossing'),
    ('45321', 'physical object + role', 'elevator machine room'),
    ('45326', 'physical object + role', 'canteen without shop'),
    ('45372', 'physical object + role', 'station'),
    ('45617', 'physical object + role', 'PVC drain pipe'),
    ('45622', 'physical object + role', 'treatment room'),
    ('70616', 'physical object + role', 'paging system'),
    ('70689', 'physical object + role', 'telephone system'),
    ('100063', 'physical object + role', 'external floating head cover'),
    ('131914', 'physical object + role', 'yoke sleeve'),
    ('132272', 'physical object + role', 'shell and tube intercooler and/or aftercooler of a centrifugal compressor system'),
    ('250403', 'physical object + role', 'electrical start system'),
    ('252330', 'physical object + role', 'power fuse'),
    ('340227', 'physical object + role', 'non-standard flange bolting'),
    ('340558', 'physical object + role', 'rivet tail end'),
    ('370230', 'physical object + role', 'fuel supply system'),
    ('370276', 'physical object + role', 'high pressure fuel gas distribution system'),
    ('370309', 'physical object + role', 'intercom system'),
    ('370566', 'physical object + role', 'topping-up compression system'),
    ('370576', 'physical object + role', 'tubing hanger system'),
    ('520669', 'physical object + role', 'rung'),
    ('520783', 'physical object + role', 'cover plate'),
    ('521147', 'physical object + role', 'mechanical equipment component'),
    ('588688', 'physical object + role', 'vertical sump pump'),
    ('610309', 'physical object + role', 'page connector symbol'),
    ('731087', 'physical object + role', 'laundry'),
    ('731088', 'physical object + role', 'kitchen'),
    ('821560', 'physical object + role', 'field mounted control valve with pneumatic positioner'),
    ('854776', 'physical object + role', 'TEMA type tube bundle'),
    ('855319', 'physical object + role', 'TEMA type corrosion loop'),
    ('855341', 'physical object + role', 'TEMA type surface under insulation'),
    ('990091', 'physical object + role', 'standardisation organization'),
    ('990155', 'physical object + role', 'legal party'),
    ('102001680', 'physical object + role', 'diameter at a gland or a seal of a shaft'),
    ('102002197', 'physical object + role', 'lub oil supply stream')
),
tax AS MATERIALIZED (
  SELECT DISTINCT lh_object_uid AS lh, rh_object_uid AS rh FROM facts
   WHERE rel_type_uid IN ('1146', '1726') AND lh_object_uid <> rh_object_uid
),
down(bit, uid) AS (
  SELECT bit, uid FROM roots
  UNION
  SELECT d.bit, t.lh FROM down d JOIN tax t ON t.rh = d.uid
),
reached AS MATERIALIZED (
  SELECT uid, bit_or(bit) AS mask FROM down GROUP BY uid
),
-- each root's bit, and the bits of the roots it is under
nesting AS MATERIALIZED (
  SELECT r.bit AS inner_bit, x.mask & ~r.bit AS outer_bits FROM roots r JOIN reached x ON x.uid = r.uid
),
reduced AS MATERIALIZED (
  SELECT x.uid,
         x.mask & ~coalesce((SELECT bit_or(n.outer_bits) FROM nesting n WHERE x.mask & n.inner_bit <> 0), 0) AS cats
    FROM reached x
),
breaches AS MATERIALIZED (
  SELECT uid, cats FROM reduced WHERE cats & (cats - 1) <> 0
),
entries AS MATERIALIZED (
  SELECT b.uid, (SELECT string_agg(cat, ' + ' ORDER BY cat) FROM roots WHERE b.cats & bit <> 0) AS cats
    FROM breaches b
   WHERE NOT EXISTS (SELECT 1 FROM facts t JOIN breaches p ON p.uid = t.rh_object_uid AND p.cats = b.cats
                      WHERE t.lh_object_uid = b.uid AND t.rel_type_uid IN ('1146', '1726'))
),
actual_nesting AS (
  SELECT r.uid AS inner_uid, o.uid AS outer_uid
    FROM roots r JOIN reached x ON x.uid = r.uid JOIN roots o ON o.uid <> r.uid AND x.mask & o.bit <> 0
),
method_kind AS (
  SELECT f.lh_object_uid AS uid FROM facts f
   WHERE f.rel_type_uid = '1146' AND f.rh_object_uid = '911621'
     AND f.lh_object_name = 'Relica method definition'
)
SELECT 'unlisted-entry-point' AS problem, e.uid,
       e.cats || ': ' || coalesce((SELECT f.lh_object_name FROM facts f
                                    WHERE f.lh_object_uid = e.uid AND f.rel_type_uid IN ('1146', '1726')
                                    ORDER BY length(f.fact_uid), f.fact_uid LIMIT 1), '') AS detail
  FROM entries e
 WHERE NOT EXISTS (SELECT 1 FROM accepted a WHERE a.uid = e.uid AND a.cats = e.cats)
UNION ALL
SELECT 'stale-accepted', a.uid, a.cats || ': ' || a.name
  FROM accepted a
 WHERE NOT EXISTS (SELECT 1 FROM entries e WHERE e.uid = a.uid AND e.cats = a.cats)
UNION ALL
SELECT 'root-nesting-changed', coalesce(x.inner_uid, a.inner_uid),
       CASE WHEN a.inner_uid IS NULL THEN 'no longer under ' ELSE 'now under ' END
       || coalesce(a.outer_uid, x.outer_uid)
  FROM expected_nesting x FULL JOIN actual_nesting a
    ON a.inner_uid = x.inner_uid AND a.outer_uid = x.outer_uid
 WHERE x.inner_uid IS NULL OR a.inner_uid IS NULL
UNION ALL
SELECT 'language-moved', l.uid, l.name || ' is no value of ' || l.kind
  FROM (VALUES ('910036'::text COLLATE "C", 'English', '910035'::text COLLATE "C"),
               ('910037', 'Dutch', '910035'), ('589211', 'international', '911678')) AS l(uid, name, kind)
 WHERE NOT EXISTS (SELECT 1 FROM facts f
                    WHERE f.lh_object_uid = l.uid AND f.rel_type_uid = '1726' AND f.rh_object_uid = l.kind)
UNION ALL
SELECT 'method-kind-not-information', '911621', 'no "Relica method definition" under method 911621'
 WHERE NOT EXISTS (SELECT 1 FROM method_kind)
UNION ALL
SELECT 'method-kind-not-information', m.uid,
       'reaches ' || coalesce((SELECT string_agg(cat, ' + ' ORDER BY cat) FROM roots r
                                WHERE coalesce(x.mask, 0) & r.bit <> 0), 'no root')
  FROM method_kind m LEFT JOIN reached x ON x.uid = m.uid
 WHERE coalesce(x.mask, 0) & 4 = 0 OR coalesce(x.mask, 0) & 3 <> 0
ORDER BY 1, 2;

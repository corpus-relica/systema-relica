import Redis from "ioredis";
import { Pool } from "pg";
import { DELETE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: changing a supertype or a classification in one run (#1262),
 * through fixture methods whose bodies are the ones `changeSupertype` and
 * `reclassify` ship with (migration 016): the new fact first, then the old
 * one deleted, then `endsGrounded`. What this pins is the platform under
 * that shape: the asserts, `definitionOr`/`carriedPartial`/`carriedFull`,
 * add-then-delete of a 1146 in one transaction, and the taxonomy caches
 * afterwards. Whether the real methods behave is a content check.
 *
 * The old-fact query is exact in EVERY slot (`=$self > =1146 > =$from`, block
 * form): a kind given as a UID otherwise matches its subtypes too, so
 * `poodle > 1146 > dog` would also find `mini > 1146 > poodle`, and the
 * deprecate loop would delete the subtype's own supertype fact.
 *
 * Fixture (all ⊂ physical object): fx_animal; fx_dog, fx_toy, fx_cat ⊂
 * fx_animal; fx_poodle ⊂ fx_dog ("that has curly fur"); fx_mini ⊂ fx_poodle;
 * a role fx_barker ⊂ role. The methods are mounted on fx_animal.
 */
describe("changing a supertype or classification — platform E2E (#1262)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let mine: number;
  let other: number;

  const PHYSICAL_OBJECT = 730044;
  const ROLE = 160170;
  const ASPECT = 790229;
  const ANYTHING = 730000;

  let animal: number;
  let dog: number;
  let toy: number;
  let cat: number;
  let barker: number;
  let priority: number;

  const CHANGE_SUPERTYPE = [
    "let $self = $entityUid.$entityName",
    "let $from = $fromUid.$fromName",
    "let $to = $toUid.$toName",
    "let [$oldFacts, $oldKinds] = query:",
    "  =$self > =1146 > =$from",
    "let $clause = definitionOr($definition?, $self, $from)",
    "assert: supertypeChangeValid($self, $from, $to)",
    "$self > 1146 > $to [definedAs=$clause]",
    "for_each $f, $k in $oldFacts, $oldKinds:",
    "  deprecate: $f",
    "assert: endsGrounded($self)",
    "return $self",
  ].join("\n");

  const RECLASSIFY = [
    "let $self = $entityUid.$entityName",
    "let $from = $fromKindUid.$fromKindName",
    "let $newKind = $newKindUid.$newKindName",
    "let [$oldFacts, $oldKinds] = query:",
    "  =$self > =1225 > =$from",
    "let $partial = carriedPartial($self, $from, $newKind)",
    "let $full = carriedFull($self, $from, $newKind)",
    "assert: classificationChangeValid($self, $from, $newKind)",
    "assert: kindMayBeInstantiated($newKind)",
    "assert: reclassificationValid($self, $newKind)",
    "let $newClassFact = $self > 1225 > $newKind [partialDefinition=$partial, fullDefinition=$full]",
    "for_each $f, $k in $oldFacts, $oldKinds:",
    "  deprecate: $f",
    "assert: endsGrounded($self)",
    "return $newClassFact",
  ].join("\n");

  // Deletes a supertype and adds nothing: only endsGrounded stands in the way.
  const UNGROUND = [
    "let $self = $entityUid.$entityName",
    "let $from = $fromUid.$fromName",
    "let [$oldFacts, $oldKinds] = query:",
    "  =$self > =1146 > =$from",
    "for_each $f, $k in $oldFacts, $oldKinds:",
    "  deprecate: $f",
    "assert: endsGrounded($self)",
    "return $self",
  ].join("\n");

  const kind = async (
    name: string,
    parentUid: number,
    extra: { collectionUid?: number; partial_definition?: string } = {},
  ) =>
    (
      await mintKind(s.factService, {
        name,
        parentUid,
        collectionUid: extra.collectionUid ?? mine,
        ...(extra.partial_definition
          ? { partial_definition: extra.partial_definition }
          : {}),
      })
    ).uid;

  /** As the owner of `mine` (their default), seeing both collections. */
  const invoke = (
    uid: number,
    method: string,
    params: Record<string, unknown>,
  ) => s.runtime.invoke(uid, method, params, [mine, other], mine, mine);

  const changeSupertype = (uid: number, params: Record<string, unknown>) =>
    invoke(uid, "fx_changeSupertype", params);

  const supertypeFacts = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT rh_object_uid, partial_definition, full_definition, collection_uid
           FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146
          ORDER BY fact_uid`,
        [uid],
      )
    ).rows.map((r) => ({
      to: Number(r.rh_object_uid),
      partial: r.partial_definition,
      full: r.full_definition,
      collection: Number(r.collection_uid),
    }));

  const classifications = async (uid: number) =>
    (
      await pgPool.query(
        `SELECT rh_object_uid, partial_definition, full_definition
           FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1225
          ORDER BY fact_uid`,
        [uid],
      )
    ).rows.map((r) => ({
      kind: Number(r.rh_object_uid),
      partial: r.partial_definition,
      full: r.full_definition,
    }));

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    [mine, other] = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
          ORDER BY collection_uid LIMIT 2`,
      )
    ).rows.map((r) => Number(r.collection_uid));

    animal = await kind("fx_animal", PHYSICAL_OBJECT);
    dog = await kind("fx_dog", animal);
    toy = await kind("fx_toy", animal);
    cat = await kind("fx_cat", animal);
    barker = await kind("fx_barker", ROLE);
    priority = await kind("fx_priority", ASPECT);

    const uid = { name: "fromUid", type: "uid", required: true };
    await defineFixtureMethod(s.author, {
      name: "fx_changeSupertype",
      kindUid: animal,
      isStatic: true,
      params: [
        uid,
        { name: "toUid", type: "uid", required: true },
        { name: "definition", type: "string", required: false },
      ],
      returns: [{ key: "self" }],
      dsl: CHANGE_SUPERTYPE,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_unground",
      kindUid: animal,
      isStatic: true,
      params: [uid],
      returns: [{ key: "self" }],
      dsl: UNGROUND,
    });
    await defineFixtureMethod(s.author, {
      name: "fx_reclassify",
      kindUid: animal,
      params: [
        { name: "fromKindUid", type: "uid", required: true },
        { name: "newKindUid", type: "uid", required: true },
      ],
      returns: [{ key: "newClassFact" }],
      dsl: RECLASSIFY,
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("changeSupertype", () => {
    it("moves a kind and its subtypes, carrying the definition", async () => {
      const poodle = await kind("fx_poodle", dog, {
        partial_definition: "that has curly fur",
      });
      const mini = await kind("fx_mini", poodle);

      await changeSupertype(poodle, { fromUid: dog, toUid: toy });

      expect(await supertypeFacts(poodle)).toEqual([
        {
          to: toy,
          partial: "that has curly fur",
          full: "is a fx_toy that has curly fur",
          collection: mine,
        },
      ]);
      const lineage = await s.cacheService.lineageOf(poodle);
      expect(lineage.slice(0, 3)).toEqual([poodle, toy, animal]);
      expect(lineage).not.toContain(dog);
      const miniLineage = await s.cacheService.lineageOf(mini);
      expect(miniLineage).toContain(toy);
      expect(miniLineage).not.toContain(dog);
      expect(await s.cacheService.allDescendantsOf(dog)).not.toContain(poodle);
      expect(await s.cacheService.allDescendantsOf(toy)).toEqual(
        expect.arrayContaining([poodle, mini]),
      );
    }, 30000);

    it("uses a given definition instead", async () => {
      const pug = await kind("fx_pug", dog, {
        partial_definition: "that snores",
      });

      await changeSupertype(pug, {
        fromUid: dog,
        toUid: toy,
        definition: "that is small",
      });

      expect((await supertypeFacts(pug))[0]).toMatchObject({
        partial: "that is small",
        full: "is a fx_toy that is small",
      });
    }, 30000);

    it("moves a kind up to an ancestor", async () => {
      const beagle = await kind("fx_beagle", dog);
      const pocket = await kind("fx_pocket", beagle);

      await changeSupertype(pocket, { fromUid: beagle, toUid: animal });

      expect((await supertypeFacts(pocket)).map((f) => f.to)).toEqual([animal]);
      expect((await s.cacheService.lineageOf(pocket)).slice(0, 2)).toEqual([
        pocket,
        animal,
      ]);
    }, 30000);

    it("replaces one supertype of a kind with two, keeping the other", async () => {
      const hybrid = await kind("fx_hybrid", dog);
      await insertFacts(s.factService, [
        {
          lh_object_uid: hybrid,
          rel_type_uid: 1146,
          rh_object_uid: toy,
          collection_uid: mine,
        },
      ]);

      await changeSupertype(hybrid, { fromUid: dog, toUid: cat });

      expect((await supertypeFacts(hybrid)).map((f) => f.to).sort()).toEqual(
        [toy, cat].sort(),
      );
      const lineage = await s.cacheService.lineageOf(hybrid);
      expect(lineage).toEqual(
        expect.arrayContaining([toy, cat, animal, ANYTHING]),
      );
      expect(lineage).not.toContain(dog);
    }, 30000);

    it("a dry run lists the new fact and the old one leaving, and changes nothing", async () => {
      const corgi = await kind("fx_corgi", dog, {
        partial_definition: "that herds",
      });

      const dry = await s.runtime.dryRunInvoke(
        corgi,
        "fx_changeSupertype",
        { fromUid: dog, toUid: toy },
        [mine, other],
        mine,
        mine,
      );

      expect(dry.wouldCreate).toEqual([
        expect.objectContaining({
          lh_object_uid: corgi,
          rel_type_uid: 1146,
          rh_object_uid: toy,
          partial_definition: "that herds",
        }),
      ]);
      expect(dry.wouldDelete).toEqual([
        expect.objectContaining({
          rh_object_uid: dog,
          partial_definition: "that herds",
        }),
      ]);
      expect((await supertypeFacts(corgi)).map((f) => f.to)).toEqual([dog]);
      expect(await s.cacheService.lineageOf(corgi)).toContain(dog);
    }, 30000);

    it("refuses a cycle or a change of category, writing nothing", async () => {
      const spaniel = await kind("fx_spaniel", dog);
      const cocker = await kind("fx_cocker", spaniel);

      await expect(
        changeSupertype(spaniel, { fromUid: dog, toUid: cocker }),
      ).rejects.toThrow(/that would be a cycle/);
      await expect(
        changeSupertype(spaniel, { fromUid: dog, toUid: barker }),
      ).rejects.toThrow(/a kind keeps its category/);
      expect((await supertypeFacts(spaniel)).map((f) => f.to)).toEqual([dog]);
    }, 30000);

    it("rolls the new fact back when the old one can't be deleted", async () => {
      // Defined in a collection the caller sees but doesn't own.
      const husky = await kind("fx_husky", dog, { collectionUid: other });

      await expect(
        changeSupertype(husky, { fromUid: dog, toUid: toy }),
      ).rejects.toThrow(DELETE_DENIED_MESSAGE);

      expect(await supertypeFacts(husky)).toEqual([
        expect.objectContaining({ to: dog, collection: other }),
      ]);
    }, 30000);

    it("endsGrounded refuses a kind left without a supertype, rolling back", async () => {
      const stray = await kind("fx_stray", dog);

      await expect(
        invoke(stray, "fx_unground", { fromUid: dog }),
      ).rejects.toThrow(/would be left with no supertype or classification/);

      expect((await supertypeFacts(stray)).map((f) => f.to)).toEqual([dog]);
      expect(await s.cacheService.lineageOf(stray)).toContain(ANYTHING);
    }, 30000);
  });

  describe("a thing in no category (#1262)", () => {
    // fx_upper sits directly under "anything", like an upper-ontology kind:
    // its lineage reaches no quintessential root. Methods mounted on it (or
    // on "anything") must still dispatch to it, its subtypes and their
    // individuals.
    let upper: number;

    beforeAll(async () => {
      upper = await kind("fx_upper", ANYTHING);
      // A kind is sent its kind-side methods, an individual its
      // individual-side ones (#1304): one of each.
      await defineFixtureMethod(s.author, {
        name: "fx_whoAmI",
        kindUid: upper,
        isStatic: true,
        returns: [{ key: "self" }],
        dsl: "let $self = $entityUid.$entityName\nreturn $self",
      });
      await defineFixtureMethod(s.author, {
        name: "fx_whoIsIt",
        kindUid: upper,
        returns: [{ key: "self" }],
        dsl: "let $self = $entityUid.$entityName\nreturn $self",
      });
      await defineFixtureMethod(s.author, {
        name: "fx_changeSupertypeUp",
        kindUid: upper,
        isStatic: true,
        params: [
          { name: "fromUid", type: "uid", required: true },
          { name: "toUid", type: "uid", required: true },
        ],
        returns: [{ key: "self" }],
        dsl: CHANGE_SUPERTYPE,
      });
      await defineFixtureMethod(s.author, {
        name: "fx_reclassifyUp",
        kindUid: upper,
        params: [
          { name: "fromKindUid", type: "uid", required: true },
          { name: "newKindUid", type: "uid", required: true },
        ],
        returns: [{ key: "newClassFact" }],
        dsl: RECLASSIFY,
      });
    }, 30000);

    it("dispatches to a kind and an individual in no category", async () => {
      const gadget = await kind("fx_gadget", upper);
      const thing = (
        await mintIndividual(s.factService, {
          name: "fx a gadget",
          kindUid: gadget,
          collectionUid: mine,
        })
      ).uid;

      const onKind: any = await invoke(gadget, "fx_whoAmI", {});
      const onThing: any = await invoke(thing, "fx_whoIsIt", {});

      expect(Number(onKind.raw.returnMap.self)).toBe(gadget);
      expect(Number(onThing.raw.returnMap.self)).toBe(thing);
    }, 30000);

    it("lets a kind move out of no category into a real one", async () => {
      const widget = await kind("fx_widget", upper);

      await invoke(widget, "fx_changeSupertypeUp", {
        fromUid: upper,
        toUid: animal,
      });

      expect((await supertypeFacts(widget)).map((f) => f.to)).toEqual([animal]);
      expect(await s.cacheService.lineageOf(widget)).toContain(PHYSICAL_OBJECT);
    }, 30000);

    it("lets an individual move out of no category into a real kind (#1338)", async () => {
      const gizmo = await kind("fx_gizmo", upper);
      const thing = (
        await mintIndividual(s.factService, {
          name: "fx a gizmo",
          kindUid: gizmo,
          collectionUid: mine,
        })
      ).uid;

      await invoke(thing, "fx_reclassifyUp", {
        fromKindUid: gizmo,
        newKindUid: dog,
      });

      expect((await classifications(thing)).map((c) => c.kind)).toEqual([dog]);
    }, 30000);
  });

  describe("reclassify", () => {
    const individual = async (
      name: string,
      kindUid: number,
      description = "",
    ) =>
      (
        await mintIndividual(s.factService, {
          name,
          kindUid,
          collectionUid: mine,
          ...(description
            ? { partial_definition: description, full_definition: description }
            : {}),
        })
      ).uid;

    it("adds the new classification, removes the old, and carries the description", async () => {
      const fido = await individual("fx Fido", dog, "the neighbour's dog");

      await invoke(fido, "fx_reclassify", {
        fromKindUid: dog,
        newKindUid: toy,
      });

      expect(await classifications(fido)).toEqual([
        {
          kind: toy,
          partial: "the neighbour's dog",
          full: "the neighbour's dog",
        },
      ]);
    }, 30000);

    it("replaces only the named classification", async () => {
      const rex = await individual("fx Rex", dog);
      await insertFacts(s.factService, [
        {
          lh_object_uid: rex,
          rel_type_uid: 1225,
          rh_object_uid: cat,
          collection_uid: mine,
        },
      ]);

      await invoke(rex, "fx_reclassify", { fromKindUid: dog, newKindUid: toy });

      expect((await classifications(rex)).map((c) => c.kind).sort()).toEqual(
        [cat, toy].sort(),
      );
    }, 30000);

    it("leaves a classification under a subtype of the old kind alone", async () => {
      // Without `=$from`, `max > 1225 > dog` would also match the beagle one.
      const beagle = await kind("fx_beagle2", dog);
      const max = await individual("fx Max", dog);
      await insertFacts(s.factService, [
        {
          lh_object_uid: max,
          rel_type_uid: 1225,
          rh_object_uid: beagle,
          collection_uid: mine,
        },
      ]);

      await invoke(max, "fx_reclassify", { fromKindUid: dog, newKindUid: toy });

      expect((await classifications(max)).map((c) => c.kind).sort()).toEqual(
        [beagle, toy].sort(),
      );
    }, 30000);

    it("refuses another category, or a kind it isn't classified as, writing nothing", async () => {
      const spot = await individual("fx Spot", dog);

      await expect(
        invoke(spot, "fx_reclassify", { fromKindUid: dog, newKindUid: barker }),
      ).rejects.toThrow(/is a role: an individual keeps its category/);
      // #1338: an aspect would belong to nothing
      await expect(
        invoke(spot, "fx_reclassify", {
          fromKindUid: dog,
          newKindUid: priority,
        }),
      ).rejects.toThrow(/is an aspect: an individual keeps its category/);
      await expect(
        invoke(spot, "fx_reclassify", { fromKindUid: cat, newKindUid: toy }),
      ).rejects.toThrow(/isn't classified as "fx_cat"/);
      expect((await classifications(spot)).map((c) => c.kind)).toEqual([dog]);
    }, 30000);
  });
});

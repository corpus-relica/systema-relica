import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
  pickCollection,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";
import { Uid } from "@relica/types";

/**
 * Block shapes and placements — content check (#1395)
 *
 * Migration 035's methods, on physical object individuals (2069 on 730044),
 * write Gellish Part 8's 3D layout:
 *   - setBlockShape(length, width, height, unitUid): `thing > 1727 > shape`
 *     (550256, `> 5020 >` block shape 550810), `block > 5714 > shape` (solid
 *     block 911239), `block > 4962 >` length/width/height, `block > 1876 >
 *     space` (3D property space 5382, `> 5716 >` the x/y/z distances [unit]);
 *   - defineCoordinateSystem(unitUid): the same with a geometric model
 *     (911478) and no block, for an assembly;
 *   - placeIn(referenceUid, x, y, z, rx, ry, rz): a positioning (5718) of
 *     this thing's space (5825) in the reference's (5722), with a
 *     displacement (553729) and 3D rotation angles (553790) as its 4962/5841
 *     parameters, each `> 2044 >` a triple of real numbers (920263; 5025
 *     refuses them on Gellish 2020, #21);
 *   - unplace(referenceUid): deletes that placement.
 * Every invoke runs Submit's check (the real ValidationService), so each
 * write here also passes it.
 *
 * Content check (#1056): runs the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist content:check`).
 * It installs nothing. A failure is a finding about dev content.
 */
describe("Block shapes and placements — content check (#1395)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: Uid;
  let visible: Uid[];

  const PHYSICAL_OBJECT = "730044";
  const SHAPE = "550256";
  const BLOCK_SHAPE = "550810";
  const SOLID_BLOCK = "911239";
  const GEOMETRIC_MODEL = "911478";
  const PROPERTY_SPACE_3D = "5382";
  const AXES = ["551212", "551213", "551214"];
  const LENGTH = "551353";
  const RATIONAL_NUMBER = "920008";
  const TRIPLE = "920263";
  const POSITIONING = "5718";
  const DISPLACEMENT = "553729";
  const ROTATION_ANGLES = "553790";
  const INCH = "570411";
  const MM = "570423";
  const DEGREE = "570383";
  const ORIGIN = "928294"; // the library's "0, 0, 0"
  const QUARTER_TURN = "928302"; // the library's "90, 0, 0"

  const REQUIRED_METHODS = [
    "setBlockShape",
    "defineCoordinateSystem",
    "placeIn",
    "unplace",
  ];

  const suffix = `bs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  let room: Uid; // a kind of physical object
  let apartment: Uid;
  let livingRoom: Uid;
  let closet: Uid;
  let door: Uid;

  const individual = async (name: string) =>
    (
      await mintIndividual(s.factService, {
        name: named(name),
        kindUid: room,
        collectionUid,
      })
    ).uid;

  const invoke = (
    target: Uid,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> =>
    s.runtime.invoke(
      target,
      method,
      params,
      visible,
      collectionUid,
      collectionUid,
    );

  /** The method's return values as UIDs (the harness answers passthrough). */
  const values = (result: any): Record<string, any> =>
    result.raw.returnMap ?? {};

  const facts = async (lh: Uid, rel: Uid) =>
    (
      await pgPool.query(
        `SELECT fact_uid, rh_object_uid, rh_object_name, uom_uid FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = $2 ORDER BY length(fact_uid), fact_uid`,
        [lh, rel],
      )
    ).rows.map((r) => ({
      factUid: r.fact_uid,
      rh: r.rh_object_uid,
      rhName: String(r.rh_object_name),
      uom: r.uom_uid == null ? null : r.uom_uid,
    }));

  const rhsOf = async (lh: Uid, rel: Uid) =>
    (await facts(lh, rel)).map((f) => f.rh);

  const valuesNamed = async (name: string, kind: Uid) =>
    (
      await pgPool.query(
        `SELECT lh_object_uid FROM facts
          WHERE rel_type_uid = '1726' AND rh_object_uid = $1 AND lh_object_name = $2`,
        [kind, name],
      )
    ).rows.map((r) => r.lh_object_uid);

  const sizes = (
    length: string,
    width: string,
    height: string,
    unit = INCH,
  ) => ({
    length,
    width,
    height,
    unitUid: unit,
  });
  const at = (
    referenceUid: Uid,
    [x, y, z]: string[],
    [rx, ry, rz]: string[] = ["0", "0", "0"],
  ) => ({ referenceUid, x, y, z, rx, ry, rz });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const name of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(PHYSICAL_OBJECT, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${PHYSICAL_OBJECT} in the database checked`,
        );
      }
    }

    collectionUid = await pickCollection(pgPool);
    visible = [
      ...(await s.entityRetrieval.getPublicCollectionUids()),
      collectionUid,
    ];

    room = (
      await mintKind(s.factService, {
        name: named("room"),
        parentUid: PHYSICAL_OBJECT,
        collectionUid,
      })
    ).uid;
    apartment = await individual("apartment");
    livingRoom = await individual("living room");
    closet = await individual("closet");
    door = await individual("door");
  }, 60000);

  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("setBlockShape", () => {
    let first: Record<string, Uid>;

    it("writes the Part 8 block model, which Submit's check accepts", async () => {
      const dry = await s.runtime.dryRunInvoke(
        livingRoom,
        "setBlockShape",
        sizes("148.3750", "120", "96"),
        [collectionUid],
        collectionUid,
        collectionUid,
      );
      expect(dry.validation).toMatchObject({ valid: true });

      first = values(
        await invoke(
          livingRoom,
          "setBlockShape",
          sizes("148.3750", "120", "96"),
        ),
      ) as Record<string, Uid>;
      const { shape, correlation, coordinateSystem, length } = first;

      expect(await rhsOf(livingRoom, "1727")).toEqual(
        expect.arrayContaining([shape, length, first.width, first.height]),
      );
      expect(await rhsOf(shape, "1225")).toEqual([SHAPE]);
      expect(await rhsOf(shape, "5020")).toEqual([BLOCK_SHAPE]);
      expect(await rhsOf(correlation, "1225")).toEqual([SOLID_BLOCK]);
      expect(await rhsOf(correlation, "5714")).toEqual([shape]);
      expect(await rhsOf(correlation, "1876")).toEqual([coordinateSystem]);
      expect((await rhsOf(correlation, "4962")).sort()).toEqual(
        [length, first.width, first.height].sort(),
      );
      expect(await rhsOf(coordinateSystem, "1225")).toEqual([
        PROPERTY_SPACE_3D,
      ]);
      const axes = await facts(coordinateSystem, "5716");
      expect(axes.map((f) => f.rh)).toEqual(AXES);
      expect(axes.map((f) => f.uom)).toEqual([INCH, INCH, INCH]);
      expect(await rhsOf(length, "1225")).toEqual([LENGTH]);

      const measure = await facts(length, "5025");
      expect(measure).toHaveLength(1);
      expect(measure[0]).toMatchObject({ rhName: "148.375", uom: INCH });
      expect(await rhsOf(measure[0].rh, "1726")).toEqual([RATIONAL_NUMBER]);
    }, 60000);

    it("called again keeps the shape, block and coordinate system and replaces the numbers", async () => {
      const again = values(
        await invoke(livingRoom, "setBlockShape", sizes("150", "120", "96")),
      );
      expect(again).toEqual(first);
      const measure = await facts(first.length, "5025");
      expect(measure).toHaveLength(1);
      expect(measure[0].rhName).toBe("150");
    }, 60000);

    it("refuses another unit, writing nothing", async () => {
      await expect(
        invoke(livingRoom, "setBlockShape", sizes("4", "3", "2", MM)),
      ).rejects.toThrow(/is measured in in; a shape in .* would mix units/);
      expect((await facts(first.length, "5025"))[0].rhName).toBe("150");
    }, 60000);

    it("writes a number one way, so 148.3750 and 148.375 are one value", async () => {
      const [value] = await valuesNamed("148.375", RATIONAL_NUMBER);
      const closetShape = values(
        await invoke(closet, "setBlockShape", sizes("148.375", "30", "80")),
      );
      expect((await facts(closetShape.length, "5025"))[0].rh).toBe(value);
    }, 60000);

    it("gives equal sides one new value, classified once", async () => {
      const square = values(
        await invoke(
          door,
          "setBlockShape",
          sizes("31.987654", "31.987654", "80"),
        ),
      );
      const [length] = await facts(square.length, "5025");
      const [width] = await facts(square.width, "5025");
      expect(length.rh).toBe(width.rh);
      expect(await valuesNamed("31.987654", RATIONAL_NUMBER)).toEqual([
        length.rh,
      ]);
    }, 60000);

    it("in a script, two steps sharing a new number make one value", async () => {
      const shelf = await individual("shelf");
      const hook = await individual("hook");
      const run = await s.runtime.dryRunScript(
        [
          {
            target: shelf,
            method: "setBlockShape",
            args: sizes("32.876543", "1", "1"),
          },
          {
            target: hook,
            method: "setBlockShape",
            args: sizes("32.876543", "2", "2"),
          },
        ],
        [collectionUid],
        collectionUid,
        collectionUid,
      );
      expect(run.ok).toBe(true);
      const made = run.wouldCreate.filter(
        (f: any) =>
          f.rel_type_uid === "1726" && f.lh_object_name === "32.876543",
      );
      expect(made).toHaveLength(1);
      expect(run.validation).toMatchObject({ valid: true });
    }, 60000);
  });

  describe("defineCoordinateSystem", () => {
    let model: Record<string, Uid>;

    it("gives an assembly a geometric model in a coordinate system, with no block", async () => {
      model = values(
        await invoke(apartment, "defineCoordinateSystem", { unitUid: INCH }),
      ) as Record<string, Uid>;
      expect(await rhsOf(model.correlation, "1225")).toEqual([GEOMETRIC_MODEL]);
      expect(await rhsOf(model.correlation, "5714")).toEqual([model.shape]);
      expect(await rhsOf(model.correlation, "1876")).toEqual([
        model.coordinateSystem,
      ]);
      expect(await rhsOf(model.shape, "5020")).toEqual([]);
    }, 60000);

    it("called again answers the same, writing nothing", async () => {
      const result = await invoke(apartment, "defineCoordinateSystem", {
        unitUid: INCH,
      });
      expect(values(result)).toEqual(model);
      expect(result.raw.createdFacts ?? []).toEqual([]);
    }, 60000);

    it("leaves block shapes to the assembly's parts", async () => {
      await expect(
        invoke(apartment, "setBlockShape", sizes("1", "1", "1")),
      ).rejects.toThrow(/is an assembly: its shape is modelled by/);
    }, 60000);
  });

  describe("placeIn and unplace", () => {
    it("places the living room in the apartment, reusing the library's 0, 0, 0", async () => {
      const placed = values(
        await invoke(livingRoom, "placeIn", at(apartment, ["0", "0", "0"])),
      );
      expect(await rhsOf(placed.placement, "1225")).toEqual([POSITIONING]);
      const apartmentSpace = values(
        await invoke(apartment, "defineCoordinateSystem", { unitUid: INCH }),
      ).coordinateSystem;
      expect(await rhsOf(placed.placement, "5722")).toEqual([apartmentSpace]);
      expect(await rhsOf(placed.placement, "4962")).toEqual([
        placed.displacement,
      ]);
      expect(await rhsOf(placed.placement, "5841")).toEqual([
        placed.orientation,
      ]);
      expect(await rhsOf(placed.displacement, "1225")).toEqual([DISPLACEMENT]);
      expect(await rhsOf(placed.orientation, "1225")).toEqual([
        ROTATION_ANGLES,
      ]);
      expect(await facts(placed.displacement, "2044")).toEqual([
        expect.objectContaining({ rh: ORIGIN, uom: INCH }),
      ]);
      expect(await facts(placed.orientation, "2044")).toEqual([
        expect.objectContaining({ rh: ORIGIN, uom: DEGREE }),
      ]);
    }, 60000);

    it("called again for the pair replaces the values; -90 is 270", async () => {
      const first = values(
        await invoke(
          door,
          "placeIn",
          at(livingRoom, ["10", "20.50", "0"], ["-90", "0", "0"]),
        ),
      );
      expect((await facts(first.displacement, "2044"))[0].rhName).toBe(
        "10, 20.5, 0",
      );
      const [turned] = await facts(first.orientation, "2044");
      expect(turned.rhName).toBe("270, 0, 0");
      expect(await rhsOf(turned.rh, "1726")).toEqual([TRIPLE]);

      const again = values(
        await invoke(
          door,
          "placeIn",
          at(livingRoom, ["12", "20.5", "0"], ["90", "0", "0"]),
        ),
      );
      expect(again).toEqual(first);
      expect(await facts(first.displacement, "2044")).toEqual([
        expect.objectContaining({ rhName: "12, 20.5, 0" }),
      ]);
      expect(await facts(first.orientation, "2044")).toEqual([
        expect.objectContaining({ rh: QUARTER_TURN }),
      ]);

      const closetPlaced = values(
        await invoke(
          closet,
          "placeIn",
          at(livingRoom, ["0", "0", "0"], ["270", "0", "0"]),
        ),
      );
      expect((await facts(closetPlaced.orientation, "2044"))[0].rh).toBe(
        turned.rh,
      );
    }, 60000);

    it("refuses a thing with no coordinate system, and placing a thing in itself", async () => {
      const bare = await individual("bare wall");
      await expect(
        invoke(bare, "placeIn", at(livingRoom, ["0", "0", "0"])),
      ).rejects.toThrow(
        /has no coordinate system: give it one with setBlockShape/,
      );
      await expect(
        invoke(livingRoom, "placeIn", at(livingRoom, ["0", "0", "0"])),
      ).rejects.toThrow(/can't be placed in itself/);
    }, 60000);

    it("unplace deletes the placement and keeps the values; again it answers removed: []", async () => {
      const placed = values(
        await invoke(
          door,
          "placeIn",
          at(livingRoom, ["12", "20.5", "0"], ["90", "0", "0"]),
        ),
      );
      const [offset] = await facts(placed.displacement, "2044");

      const result = await invoke(door, "unplace", {
        referenceUid: livingRoom,
      });
      const resolved: any = await s.resolution.resolve(result.raw, [
        collectionUid,
      ]);
      expect(resolved.returnMap?.removed).toHaveLength(9);
      for (const thing of [
        placed.placement,
        placed.displacement,
        placed.orientation,
      ]) {
        const left = await pgPool.query(
          `SELECT 1 FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
          [thing],
        );
        expect(left.rowCount).toBe(0);
      }
      expect(await rhsOf(offset.rh, "1726")).toEqual([TRIPLE]);

      const nothing = await invoke(door, "unplace", {
        referenceUid: livingRoom,
      });
      expect(values(nothing).removed).toEqual([]);
    }, 60000);
  });
});

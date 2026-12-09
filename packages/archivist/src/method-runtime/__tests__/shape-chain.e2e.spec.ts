import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  pickCollection,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";
import {
  ASSERT_VALIDATORS,
  BINDING_FUNCTIONS,
} from "../native/native-registry";
import type { MethodContext } from "../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * Platform: the Part 8 shape-chain reads (#1395) against Postgres.
 *
 * A fixture room carries the chain setBlockShape writes (`room > 1727 >
 * shape`, `block > 5714 > shape`, `block > 1876 > space`, `space > 5716 >
 * axis [in]`); a closet has no shape. The binding functions and asserts are
 * called directly, and through two `fx_` methods to show they work from a
 * method body. Whether setBlockShape and placeIn write the chain is a content
 * check (`content-checks/block-shape-placement.content.spec.ts`).
 */
describe("shape-chain reads — platform E2E (#1395)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: Uid;
  let ctx: MethodContext;

  const PHYSICAL_OBJECT_UID = "730044";
  const SHAPE = "550256";
  const BLOCK_SHAPE = "550810";
  const SOLID_BLOCK = "911239";
  const PROPERTY_SPACE_3D = "5382";
  const DISTANCE_X = "551212";
  const INCH = "570411";
  const MM = "570423";

  let room: Uid;
  let space: Uid;
  let closet: Uid;

  const invoke = (
    entityUid: Uid,
    method: string,
    params: Record<string, unknown> = {},
  ) =>
    s.runtime.invoke(
      entityUid,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    collectionUid = await pickCollection(pgPool);
    ctx = {
      graphService: s.graphService,
      visibleCollections: [collectionUid],
    } as unknown as MethodContext;

    const roomKind = await mintFixtureKind(s.factService, {
      name: "fx_Room",
      parentUid: PHYSICAL_OBJECT_UID,
      collectionUid,
    });
    const fact = (
      lh: Uid,
      lhName: string,
      rel: Uid,
      rh: Uid,
      extra: Record<string, unknown> = {},
    ) => ({
      lh_object_uid: lh,
      lh_object_name: lhName,
      rel_type_uid: rel,
      rh_object_uid: rh,
      collection_uid: collectionUid,
      ...extra,
    });
    const rows = await insertFacts(s.factService, [
      fact("1", "fx_living room", "1225", roomKind),
      fact("2", "fx_living room - shape", "1225", SHAPE),
      fact("1", "fx_living room", "1727", "2"),
      fact("2", "fx_living room - shape", "5020", BLOCK_SHAPE),
      fact("3", "fx_living room - solid block", "1225", SOLID_BLOCK),
      fact("3", "fx_living room - solid block", "5714", "2"),
      fact(
        "4",
        "fx_living room - coordinate system",
        "1225",
        PROPERTY_SPACE_3D,
      ),
      fact("3", "fx_living room - solid block", "1876", "4"),
      fact("4", "fx_living room - coordinate system", "5716", DISTANCE_X, {
        uom_uid: INCH,
        uom_name: "in",
      }),
      fact("5", "fx_closet", "1225", roomKind),
    ]);
    room = rows[0].lh_object_uid;
    space = rows[6].lh_object_uid;
    closet = rows[9].lh_object_uid;

    await defineFixtureMethod(s.author, {
      name: "fx_whereIs",
      kindUid: roomKind,
      returns: [{ key: "space" }],
      dsl: [
        "let $space = coordinateSystemOf($entityUid)",
        "let $unit = unitOfSpace($space)",
        "return $space",
      ].join("\n"),
    });
    await defineFixtureMethod(s.author, {
      name: "fx_inUnit",
      kindUid: roomKind,
      params: [{ name: "unitUid", type: "uid", required: true }],
      returns: [{ key: "self" }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $unitRef = $unitUid.$unitName",
        "assert: unitMatches($self, $unitRef)",
        "return $self",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("finds the room's coordinate system and its unit", async () => {
    expect(await BINDING_FUNCTIONS.coordinateSystemOf([room], ctx)).toEqual({
      uid: space,
      name: "fx_living room - coordinate system",
    });
    expect(await BINDING_FUNCTIONS.unitOfSpace([space], ctx)).toEqual({
      uid: INCH,
      name: "in",
    });
  }, 20000);

  it("finds nothing for a thing with no shape, and refuses where one is needed", async () => {
    expect(await BINDING_FUNCTIONS.findCoordinateSystem([closet], ctx)).toBe(
      null,
    );
    await expect(
      BINDING_FUNCTIONS.coordinateSystemOf([closet], ctx),
    ).rejects.toThrow(
      `"fx_closet" (${closet}) has no coordinate system: give it one with setBlockShape or defineCoordinateSystem first`,
    );
  }, 20000);

  it("sees nothing outside the caller's collections", async () => {
    // A collection that isn't there
    const elsewhere = {
      ...ctx,
      visibleCollections: ["999999999999999"],
    } as MethodContext;
    expect(
      await BINDING_FUNCTIONS.findCoordinateSystem([room], elsewhere),
    ).toBe(null);
  }, 20000);

  it("checks the room's unit, and lets it take a block shape", async () => {
    expect(await ASSERT_VALIDATORS.unitMatches(ctx, [room, INCH])).toEqual({
      valid: true,
    });
    expect((await ASSERT_VALIDATORS.unitMatches(ctx, [room, MM])).valid).toBe(
      false,
    );
    expect(await ASSERT_VALIDATORS.mayTakeBlockShape(ctx, [room])).toEqual({
      valid: true,
    });
    expect(await ASSERT_VALIDATORS.notOwnSpace(ctx, [room, closet])).toEqual({
      valid: true,
    });
    expect((await ASSERT_VALIDATORS.notOwnSpace(ctx, [room, room])).valid).toBe(
      false,
    );
  }, 20000);

  it("works from a method body: a binding function's thing is returned", async () => {
    const result = await invoke(room, "fx_whereIs");
    expect(result.raw.returnMap?.space).toBe(space);
  }, 20000);

  it("a body refuses with the function's message", async () => {
    await expect(invoke(closet, "fx_whereIs")).rejects.toThrow(
      "has no coordinate system",
    );
    await expect(invoke(room, "fx_inUnit", { unitUid: MM })).rejects.toThrow(
      `"fx_living room" (${room}) is measured in in; a shape in`,
    );
    await invoke(room, "fx_inUnit", { unitUid: INCH });
  }, 20000);
});

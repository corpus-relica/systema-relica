import { ASSERT_VALIDATORS, BINDING_FUNCTIONS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1395: the Part 8 shape chain (`thing > 1727 > shape`, `model > 5714 >
 * shape`, `model > 1876 > space`, `space > 5716 > axis [unit]`) read by the
 * binding functions and asserts of setBlockShape, defineCoordinateSystem,
 * placeIn and unplace. The queries are answered from the small tables below.
 */

const SOLID_BLOCK = "911239";
const GEOMETRIC_MODEL = "911478";
const BLOCK_SHAPE = "550810";
const INCH = "570411";
const MM = "570001";
const CYLINDER_SHAPE = "777";

const ROOM = "100"; // a block: shape 101, solid block 102, space 103 in inches
const APT = "200"; // an assembly: shape 201, geometric model 202, space 203
const BARE = "300"; // no shape
const TWO = "400"; // two shapes
const LONE = "500"; // a block shape, not modelled yet
const ROUND = "600"; // a cylinder shape, not modelled
const SHARED = "700"; // its model's space is the room's
const UNITLESS = "800"; // space 803 with no unit on its axes

const SHAPES: Record<Uid, Uid[]> = {
  [ROOM]: ["101"],
  [APT]: ["201"],
  [TWO]: ["401", "402"],
  [LONE]: ["501"],
  [ROUND]: ["601"],
  [SHARED]: ["701"],
  [UNITLESS]: ["801"],
};
const MODELS: Record<Uid, Uid[]> = {
  "101": ["102"],
  "201": ["202"],
  "701": ["702"],
  "801": ["802"],
};
const MODEL_KINDS: Record<Uid, Uid[]> = {
  "102": [SOLID_BLOCK],
  "202": [GEOMETRIC_MODEL],
  "702": [SOLID_BLOCK],
  "802": [SOLID_BLOCK],
};
const SPACES: Record<Uid, { uid: Uid; name: string }[]> = {
  "102": [{ uid: "103", name: "living room - coordinate system" }],
  "202": [{ uid: "203", name: "Apt 302 - coordinate system" }],
  "702": [{ uid: "103", name: "living room - coordinate system" }],
  "802": [{ uid: "803", name: "hall - coordinate system" }],
};
const UNITS: Record<Uid, { uid: Uid; name: string }[]> = {
  "103": [{ uid: INCH, name: "in" }],
  "203": [{ uid: INCH, name: "in" }],
};
const QUALITIES: Record<Uid, Uid[]> = {
  "101": [BLOCK_SHAPE],
  "501": [BLOCK_SHAPE],
  "601": [CYLINDER_SHAPE],
};
const NAMES: Record<Uid, string> = {
  [ROOM]: "living room",
  [APT]: "Apt 302",
  [BARE]: "closet",
  [TWO]: "hall",
  [ROUND]: "column",
  "202": "Apt 302 - geometric model",
  "803": "hall - coordinate system",
  [MM]: "mm",
  [CYLINDER_SHAPE]: "cylinder shape",
};

function makeCtx(visibleCollections: Uid[] = ["1000"]) {
  const execQuery = jest.fn(async (sql: string, params: unknown[]) => {
    const uid = params[0] as Uid;
    const uids = (list: Uid[] | undefined) =>
      (list ?? []).map((u) => ({ uid: u }));
    if (sql.includes("rel_type_uid = '1727'")) return uids(SHAPES[uid]);
    if (sql.includes("rel_type_uid = '5714'")) return uids(MODELS[uid]);
    if (sql.includes("rel_type_uid = '1876'")) return SPACES[uid] ?? [];
    if (sql.includes("rel_type_uid = '5716'")) return UNITS[uid] ?? [];
    if (sql.includes("rel_type_uid = '5020'")) return uids(QUALITIES[uid]);
    if (sql.includes("SELECT lh_object_name")) {
      return NAMES[uid] ? [{ lh_object_name: NAMES[uid] }] : [];
    }
    if (sql.includes("rel_type_uid = '1225'")) return uids(MODEL_KINDS[uid]);
    throw new Error(`unexpected query: ${sql}`);
  });
  const ctx = {
    graphService: { execQuery },
    visibleCollections,
  } as unknown as MethodContext;
  return { ctx, execQuery };
}

describe("coordinateSystemOf (#1395)", () => {
  const coordinateSystemOf = BINDING_FUNCTIONS.coordinateSystemOf;

  it("follows the shape to its model's coordinate system", async () => {
    const { ctx } = makeCtx();
    expect(await coordinateSystemOf([ROOM], ctx)).toEqual({
      uid: "103",
      name: "living room - coordinate system",
    });
    expect(
      await coordinateSystemOf([{ uid: APT, name: "Apt 302" }], ctx),
    ).toEqual({ uid: "203", name: "Apt 302 - coordinate system" });
  });

  it("refuses a thing with no coordinate system, saying how to give it one", async () => {
    const { ctx } = makeCtx();
    await expect(coordinateSystemOf([BARE], ctx)).rejects.toThrow(
      `"closet" (${BARE}) has no coordinate system: give it one with setBlockShape or defineCoordinateSystem first`,
    );
    // a shape nothing models yet has none either
    await expect(coordinateSystemOf([LONE], ctx)).rejects.toThrow(
      "has no coordinate system",
    );
  });

  it("refuses a thing with two shapes", async () => {
    const { ctx } = makeCtx();
    await expect(coordinateSystemOf([TWO], ctx)).rejects.toThrow(
      `coordinateSystemOf: "hall" (${TWO}) has 2 shapes, so which one is meant can't be told`,
    );
  });

  it("sees nothing with an empty scope, running no query", async () => {
    const { ctx, execQuery } = makeCtx([]);
    await expect(coordinateSystemOf([ROOM], ctx)).rejects.toThrow(
      "has no coordinate system",
    );
    expect(execQuery).not.toHaveBeenCalledWith(
      expect.stringContaining("rel_type_uid = '1727'"),
      expect.anything(),
    );
  });

  it("reads exact relations in the caller's collections", async () => {
    const { ctx, execQuery } = makeCtx();
    await coordinateSystemOf([ROOM], ctx);
    expect(execQuery).toHaveBeenCalledWith(
      expect.stringContaining("a.rel_type_uid = '1727'"),
      [ROOM, ["1000"], "550256"],
    );
  });
});

describe("findCoordinateSystem (#1395)", () => {
  const findCoordinateSystem = BINDING_FUNCTIONS.findCoordinateSystem;

  it("answers the coordinate system, or nothing", async () => {
    const { ctx } = makeCtx();
    expect(await findCoordinateSystem([ROOM], ctx)).toEqual({
      uid: "103",
      name: "living room - coordinate system",
    });
    expect(await findCoordinateSystem([BARE], ctx)).toBeNull();
    expect(await findCoordinateSystem([LONE], ctx)).toBeNull();
  });

  it("still refuses ambiguity", async () => {
    const { ctx } = makeCtx();
    await expect(findCoordinateSystem([TWO], ctx)).rejects.toThrow(
      "has 2 shapes",
    );
  });
});

describe("unitOfSpace (#1395)", () => {
  const unitOfSpace = BINDING_FUNCTIONS.unitOfSpace;

  it("answers the unit of the coordinate system's axes", async () => {
    const { ctx } = makeCtx();
    expect(await unitOfSpace(["103"], ctx)).toEqual({ uid: INCH, name: "in" });
  });

  it("refuses a coordinate system with no unit", async () => {
    const { ctx } = makeCtx();
    await expect(unitOfSpace([{ uid: "803", name: "x" }], ctx)).rejects.toThrow(
      `"hall - coordinate system" (803) has no unit on its axes, so a displacement in it has none`,
    );
  });
});

describe("unitMatches (#1395)", () => {
  const unitMatches = ASSERT_VALIDATORS.unitMatches;

  it("passes the coordinate system's own unit, and a thing with none", async () => {
    const { ctx } = makeCtx();
    expect(await unitMatches(ctx, [ROOM, INCH])).toEqual({ valid: true });
    expect(await unitMatches(ctx, [BARE, MM])).toEqual({ valid: true });
    expect(await unitMatches(ctx, [UNITLESS, MM])).toEqual({ valid: true });
  });

  it("refuses another unit, so what is placed in it keeps its meaning", async () => {
    const { ctx } = makeCtx();
    expect(await unitMatches(ctx, [ROOM, MM])).toEqual({
      valid: false,
      message: `"living room" (${ROOM}) is measured in in; a shape in "mm" (${MM}) would mix units`,
    });
  });
});

describe("mayTakeBlockShape (#1395)", () => {
  const mayTakeBlockShape = ASSERT_VALIDATORS.mayTakeBlockShape;

  it("passes a thing with no shape, a block, and a block shape not modelled yet", async () => {
    const { ctx } = makeCtx();
    expect(await mayTakeBlockShape(ctx, [BARE])).toEqual({ valid: true });
    expect(await mayTakeBlockShape(ctx, [ROOM])).toEqual({ valid: true });
    expect(await mayTakeBlockShape(ctx, [LONE])).toEqual({ valid: true });
  });

  it("refuses an assembly: its parts get block shapes", async () => {
    const { ctx } = makeCtx();
    expect(await mayTakeBlockShape(ctx, [APT])).toEqual({
      valid: false,
      message: `"Apt 302" (${APT}) is an assembly: its shape is modelled by "Apt 302 - geometric model" (202), not a solid block, so its parts get block shapes`,
    });
  });

  it("refuses a shape qualified as something else", async () => {
    const { ctx } = makeCtx();
    expect(await mayTakeBlockShape(ctx, [ROUND])).toEqual({
      valid: false,
      message: `"column" (${ROUND})'s shape is "cylinder shape" (${CYLINDER_SHAPE}), not a block shape`,
    });
  });

  it("refuses ambiguity", async () => {
    const { ctx } = makeCtx();
    await expect(mayTakeBlockShape(ctx, [TWO])).rejects.toThrow(
      'mayTakeBlockShape: "hall" (400) has 2 shapes',
    );
  });
});

describe("notOwnSpace (#1395)", () => {
  const notOwnSpace = ASSERT_VALIDATORS.notOwnSpace;

  it("passes another thing's coordinate system", async () => {
    const { ctx } = makeCtx();
    expect(await notOwnSpace(ctx, [ROOM, APT])).toEqual({ valid: true });
  });

  it("refuses the thing itself, and a reference sharing its coordinate system", async () => {
    const { ctx } = makeCtx();
    const refusal = {
      valid: false,
      message: `"living room" (${ROOM}) can't be placed in itself`,
    };
    expect(await notOwnSpace(ctx, [ROOM, ROOM])).toEqual(refusal);
    expect(await notOwnSpace(ctx, [ROOM, SHARED])).toEqual(refusal);
  });
});

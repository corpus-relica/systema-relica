import { MethodResolutionService } from "../method-resolution.service";
import {
  INDIVIDUAL_ASPECT_SPEC,
  INDIVIDUAL_PHYSICAL_OBJECT_SPEC,
  INFORMATION_SPEC,
  KIND_ASPECT_SPEC,
} from "../canonical-specs";
import { EntityNature, QuintessentialType } from "../resolution.types";
import { Uid } from "@relica/types";

/**
 * #1360: a piece of information stored as a value (`x > 1726 > note`, #1121)
 * is hydrated with its own spec (text, kinds, subjects, carriers); other
 * values, individuals and kinds keep the spec of their category and nature.
 * The spec is decided by what the thing dispatches by (#1186), read once.
 */

const INFORMATION = "970002";
const NOTE = "490217"; // ⊂ … ⊂ information
const COLOUR = "550003"; // ⊂ … ⊂ aspect
const CAR = "40001"; // ⊂ … ⊂ physical object

interface Thing {
  classifiedAs?: Uid;
  valueOfKinds?: Uid[];
}

const THINGS: Record<Uid, Thing> = {
  "101": { valueOfKinds: [NOTE] }, // a note
  "102": { valueOfKinds: [COLOUR] }, // teal
  "103": { classifiedAs: CAR }, // Zephyr's car
  "104": { classifiedAs: NOTE }, // an information individual (deprecated)
};

const LINEAGE: Record<Uid, Uid[]> = {
  [NOTE]: [NOTE, "910003", INFORMATION, "790229", "730067"],
  [COLOUR]: [COLOUR, "790229", "730067"],
  [CAR]: [CAR, "730044", "730067"],
  "101": ["101", NOTE, "910003", INFORMATION, "790229", "730067"],
  "102": ["102", COLOUR, "790229", "730067"],
};

const individual = (quintType: QuintessentialType) => ({
  kind: "entity" as const,
  nature: EntityNature.INDIVIDUAL,
  quintType,
});

const DETECTED: Record<Uid, any> = {
  "101": individual(QuintessentialType.ASPECT),
  "102": individual(QuintessentialType.ASPECT),
  "103": individual(QuintessentialType.PHYSICAL_OBJECT),
  "104": individual(QuintessentialType.ASPECT),
  [COLOUR]: {
    kind: "entity",
    nature: EntityNature.KIND,
    quintType: QuintessentialType.ASPECT,
  },
};

describe("resolving a piece of information (#1360)", () => {
  let pull: jest.Mock;
  let execQuery: jest.Mock;
  let resolution: MethodResolutionService;

  beforeEach(() => {
    pull = jest.fn(async (uid: Uid) => ({ _uid: uid }));
    execQuery = jest.fn(async (sql: string, [uid]: Uid[]) => {
      const thing: Thing = THINGS[uid] ?? {};
      if (sql.includes("rel_type_uid = '1225'")) {
        return thing.classifiedAs
          ? [{ rh_object_uid: thing.classifiedAs }]
          : [];
      }
      if (sql.includes("rel_type_uid = '1726'")) {
        return (thing.valueOfKinds ?? []).map((kind) => ({
          lh_object_name: `thing ${uid}`,
          rh_object_uid: kind,
          rh_object_name: `kind ${kind}`,
        }));
      }
      return [];
    });
    resolution = new MethodResolutionService(
      { pull } as any,
      { detect: jest.fn(async (uid: Uid) => DETECTED[uid]) } as any,
      { lineageOf: jest.fn(async (uid: Uid) => LINEAGE[uid] ?? []) } as any,
      { execQuery } as any,
    );
  });

  const resolve = (uid: Uid) =>
    resolution.resolve({ returnMap: { entityUid: uid } }, ["1000"]);

  const specPulledFor = async (uid: Uid) => {
    await resolve(uid);
    expect(pull).toHaveBeenCalledWith(uid, expect.anything(), ["1000"]);
    return pull.mock.calls[0][1];
  };

  it("a value of an information kind is pulled with the information spec", async () => {
    expect(await specPulledFor("101")).toBe(INFORMATION_SPEC);
  });

  it("a value of any other kind keeps the aspect spec", async () => {
    expect(await specPulledFor("102")).toBe(INDIVIDUAL_ASPECT_SPEC);
  });

  it("an individual keeps its category's spec", async () => {
    expect(await specPulledFor("103")).toBe(INDIVIDUAL_PHYSICAL_OBJECT_SPEC);
  });

  it("an information individual keeps the aspect spec: only values get the new one", async () => {
    expect(await specPulledFor("104")).toBe(INDIVIDUAL_ASPECT_SPEC);
  });

  it("a kind keeps its spec and is never looked up as an individual", async () => {
    expect(await specPulledFor(COLOUR)).toBe(KIND_ASPECT_SPEC);
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("reads what the piece dispatches by once, for its spec and its taxonomy", async () => {
    const result = await resolve("101");

    expect(
      execQuery.mock.calls.filter(([sql]) => sql.includes("1726")),
    ).toHaveLength(1);
    if (result.type !== "resolved") throw new Error("not resolved");
    expect(result.entities[0].model._taxonomy).toEqual(
      expect.arrayContaining([NOTE, INFORMATION]),
    );
  });

  it("a failed dispatch read leaves the category's spec and no taxonomy", async () => {
    execQuery.mockRejectedValue(new Error("connection lost"));

    const result = await resolve("101");

    expect(pull.mock.calls[0][1]).toBe(INDIVIDUAL_ASPECT_SPEC);
    if (result.type !== "resolved") throw new Error("not resolved");
    expect(result.entities[0].model._taxonomy).toBeUndefined();
  });

  describe("_taxonomy lists each kind once (#1360)", () => {
    const taxonomyOf = async (uid: Uid) => {
      const result = await resolve(uid);
      if (result.type !== "resolved") throw new Error("not resolved");
      return result.entities[0].model._taxonomy;
    };

    it("an individual: its kind, then the kind's lineage, which starts with the kind", async () => {
      expect(await taxonomyOf("103")).toEqual([CAR, "730044", "730067"]);
    });

    it("a piece of information: its information kind, then its own lineage without itself", async () => {
      expect(await taxonomyOf("101")).toEqual([
        NOTE,
        "910003",
        INFORMATION,
        "790229",
        "730067",
      ]);
    });

    it("a value that takes no methods has none", async () => {
      expect(await taxonomyOf("102")).toBeUndefined();
    });
  });
});

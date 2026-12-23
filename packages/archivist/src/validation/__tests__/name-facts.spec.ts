import { ValidationService } from "../validation.service";
import { Uid } from "@relica/types";

/**
 * #1194: a name fact on a thing that already exists. The name is the lh text
 * and the thing is on both sides (`'R&D' (K) > 1982 > research and
 * development (K)`), so the lh text is NEW: it can't match a stored name, and
 * role 1 belongs to the name (1983's is "code", which only information plays).
 */

const THING = "190142"; // research and development (a kind)
const COUNTRY = "571772"; // an individual
const OTHER = "190595";
const INFORMATION = "970002";

const NAMES: Record<Uid, string[]> = {
  [THING]: ["research and development"],
  [COUNTRY]: ["AFN"],
  [OTHER]: ["chlorine corrosion"],
  "1982": ["abbreviation for a term for an object", "is an abbreviation of"],
  "1983": ["code for a term for an object", "is a code for"],
  "1190": ["assembly relation", "is a part of"],
};

// lineage of each relation, as its 1146 facts up to 2850
const SUPERTYPES: Record<Uid, Uid[]> = {
  "1982": ["1980", "2850"],
  "1983": ["1980", "2850"],
  "1190": ["2850"],
};

const ROLES: Record<Uid, [Uid, Uid]> = {
  "1982": ["5606", "4552"],
  "1983": ["910124", "4552"], // role 1 "code"
  "1190": ["4743", "4744"],
};

// who may play each role (the nearest grant)
const PLAYERS: Record<Uid, Uid[]> = {
  "5606": ["730000"],
  "4552": ["730000"],
  "910124": [INFORMATION],
  "4743": ["730000"],
  "4744": ["730000"],
};

const fact = (
  lh: Uid,
  lhName: string,
  rel: Uid,
  relName: string,
  rh: Uid,
  rhName: string,
) => ({
  lh_object_uid: lh,
  lh_object_name: lhName,
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: rh,
  rh_object_name: rhName,
});

function makeService() {
  const gellishBaseService = {
    getNamesWithInverses: jest.fn(async (uid: Uid) => ({
      allNames: NAMES[uid] ?? [],
      inverseNames: new Set<string>(),
    })),
    _getSpecializationHierarchyInternal: jest.fn(async (uid: Uid) => ({
      facts: (SUPERTYPES[uid] ?? []).map((rh) => ({ rh_object_uid: rh })),
      entities: [],
    })),
    getRequiredRole1: jest.fn(async (uid: Uid) => ({
      rh_object_uid: ROLES[uid][0],
      rh_object_name: `role ${ROLES[uid][0]}`,
    })),
    getRequiredRole2: jest.fn(async (uid: Uid) => ({
      rh_object_uid: ROLES[uid][1],
      rh_object_name: `role ${ROLES[uid][1]}`,
    })),
    _getPossibleRolePlayersInternal: jest.fn(async (role: Uid) =>
      (PLAYERS[role] ?? []).map((uid) => ({
        lh_object_uid: uid,
        lh_object_name: `player ${uid}`,
      })),
    ),
    _getClassificationFactInternal: jest.fn(async () => [
      { rh_object_uid: "1000" }, // the country's kind, not information
    ]),
  };
  const entityRetrievalService = {
    getEntityType: jest.fn(async (uid: Uid) =>
      uid === COUNTRY ? "individual" : "kind",
    ),
  };
  return new ValidationService(
    entityRetrievalService as any,
    gellishBaseService as any,
  );
}

describe("ValidationService: name facts on an existing thing (#1194)", () => {
  let service: ValidationService;
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    service = makeService();
  });
  afterEach(() => jest.restoreAllMocks());

  it("accepts a new abbreviation as the lh name of the thing itself", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(
        THING,
        "R&D",
        "1982",
        "is an abbreviation of",
        THING,
        "research and development",
      ),
      null,
    );
    expect(result).toEqual({ isValid: true, message: "" });
  });

  it('accepts a code on a thing that can\'t play role 1 "code"', async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(COUNTRY, "971", "1983", "is a code for", COUNTRY, "AFN"),
      null,
    );
    expect(result).toEqual({ isValid: true, message: "" });
  });

  it("still checks the rh name of a name fact", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(THING, "R&D", "1982", "is an abbreviation of", THING, "R and D"),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "rh" });
  });

  it("still checks the lh name when the two sides are different things", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(
        OTHER,
        "R&D",
        "1982",
        "is an abbreviation of",
        THING,
        "research and development",
      ),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "lh" });
    expect(result.message).toContain('accepted names: ["chlorine corrosion"]');
  });

  it("still checks the lh name of a relation that is not a naming relation", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(
        THING,
        "R&D",
        "1190",
        "is a part of",
        THING,
        "research and development",
      ),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "lh" });
  });

  it("still checks role 1 of a code between two different things", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact(
        COUNTRY,
        "AFN",
        "1983",
        "is a code for",
        THING,
        "research and development",
      ),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "role1" });
  });
});

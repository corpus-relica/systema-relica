import { ValidationService } from "../validation.service";
import { Uid } from "@relica/types";

/**
 * #16: a relation whose chain declares no required role (5944/5945) is
 * refused by Submit's check, naming the relation; it used to crash on
 * `null.rh_object_uid`. On the Gellish 2020 library, 1990 and 4940 are such
 * relations (each used by one fact, neither defined).
 */

const PART = "100001";
const WHOLE = "100002";

const NAMES: Record<Uid, string[]> = {
  [PART]: ["wheel"],
  [WHOLE]: ["bicycle"],
  "1990": ["is a part of"],
  "1190": ["assembly relation", "is a part of"],
};

// required roles per relation and side; null = none on its chain
const ROLES: Record<Uid, [Uid | null, Uid | null]> = {
  "1990": [null, null],
  "1190": ["4743", null],
};

const role = (uid: Uid | null) =>
  uid === null ? null : { rh_object_uid: uid, rh_object_name: `role ${uid}` };

const fact = (rel: Uid, relName: string) => ({
  lh_object_uid: PART,
  lh_object_name: "wheel",
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: WHOLE,
  rh_object_name: "bicycle",
});

function makeService() {
  const gellishBaseService = {
    getNamesWithInverses: jest.fn(async (uid: Uid) => ({
      allNames: NAMES[uid] ?? [],
      inverseNames: new Set<string>(),
    })),
    _getSpecializationHierarchyInternal: jest.fn(async () => ({
      facts: [],
      entities: [],
    })),
    getRequiredRole1: jest.fn(async (uid: Uid) => role(ROLES[uid][0])),
    getRequiredRole2: jest.fn(async (uid: Uid) => role(ROLES[uid][1])),
    _getPossibleRolePlayersInternal: jest.fn(async () => [
      { lh_object_uid: "730000", lh_object_name: "anything" },
    ]),
    _getClassificationFactInternal: jest.fn(async () => []),
  };
  const entityRetrievalService = {
    getEntityType: jest.fn(async () => "kind"),
  };
  return new ValidationService(
    entityRetrievalService as any,
    gellishBaseService as any,
  );
}

describe("ValidationService: a relation with no required role (#16)", () => {
  let service: ValidationService;
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
    service = makeService();
  });
  afterEach(() => jest.restoreAllMocks());

  it("refuses a fact of a relation with neither role, naming the relation", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact("1990", "is a part of"),
      null,
    );
    expect(result).toEqual({
      isValid: false,
      field: "rel",
      message:
        'Relation "is a part of" (1990) has no required role 1: it is not a kind of relation (2850), so a fact of it can\'t be checked.',
    });
  });

  it("names role 2 when only role 2 is missing", async () => {
    const result = await service.simpleValidateBinaryFact(
      fact("1190", "is a part of"),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "rel" });
    expect(result.message).toContain("has no required role 2");
  });
});

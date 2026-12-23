import { ValidationService } from "../validation.service";

/**
 * #28, MDR-003: a number is identified by its written value (`#34E-1` is
 * 3.4), so Submit's check can judge one that has no stored fact yet: its
 * name is its written text, and its kind, for the role checks and for its
 * own 1726, follows from its UID.
 */

const HEIGHT = "1000000500"; // Oakland-height, an individual aspect
const HOUSE = "1000000600"; // an individual physical object
const LENGTH = "550126"; // the height's kind
const BUILDING = "40018";

const NATURAL = "920245";
const ONE_DECIMAL = "928233";
const TWO_DECIMALS = "928234";
const THREE_DECIMALS = "928235";
const RATIONAL = "920008";
const NUMBER = "910132";
const MATHEMATICAL_SPACE = "2040";
const CONCEPT = "4990";
const PHYSICAL_OBJECT = "730044";

const NAMES: Record<string, string[]> = {
  [HEIGHT]: ["Oakland-height"],
  [HOUSE]: ["the house"],
  [NATURAL]: ["natural number"],
  [ONE_DECIMAL]: ["rational number with one decimal"],
  [TWO_DECIMALS]: ["rational number with two decimals"],
  // A number Gellish 2020 names its own way, and one with a synonym.
  "#1250E-3": ["1 2/8"],
  "#1000000": ["1,000,000"],
  "5025": ["quantification on scale", "has on scale a value equal to"],
  "1726": ["qualification", "is a qualification of"],
  "1190": ["assembly relation", "is a part of"],
  "1981": ["synonym for a term for an object", "is a synonym of"],
};

// Each kind's supertypes, all the way up.
const SUPERTYPES: Record<string, string[]> = {
  [NATURAL]: [NUMBER, MATHEMATICAL_SPACE, CONCEPT],
  [ONE_DECIMAL]: [RATIONAL, NUMBER, MATHEMATICAL_SPACE, CONCEPT],
  [TWO_DECIMALS]: [RATIONAL, NUMBER, MATHEMATICAL_SPACE, CONCEPT],
  [THREE_DECIMALS]: [RATIONAL, NUMBER, MATHEMATICAL_SPACE, CONCEPT],
  [LENGTH]: ["790229", CONCEPT],
  [BUILDING]: [PHYSICAL_OBJECT],
  "1981": ["1980", "2850"],
  "1190": ["2850"],
  "5025": ["2850"],
  "1726": ["2850"],
};

const ROLES: Record<string, [string, string]> = {
  "5025": ["2046", "2045"], // quantified aspect, quantifier
  "1726": ["4328", "4329"], // qualifier, nature
  "1190": ["4743", "4744"], // part, whole
  "1981": ["5606", "4552"],
};

// Who may play each role (the nearest grant).
const PLAYERS: Record<string, string[]> = {
  "2046": ["790229"],
  "2045": [MATHEMATICAL_SPACE],
  "4328": [CONCEPT],
  "4329": [CONCEPT],
  "4743": [PHYSICAL_OBJECT],
  "4744": [PHYSICAL_OBJECT],
  "5606": ["730000"], // anything can be named
  "4552": ["730000"],
};

const KIND_OF: Record<string, string> = { [HEIGHT]: LENGTH, [HOUSE]: BUILDING };

const fact = (
  lh: string,
  lhName: string,
  rel: string,
  relName: string,
  rh: string,
  rhName: string,
) => ({
  lh_object_uid: lh,
  lh_object_name: lhName,
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: rh,
  rh_object_name: rhName,
});

/** The graph answers every UID as text (#30). */
function makeService() {
  const uid = (text: string) => text;
  const gellishBaseService = {
    getNamesWithInverses: jest.fn(async (of: string) => ({
      allNames: NAMES[of] ?? [],
      inverseNames: new Set<string>(),
    })),
    _getSpecializationHierarchyInternal: jest.fn(async (of: string) => ({
      facts: (SUPERTYPES[of] ?? []).map((rh) => ({
        rh_object_uid: uid(rh),
      })),
      entities: [],
    })),
    getRequiredRole1: jest.fn(async (of: string) => ({
      rh_object_uid: uid(ROLES[of][0]),
      rh_object_name: `role ${ROLES[of][0]}`,
    })),
    getRequiredRole2: jest.fn(async (of: string) => ({
      rh_object_uid: uid(ROLES[of][1]),
      rh_object_name: `role ${ROLES[of][1]}`,
    })),
    _getPossibleRolePlayersInternal: jest.fn(async (role: string) =>
      (PLAYERS[role] ?? []).map((player) => ({
        lh_object_uid: uid(player),
        lh_object_name: `player ${player}`,
      })),
    ),
    _getClassificationFactInternal: jest.fn(async (of: string) => [
      { rh_object_uid: uid(KIND_OF[of]) },
    ]),
    _getQualificationFactInternal: jest.fn(async () => []),
  };
  const entityRetrievalService = {
    getEntityType: jest.fn(async (of: string) =>
      of in KIND_OF ? "individual" : "kind",
    ),
  };
  const service = new ValidationService(
    entityRetrievalService as any,
    gellishBaseService as any,
  );
  return { service, gellishBaseService, entityRetrievalService };
}

const VALID = { isValid: true, message: "" };

describe("ValidationService: # numbers (#28)", () => {
  beforeEach(() => {
    jest.spyOn(console, "log").mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  describe("a number with no stored fact yet", () => {
    it("is the value of a quantity, named by its written text", async () => {
      const { service, entityRetrievalService, gellishBaseService } =
        makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          HEIGHT,
          "Oakland-height",
          "5025",
          "has on scale a value equal to",
          "#34E-1",
          "3.4",
        ),
        null,
      );
      expect(result).toEqual(VALID);
      // Its kind came from its UID: nothing was read about the number.
      expect(entityRetrievalService.getEntityType).not.toHaveBeenCalledWith(
        "#34E-1",
      );
      expect(
        gellishBaseService._getQualificationFactInternal,
      ).not.toHaveBeenCalled();
      expect(gellishBaseService.getNamesWithInverses).not.toHaveBeenCalledWith(
        "#34E-1",
      );
    });

    it.each([
      ["#34E-1", "3.4", ONE_DECIMAL, "rational number with one decimal"],
      ["#340E-2", "3.40", TWO_DECIMALS, "rational number with two decimals"],
      ["#12000", "12000", NATURAL, "natural number"],
    ])(
      "%s (%s) is a qualification of the kind its UID gives",
      async (uid, text, kind, kindName) => {
        const { service } = makeService();
        const result = await service.simpleValidateBinaryFact(
          fact(uid, text, "1726", "is a qualification of", kind, kindName),
          null,
        );
        expect(result).toEqual(VALID);
      },
    );

    it("plays roles as its kind whatever its precision", async () => {
      const { service } = makeService();
      for (const [uid, text] of [
        ["#12000", "12000"],
        ["#148375E-3", "148.375"],
      ]) {
        expect(
          await service.simpleValidateBinaryFact(
            fact(
              HEIGHT,
              "Oakland-height",
              "5025",
              "has on scale a value equal to",
              uid,
              text,
            ),
            null,
          ),
        ).toEqual(VALID);
      }
    });
  });

  describe("a number's kind", () => {
    it("can only be the one its writing gives it", async () => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          "#34E-1",
          "3.4",
          "1726",
          "is a qualification of",
          TWO_DECIMALS,
          "rational number with two decimals",
        ),
        null,
      );
      expect(result).toEqual({
        isValid: false,
        message:
          "The number 3.4 (#34E-1) is a value of 928233 by how it is written, not of 928234 (rational number with two decimals)",
        field: "rh",
        expected: ONE_DECIMAL,
        actual: TWO_DECIMALS,
      });
    });

    it("is accepted when it is the one its writing gives it, compared as text", async () => {
      // The graph answers text UIDs (#30): the kind, the role players and
      // the supertypes all compare with ===.
      const { service } = makeService();
      expect(
        await service.simpleValidateBinaryFact(
          fact(
            "#34E-1",
            "3.4",
            "1726",
            "is a qualification of",
            ONE_DECIMAL,
            "rational number with one decimal",
          ),
          null,
        ),
      ).toEqual(VALID);
      expect(
        await service.simpleValidateBinaryFact(
          {
            ...fact(
              "#34E-1",
              "3.4",
              "1726",
              "is a qualification of",
              ONE_DECIMAL,
              "rational number with one decimal",
            ),
            rel_type_uid: "1726",
            rh_object_uid: "928233",
          },
          null,
        ),
      ).toEqual(VALID);
    });
  });

  describe("a number's name", () => {
    it("must be its written text", async () => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          HEIGHT,
          "Oakland-height",
          "5025",
          "has on scale a value equal to",
          "#34E-1",
          "3.40",
        ),
        null,
      );
      expect(result).toMatchObject({
        isValid: false,
        field: "rh",
        expected: "3.4",
        actual: "3.40",
      });
      expect(result.message).toBe(
        'rh_object_uid #34E-1: got "3.40", accepted names: ["3.4"]',
      );
    });

    it("isn't left empty", async () => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact("#34E-1", "", "1726", "is a qualification of", ONE_DECIMAL, ""),
        null,
      );
      expect(result).toMatchObject({ isValid: false, field: "lh" });
    });

    it("may be a name the graph already has for it", async () => {
      const { service } = makeService();
      expect(
        await service.simpleValidateBinaryFact(
          fact(
            HEIGHT,
            "Oakland-height",
            "5025",
            "has on scale a value equal to",
            "#1250E-3",
            "1 2/8",
          ),
          null,
        ),
      ).toEqual(VALID);
      // …and its written text still is one.
      expect(
        await service.simpleValidateBinaryFact(
          fact(
            HEIGHT,
            "Oakland-height",
            "5025",
            "has on scale a value equal to",
            "#1250E-3",
            "1.250",
          ),
          null,
        ),
      ).toEqual(VALID);
    });

    it("lists the written text first among the accepted names", async () => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          "#1250E-3",
          "1.25",
          "1726",
          "is a qualification of",
          THREE_DECIMALS,
          "",
        ),
        null,
      );
      expect(result.message).toBe(
        'lh_object_uid #1250E-3: got "1.25", accepted names: ["1.250", "1 2/8"]',
      );
    });

    it("can be added to: a synonym of a number is a name fact", async () => {
      const { service } = makeService();
      expect(
        await service.simpleValidateBinaryFact(
          fact(
            "#1000000",
            "mega",
            "1981",
            "is a synonym of",
            "#1000000",
            "1000000",
          ),
          null,
        ),
      ).toEqual(VALID);
    });
  });

  describe("a # UID that isn't a number in its canonical form", () => {
    it.each([
      ["#007", "#7"],
      ["#1E+6", "#1000000"],
      ["#-0", "#0"],
      ["#3E-01", "#3E-1"],
    ])("%s is refused, naming %s", async (written, canonical) => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          HEIGHT,
          "Oakland-height",
          "5025",
          "has on scale a value equal to",
          written,
          "7",
        ),
        null,
      );
      expect(result).toMatchObject({
        isValid: false,
        field: "rh",
        expected: canonical,
        actual: written,
      });
      expect(result.message).toBe(
        `rh_object_uid ${written} isn't a number's UID: a number is # and its digits as written, with E- and the decimals when it has any (3.4 is #34E-1); this one is ${canonical}`,
      );
    });

    it("is refused on the left too, with no suggestion when it reads as no number", async () => {
      const { service } = makeService();
      const result = await service.simpleValidateBinaryFact(
        fact(
          "#1.490E-3",
          "1.490",
          "1726",
          "is a qualification of",
          THREE_DECIMALS,
          "",
        ),
        null,
      );
      expect(result).toEqual({
        isValid: false,
        message:
          "lh_object_uid #1.490E-3 isn't a number's UID: a number is # and its digits as written, with E- and the decimals when it has any (3.4 is #34E-1)",
        field: "lh",
        actual: "#1.490E-3",
      });
    });
  });

  it("refuses a number in a role its kind can't play", async () => {
    const { service } = makeService();
    const result = await service.simpleValidateBinaryFact(
      fact("#5", "5", "1190", "is a part of", HOUSE, "the house"),
      null,
    );
    expect(result).toEqual({
      isValid: false,
      message: "(5) can't play role1 (role 4743) of relation (is a part of)",
      field: "role1",
    });
  });

  it("leaves digit UIDs as they were", async () => {
    const { service, gellishBaseService } = makeService();
    const result = await service.simpleValidateBinaryFact(
      fact(HOUSE, "a house", "1190", "is a part of", HOUSE, "the house"),
      null,
    );
    expect(result).toMatchObject({ isValid: false, field: "lh" });
    expect(gellishBaseService.getNamesWithInverses).toHaveBeenCalledWith(HOUSE);
  });
});

import { describe, it, expect } from "@jest/globals";

import { orientationOf, roleOf } from "./fact-orientation";
import { relationReadings } from "./relation-readings";
import { Uid } from "@relica/types";

// #1248: which end of a stored fact plays which role, read from the
// relation's phrases and the one exception list. The facts and phrases are
// dev's, as stored.

const fact = (
  lh_object_uid: Uid,
  rel_type_name: string,
  rh_object_uid: Uid,
) => ({ lh_object_uid, rel_type_name, rh_object_uid });

const PART_OF = relationReadings(
  "1190",
  "assembly relation of a part in a whole individual physical object",
  ["is a part of", "is part of"],
  ["is an assembly of", "is a whole of", "has as part"],
);
const PARTICIPANT = relationReadings(
  "5644",
  "involvement as participant",
  ["has as participant"],
  ["is participant in", "is participant of"],
);
const ROLE_OF = relationReadings(
  "5343",
  "by definition being a role of an individual thing",
  ["can by definition have a role as a"],
  ["is by definition a role of a"],
);
const INFORMATION_ABOUT = relationReadings(
  "5620",
  "by definition being qualitative information about objects of a specified kind",
  ["can by definition be described by"],
  [
    "is by definition information about a",
    "contains by definition information about a",
  ],
);
const INTRINSIC_ASPECT = relationReadings(
  "5738",
  "by definition being possessor of an intrinsic aspect",
  ["has by definition as possible intrinsic aspect a"],
  ["is by definition an intrinsic aspect of a"],
);
const CONCERNING = relationReadings(
  "5530",
  "by definition being involved as concerned",
  ["is by definition intended as indergoer of a"],
  ["is by definition concerning a"],
);
const OUTPUT = relationReadings(
  "5795",
  "by definition being involved as output in an occurrence",
  ["is by definition an output of a"],
  ["has by definition as output a"],
);
const LOCATED_IN = relationReadings(
  "5138",
  "being located in a physical object",
  ["is a location that includes"],
  ["is located in"],
);
const LANDMARK = relationReadings(
  "1000004331",
  "having as landmark",
  [],
  ["is a landmark of"],
);
const POSSESSION = relationReadings(
  "1727",
  "possession of an aspect by an individual thing",
  ["has aspect", "has as aspect"],
  ["is an aspect of"],
);
const FATHER = relationReadings(
  "5287",
  "parentship between father and child",
  ["is a father of"],
  ["has as father"],
);

describe("orientationOf (#1248)", () => {
  describe("a forward fact: role 1 on the left", () => {
    it("by a 1981 phrase (Afghanistan is a part of Asia, 3705479)", () => {
      expect(
        orientationOf(fact("2700374", "is a part of", "2700015"), PART_OF),
      ).toEqual({
        role1: "2700374",
        role2: "2700015",
        basis: "role-1-first-phrase",
      });
    });

    it("by the relation's name (a meeting and Marc-Philippe, 2000000124)", () => {
      expect(
        orientationOf(
          fact("1000000080", "involvement as participant", "1000000081"),
          PARTICIPANT,
        ),
      ).toEqual({
        role1: "1000000080",
        role2: "1000000081",
        basis: "role-1-first-phrase",
      });
    });
  });

  describe("a library fact stored inverse: role 2 on the left", () => {
    it("5343: system architecture is by definition a role of a architecture (1490335)", () => {
      expect(
        orientationOf(
          fact("490300", "is by definition a role of a", "780012"),
          ROLE_OF,
        ),
      ).toEqual({
        role1: "780012",
        role2: "490300",
        basis: "role-2-first-phrase",
      });
    });

    it("5343 written by Relica reads forward (2000022028)", () => {
      expect(
        orientationOf(
          fact("550003", "can by definition have a role as a", "1900977808"),
          ROLE_OF,
        ),
      ).toMatchObject({ role1: "550003", role2: "1900977808" });
    });

    it("5620 needs no exception: its 1986 phrase says so (1010457)", () => {
      expect(
        orientationOf(
          fact("910066", "is by definition information about a", "10440"),
          INFORMATION_ABOUT,
        ),
      ).toEqual({
        role1: "10440",
        role2: "910066",
        basis: "role-2-first-phrase",
      });
    });

    it("5738 library aspect first (1556209) and Relica kind first (2000022027)", () => {
      expect(
        orientationOf(
          fact("1660", "is by definition an intrinsic aspect of a", "911481"),
          INTRINSIC_ASPECT,
        ),
      ).toMatchObject({ role1: "911481", role2: "1660" });
      expect(
        orientationOf(
          fact(
            "1900977807",
            "has by definition as possible intrinsic aspect a",
            "1900977808",
          ),
          INTRINSIC_ASPECT,
        ),
      ).toMatchObject({ role1: "1900977807", role2: "1900977808" });
    });
  });

  describe("the listed exceptions", () => {
    it("a swapped-tag library fact: the occurrence is role 1 (5530, 1195803)", () => {
      expect(
        orientationOf(
          fact("194703", "is by definition concerning a", "250024"),
          CONCERNING,
        ),
      ).toEqual({
        role1: "194703",
        role2: "250024",
        basis: "role-1-first-phrase",
      });
    });

    it("a swapped-tag fact stored thing first: the occurrence is still role 1 (5795, 2000017762)", () => {
      expect(
        orientationOf(
          fact("1900975808", "is by definition an output of a", "1900975813"),
          OUTPUT,
        ),
      ).toEqual({
        role1: "1900975813",
        role2: "1900975808",
        basis: "role-2-first-phrase",
      });
    });

    it("5138: the place is role 1, whatever the phrase (2000002098, 2000002698)", () => {
      const byName = orientationOf(
        fact("1000000116", "being located in a physical object", "1000000115"),
        LOCATED_IN,
      );
      const byPhrase = orientationOf(
        fact("1000003873", "is located in", "1000000119"),
        LOCATED_IN,
      );
      expect(byName).toEqual({
        role1: "1000000115",
        role2: "1000000116",
        basis: "stored-role-2-first",
      });
      expect(byPhrase).toMatchObject({
        role1: "1000000119",
        role2: "1000003873",
      });
    });

    it("a subtype of 5138 given its kind ('residing in')", () => {
      const residing = relationReadings(
        "1000006595",
        "residing in",
        [],
        ["is residence of"],
        "stored-role-2-first",
      );
      expect(
        orientationOf(fact("1000000081", "residing in", "1"), residing),
      ).toMatchObject({ role1: "1", role2: "1000000081" });
    });

    it("'having as landmark' is not 5138: the place stays role 1 on the left", () => {
      expect(
        orientationOf(fact("1", "having as landmark", "2"), LANDMARK),
      ).toMatchObject({ role1: "1", role2: "2" });
    });
  });

  describe("a phrase the relation doesn't record: read as stored", () => {
    it("no phrase at all (a method's 1727, 2000002497)", () => {
      expect(orientationOf(fact("2850", "", "1000003777"), POSSESSION)).toEqual(
        {
          role1: "2850",
          role2: "1000003777",
          basis: "unmatched",
        },
      );
    });

    it("a near miss: 'is father of' where 5287 records 'is a father of' (2000000168)", () => {
      expect(
        orientationOf(fact("1000000081", "is father of", "1000000084"), FATHER),
      ).toEqual({
        role1: "1000000081",
        role2: "1000000084",
        basis: "unmatched",
      });
    });

    it("ignores stray spaces around the stored phrase", () => {
      expect(
        orientationOf(fact("1", " has as part ", "2"), PART_OF),
      ).toMatchObject({ role1: "2", role2: "1" });
    });
  });
});

describe("roleOf (#1248)", () => {
  const meeting = fact(
    "1000000080",
    "involvement as participant",
    "1000000081",
  );

  it("says which role an end plays", () => {
    expect(roleOf("1000000080", meeting, PARTICIPANT)).toBe(1);
    expect(roleOf("1000000081", meeting, PARTICIPANT)).toBe(2);
  });

  it("follows a stored-inverse fact", () => {
    const architecture = fact(
      "490300",
      "is by definition a role of a",
      "780012",
    );
    expect(roleOf("490300", architecture, ROLE_OF)).toBe(2);
  });

  it("is null for a thing on neither end", () => {
    expect(roleOf("42", meeting, PARTICIPANT)).toBeNull();
  });
});

import {
  ALTERNATIVE_NAME,
  BACKWARD_PHRASE,
  FORWARD_PHRASE,
  ORIENTATION_EXCEPTIONS,
  exceptionKindOf,
  phraseFrom,
  relationReadings,
} from "../orientation";

describe("a relation's readings on Gellish 2020 (#17)", () => {
  it("reads base phrases (6066) forward, inverse phrases (1986) backward; 1981 is a name", () => {
    expect(FORWARD_PHRASE).toBe("6066");
    expect(BACKWARD_PHRASE).toBe("1986");
    expect(ALTERNATIVE_NAME).toBe("1981");
  });

  it("prefers the first base phrase and reads role 1 first by it", () => {
    const r = relationReadings(
      "1225",
      "classification of an individual thing",
      ["is classified as a", "is an", "is a"],
      ["is a classifier of", "classifies"],
    );
    expect(r.stored).toBe(1);
    expect(r.preferred).toBe("is classified as a");
    expect(r.role1First).toEqual([
      "classification of an individual thing",
      "is classified as a",
      "is an",
      "is a",
    ]);
    expect(phraseFrom(r, 2)).toBe("is a classifier of");
  });

  it("falls back to the name when a relation has no base phrase", () => {
    const r = relationReadings("1", "some relation", [], ["is related by"]);
    expect(r.preferred).toBe("some relation");
    expect(phraseFrom(r, 1)).toBe("some relation");
  });

  it("swaps the tags of the 13 swapped-tag relations (5530)", () => {
    const r = relationReadings(
      "5530",
      "by definition intended undergoing of a kind of occurrence",
      ["is by definition intended as undergoer of a"],
      ["is by definition concerning a"],
    );
    expect(r.stored).toBe(1);
    expect(r.preferred).toBe("is by definition concerning a");
    expect(r.role2First).toEqual([
      "is by definition intended as undergoer of a",
    ]);
  });

  it("stores 5138 located first and writes its first inverse phrase", () => {
    const r = relationReadings(
      "5138",
      "being located in a physical object",
      ["is a location that includes", "is the location of"],
      ["is located in", "is present in", "is situated in"],
    );
    expect(exceptionKindOf("5138")).toBe("stored-role-2-first");
    expect(r.stored).toBe(2);
    expect(r.preferred).toBe("is located in");
    expect(r.role1First).toEqual([
      "is a location that includes",
      "is the location of",
    ]);
    expect(r.role2First[0]).toBe("being located in a physical object");
    expect(phraseFrom(r, 1)).toBe("is a location that includes");
    expect(phraseFrom(r, 2)).toBe("is located in");
  });

  it("reads 4692's 2012-style tags the other way and writes its base phrase", () => {
    const r = relationReadings(
      "4692",
      "containment of an individual physical object",
      ["is contained by"],
      ["is container of", "contains"],
    );
    expect(exceptionKindOf("4692")).toBe("stored-role-2-first-tags-swapped");
    expect(r.stored).toBe(2);
    expect(r.preferred).toBe("is contained by");
    expect(r.role1First).toEqual(["is container of", "contains"]);
    expect(phraseFrom(r, 2)).toBe("is contained by");
  });

  it("reads 5630 whole first: on Gellish 2020 its role 1 is the part (#21)", () => {
    const r = relationReadings(
      "5630",
      "inclusion of qualitative information in a larger quantity of information",
      ["includes as information", "includes by definition"],
      ["is information that is included in", "is by definition included in"],
    );
    expect(exceptionKindOf("5630")).toBe("stored-role-2-first-tags-swapped");
    expect(r.stored).toBe(2);
    expect(r.preferred).toBe("includes as information");
    expect(phraseFrom(r, 2)).toBe("includes as information");
    expect(phraseFrom(r, 1)).toBe("is information that is included in");
  });

  it("gives 5880 and its two subtypes their own entries, so they don't take 5138's", () => {
    for (const relation of ["4692", "5880", "5895", "5896"]) {
      const entry = ORIENTATION_EXCEPTIONS.find((e) => e.relation === relation);
      expect(entry).toMatchObject({
        kind: "stored-role-2-first-tags-swapped",
        subtypes: false,
      });
    }
  });
});

describe("the orientation exceptions", () => {
  it("name the public issues that retire them", () => {
    const retiredBy = (relation: string) =>
      ORIENTATION_EXCEPTIONS.find((e) => e.relation === relation)?.retiredBy;
    for (const e of ORIENTATION_EXCEPTIONS.filter(
      (x) => x.kind === "tags-swapped",
    )) {
      expect(e.retiredBy).toBe("#102");
    }
    expect(retiredBy("5630")).toBe("#102");
    for (const relation of ["5138", "4692", "5880", "5895", "5896"]) {
      expect(retiredBy(relation)).toBe("#154");
    }
  });
});

import {
  FactRow,
  membershipsOf,
  membershipsOfEdit,
  thingOf,
  thingsOf,
  thingsOfEdit,
  thingsOfEntityDeletion,
} from "../affected-things";
import { Uid } from "@relica/types";

const fact = (
  lh: Uid,
  rel: Uid,
  rh: Uid,
  over: Partial<FactRow> = {},
): FactRow => ({
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
  lh_object_name: "lh",
  rh_object_name: "rh",
  full_definition: "",
  collection_uid: "7",
  ...over,
});

const PUBLIC_GROUP = "1000000500";

describe("affected things (#964)", () => {
  it.each([
    ["a specialization", fact("10", "1146", "20")],
    ["a classification", fact("10", "1225", "20")],
    ["a qualification", fact("10", "1726", "20")],
    ["a symbol, thing on the left", fact("10", "5523", "10")],
    ["a symbol stored with another UID on the right", fact("10", "5523", "99")],
    ["a synonym (a thing named by itself)", fact("10", "1981", "10")],
  ])("re-words the left side of %s", (_, row) => {
    expect(thingOf(row)).toBe("10");
  });

  it.each([
    ["a relation between two things", fact("10", "1190", "20")],
    ["an aspect", fact("10", "1727", "20")],
    ["a collection membership", fact("10", "1227", "20")],
  ])("re-words nothing for %s", (_, row) => {
    expect(thingOf(row)).toBeNull();
  });

  it("never lists a date", () => {
    expect(thingOf(fact("20261001", "1225", "550571"))).toBeNull();
    expect(thingOf(fact("14991231", "1225", "550571"))).toBe("14991231");
  });

  it("lists each thing once", () => {
    expect(
      thingsOf([
        fact("10", "1146", "20"),
        fact("10", "1981", "10"),
        fact("11", "1190", "20"),
        fact("12", "1726", "20"),
      ]),
    ).toEqual(["10", "12"]);
  });

  describe("an edit", () => {
    const before = fact("10", "1146", "20", { full_definition: "is a thing" });

    it("re-words the left side when the text's columns changed", () => {
      expect(
        thingsOfEdit(before, { ...before, full_definition: "is a gadget" }),
      ).toEqual(["10"]);
      expect(
        thingsOfEdit(before, { ...before, lh_object_name: "widget" }),
      ).toEqual(["10"]);
      expect(thingsOfEdit(before, { ...before, rh_object_name: "x" })).toEqual([
        "10",
      ]);
    });

    it("re-words both left sides when the fact moves to another thing", () => {
      expect(thingsOfEdit(before, { ...before, lh_object_uid: "11" })).toEqual([
        "10",
        "11",
      ]);
    });

    it("re-words the thing when the fact moves collection (public text only)", () => {
      expect(thingsOfEdit(before, { ...before, collection_uid: "8" })).toEqual([
        "10",
      ]);
    });

    it("re-words the old left side when the fact stops shaping text", () => {
      expect(thingsOfEdit(before, { ...before, rel_type_uid: "1190" })).toEqual(
        ["10"],
      );
    });

    it("re-words nothing when only other columns changed", () => {
      expect(
        thingsOfEdit(before, {
          ...before,
          partial_definition: "x",
          collection_uid: "7",
        } as any),
      ).toEqual([]);
    });
  });

  it("re-words a deleted entity and every thing its facts defined", () => {
    expect(
      thingsOfEntityDeletion(
        ["20"],
        [
          fact("20", "1146", "30"), // its own definition
          fact("21", "1146", "20"), // a subtype loses its parent
          fact("22", "1225", "20"), // an individual loses its kind
          fact("23", "1190", "20"), // a part of it: no text change
        ],
      ),
    ).toEqual(["20", "21", "22"]);
  });

  describe("membership in a group", () => {
    const global = { collection_uid: null };
    const joins = fact("5", "1227", PUBLIC_GROUP, global);

    it("lists the collections joining or leaving it", () => {
      expect(
        membershipsOf(
          [
            joins,
            fact("6", "1227", "999", global),
            fact("7", "1146", PUBLIC_GROUP, global),
          ],
          PUBLIC_GROUP,
        ),
      ).toEqual(["5"]);
    });

    it("lists both collections when an edit moves the membership", () => {
      expect(
        membershipsOfEdit(
          joins,
          { ...joins, lh_object_uid: "6" },
          PUBLIC_GROUP,
        ),
      ).toEqual(["5", "6"]);
      expect(
        membershipsOfEdit(
          joins,
          { ...joins, rh_object_uid: "999" },
          PUBLIC_GROUP,
        ),
      ).toEqual(["5"]);
    });

    it("counts a membership only while its fact is global", () => {
      const stored = { ...joins, collection_uid: "8" };
      expect(membershipsOf([stored], PUBLIC_GROUP)).toEqual([]);
      expect(membershipsOfEdit(stored, joins, PUBLIC_GROUP)).toEqual(["5"]);
      expect(membershipsOfEdit(joins, stored, PUBLIC_GROUP)).toEqual(["5"]);
      expect(
        membershipsOfEdit(
          stored,
          { ...stored, collection_uid: "9" },
          PUBLIC_GROUP,
        ),
      ).toEqual([]);
    });

    it("lists nothing when the membership stays", () => {
      expect(
        membershipsOfEdit(
          joins,
          { ...joins, full_definition: "8" },
          PUBLIC_GROUP,
        ),
      ).toEqual([]);
    });
  });
});

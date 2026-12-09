import { namesOf } from "./entity-names";
import { Uid } from "@relica/types";

const nameFact = (
  factUid: Uid,
  uid: Uid,
  rel: Uid,
  relName: string,
  lhName: string,
  rhName: string,
  language?: { uid: Uid; name: string },
) => ({
  fact_uid: factUid,
  lh_object_uid: uid,
  lh_object_name: lhName,
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: uid,
  rh_object_name: rhName,
  language_uid: language?.uid ?? "910036",
  language: language?.name ?? "English",
});

describe("namesOf (#1227)", () => {
  it("reads a library symbol from the right-hand name, an Add Name symbol from the left", () => {
    const names = namesOf("570200", [
      nameFact("5", "570200", "5523", "is symbolised by", "megaohm", "Mohm", {
        uid: "589211",
        name: "international",
      }),
      nameFact("6", "570200", "5523", "is a symbol for", "MΩ", "megaohm"),
    ]);

    expect(names.map((n) => [n.name, n.of])).toEqual([
      ["Mohm", "megaohm"],
      ["MΩ", "megaohm"],
    ]);
    // International, like English, is not shown.
    expect(names[0].language).toBeNull();
  });

  it("lists a name stored in two collections once (megaohm's symbol on dev)", () => {
    const names = namesOf("570200", [
      nameFact(
        "1570603",
        "570200",
        "5523",
        "is symbolised by",
        "megaohm",
        "Mohm",
      ),
      nameFact(
        "1573167",
        "570200",
        "5523",
        "is symbolised by",
        "megaohm",
        "Mohm",
      ),
    ]);

    expect(names).toHaveLength(1);
    expect(names[0].factUid).toBe("1570603");
  });

  it("orders by relation, then fact, and lists each name once", () => {
    const synonym = nameFact(
      "9",
      "1",
      "1981",
      "is a synonym of",
      "auto",
      "car",
    );
    const names = namesOf("1", [
      nameFact("3", "1", "1986", "is an inverse of", "is driven by", "car"),
      synonym,
      synonym,
      nameFact("4", "1", "1982", "is an abbreviation of", "c.", "car"),
    ]);

    expect(names.map((n) => [n.relation.uid, n.name])).toEqual([
      ["1981", "auto"],
      ["1982", "c."],
      ["1986", "is driven by"],
    ]);
  });

  it("keeps the language of a non-English name", () => {
    const [name] = namesOf("700008", [
      nameFact("7", "700008", "1981", "is a synonym of", "ville", "city", {
        uid: "910038",
        name: "French",
      }),
    ]);

    expect(name.language).toEqual({ uid: "910038", name: "French" });
  });

  it("leaves out facts that relate two things, or aren't names", () => {
    expect(
      namesOf("1", [
        {
          ...nameFact("1", "1", "1981", "is a synonym of", "x", "y"),
          rh_object_uid: "2",
        },
        nameFact("2", "1", "1146", "is a specialization of", "x", "y"),
      ]),
    ).toEqual([]);
  });
});

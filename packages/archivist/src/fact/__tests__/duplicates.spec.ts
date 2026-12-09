import { relationReadings, Uid } from "@relica/types";
import {
  assertNoDuplicates,
  DuplicateFactError,
  findDuplicates,
  keyOf,
  Readings,
  storedFactsQuery,
} from "../duplicates";

/**
 * #810: a fact of the same relation relating the same two things in the
 * same roles is a duplicate. The stored phrase says which end plays role 1,
 * so a fact stored the other way round with the inverse phrase is the same
 * fact, and one stored the other way round with the same phrase is not (a
 * cycle). For a name fact (a thing related to itself) the names count. The
 * SQL is pinned by fact-duplicates.e2e; here the query is a fake.
 */
const PART_OF = "1190";
const SPECIALIZATION = "1146";
const SYNONYM = "1981";

const readings: Readings = new Map([
  [
    PART_OF,
    relationReadings(
      PART_OF,
      "assembly of a part in a whole",
      ["is a part of"],
      ["has as part"],
    ),
  ],
  [
    SPECIALIZATION,
    relationReadings(
      SPECIALIZATION,
      "specialization",
      ["is a specialization of"],
      ["has as subtype"],
    ),
  ],
]);

const fact = (
  lh: Uid,
  rel: Uid,
  rh: Uid,
  names: Partial<Record<"lh" | "rh" | "rel", string>> = {},
  fact_uid?: Uid,
) => ({
  fact_uid,
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
  lh_object_name: names.lh ?? `thing ${lh}`,
  rel_type_name: names.rel ?? (rel === PART_OF ? "is a part of" : `rel ${rel}`),
  rh_object_name: names.rh ?? `thing ${rh}`,
});

const stored = (
  idx: number,
  fact_uid: Uid,
  lh: Uid,
  rh: Uid,
  rel_type_name: string,
) => ({
  idx,
  fact_uid,
  lh_object_uid: lh,
  rh_object_uid: rh,
  lh_object_name: `thing ${lh}`,
  rel_type_name,
  rh_object_name: `thing ${rh}`,
});

const noneStored = jest.fn().mockResolvedValue([]);

describe("keyOf", () => {
  it("is the same for a fact and its inverse-stored form", () => {
    expect(keyOf(fact("2001", PART_OF, "2002"), readings)).toBe(
      keyOf(fact("2002", PART_OF, "2001", { rel: "has as part" }), readings),
    );
  });

  it("differs for the same phrase the other way round", () => {
    expect(keyOf(fact("2001", PART_OF, "2002"), readings)).not.toBe(
      keyOf(fact("2002", PART_OF, "2001"), readings),
    );
  });

  it("reads an unrecorded phrase, or none, as stored", () => {
    expect(
      keyOf(fact("2001", PART_OF, "2002", { rel: "is bolted into" }), readings),
    ).toBe(keyOf(fact("2001", PART_OF, "2002"), readings));
    expect(keyOf(fact("2001", "5644", "2002"), readings)).toBe(
      keyOf(fact("2001", "5644", "2002", { rel: "" }), readings),
    );
  });
});

describe("findDuplicates", () => {
  beforeEach(() => noneStored.mockClear());

  it("passes facts that repeat nothing", async () => {
    await expect(
      findDuplicates(
        [fact("2001", PART_OF, "2002"), fact("2001", PART_OF, "2003")],
        ["500"],
        noneStored,
        readings,
      ),
    ).resolves.toEqual([]);
  });

  it("finds a fact given twice in one batch, read either way round", async () => {
    const duplicates = await findDuplicates(
      [
        fact("2001", PART_OF, "2002"),
        fact("2003", SPECIALIZATION, "2004"),
        fact("2002", PART_OF, "2001", {
          lh: "Apt 302",
          rel: "has as part",
          rh: "living room",
        }),
      ],
      ["500"],
      noneStored,
      readings,
    );
    expect(duplicates).toEqual([
      {
        index: 2,
        message:
          "Apt 302 has as part living room is given twice (also fact 1 of this batch)",
      },
    ]);
  });

  it("lets a cycle through: the same phrase the other way round is another fact", async () => {
    await expect(
      findDuplicates(
        [
          fact("2001", SPECIALIZATION, "2002", {
            rel: "is a specialization of",
          }),
          fact("2002", SPECIALIZATION, "2001", {
            rel: "is a specialization of",
          }),
        ],
        ["500"],
        noneStored,
        readings,
      ),
    ).resolves.toEqual([]);
  });

  it("counts the names when a thing is related to itself", async () => {
    const auto = fact("2001", SYNONYM, "2001", { lh: "auto", rh: "car" });
    const automobile = fact("2001", SYNONYM, "2001", {
      lh: "automobile",
      rh: "car",
    });
    await expect(
      findDuplicates([auto, automobile], ["500"], noneStored, readings),
    ).resolves.toEqual([]);
    const repeated = await findDuplicates(
      [auto, { ...auto }],
      ["500"],
      noneStored,
      readings,
    );
    expect(repeated.map((d) => d.index)).toEqual([1]);
  });

  it("reports a stored fact in the same roles by its fact UID, either way round", async () => {
    const query = jest
      .fn()
      .mockResolvedValue([
        stored(2, "2000000254", "2006", "2005", "has as part"),
      ]);
    const duplicates = await findDuplicates(
      [fact("2001", SPECIALIZATION, "2004"), fact("2005", PART_OF, "2006")],
      ["500", "600"],
      query,
      readings,
    );
    expect(duplicates).toEqual([
      {
        index: 1,
        message:
          "thing 2006 has as part thing 2005 already exists (fact 2000000254)",
      },
    ]);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toBe(storedFactsQuery);
    expect(params).toEqual([
      ["2001", "2005"],
      [SPECIALIZATION, PART_OF],
      ["2004", "2006"],
      ["thing 2001", "thing 2005"],
      ["thing 2004", "thing 2006"],
      ["500", "600"],
      [],
    ]);
  });

  it("ignores a stored fact in the opposite roles", async () => {
    const query = jest
      .fn()
      .mockResolvedValue([
        stored(1, "2000000300", "2006", "2005", "is a part of"),
      ]);
    await expect(
      findDuplicates([fact("2005", PART_OF, "2006")], ["500"], query, readings),
    ).resolves.toEqual([]);
  });

  it("leaves the facts checked out of the lookup, so a written fact doesn't match itself", async () => {
    await findDuplicates(
      [fact("2001", PART_OF, "2002", {}, "2000000300")],
      ["500"],
      noneStored,
      readings,
    );
    expect(noneStored.mock.calls[0][1][6]).toEqual(["2000000300"]);
  });

  it("looks up only facts whose three UIDs all exist already", async () => {
    await findDuplicates(
      [fact("1", SPECIALIZATION, "730044"), fact("2001", "1225", "730044")],
      ["500"],
      noneStored,
      readings,
    );
    expect(noneStored.mock.calls[0][1][0]).toEqual(["2001"]);

    noneStored.mockClear();
    await findDuplicates(
      [fact("1", SPECIALIZATION, "730044")],
      ["500"],
      noneStored,
      readings,
    );
    expect(noneStored).not.toHaveBeenCalled();
  });

  it("still finds a temp-UID fact repeated in the batch", async () => {
    const duplicates = await findDuplicates(
      [
        fact("1", SPECIALIZATION, "730044"),
        fact("1", SPECIALIZATION, "730044"),
      ],
      ["500"],
      noneStored,
      readings,
    );
    expect(duplicates.map((d) => d.index)).toEqual([1]);
  });
});

describe("assertNoDuplicates", () => {
  it("passes when nothing repeats", async () => {
    await expect(
      assertNoDuplicates(
        [fact("2001", PART_OF, "2002")],
        null,
        noneStored,
        readings,
      ),
    ).resolves.toBeUndefined();
  });

  it("refuses, naming each duplicate", async () => {
    await expect(
      assertNoDuplicates(
        [fact("2001", PART_OF, "2002"), fact("2001", PART_OF, "2002")],
        null,
        noneStored,
        readings,
      ),
    ).rejects.toThrow(
      new DuplicateFactError(
        "Not written: thing 2001 is a part of thing 2002 is given twice (also fact 1 of this batch).",
      ),
    );
  });
});

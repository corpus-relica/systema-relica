import { describe, it, expect, jest } from "@jest/globals";

import { UnresolvedEntityError, resolveEntityNames } from "../entity-names";
import { Uid } from "@relica/types";

// #1103: the writers look up entity names in the caller's collections, and a
// UID the caller can't see fails the preview instead of becoming "Entity N".

function archivist(known: Record<Uid, string>) {
  return {
    getDefinitiveFactsBatch: jest.fn(
      async (uids: Uid[], _visibleCollections: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: known[uid] ? [{ lh_object_name: known[uid] }] : [],
        })),
    ),
  };
}

describe("resolveEntityNames", () => {
  it("looks up names in the caller's collections", async () => {
    const source = archivist({ "40018": "car", "730044": "physical object" });

    const names = await resolveEntityNames(
      source,
      ["40018", "730044", "40018"],
      ["1000006985", "1049"],
    );

    expect(source.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      ["40018", "730044"],
      ["1000006985", "1049"],
    );
    expect(names).toEqual(
      new Map([
        ["40018", "car"],
        ["730044", "physical object"],
      ]),
    );
  });

  it("skips temporary UIDs and anything that isn't a UID", async () => {
    const source = archivist({ "40018": "car" });

    // a number is never a UID (#31), nor "0" or "007"
    const names = await resolveEntityNames(
      source,
      ["1", "99", "40018", undefined, { uid: "5" }, NaN, "0", "007", "40018"],
      ["500"],
    );

    expect(source.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      ["40018"],
      ["500"],
    );
    expect(names).toEqual(new Map([["40018", "car"]]));
  });

  it("looks up 100: temporary UIDs end at 99 (#1263)", async () => {
    const source = archivist({ 100: "entity one hundred" });

    const names = await resolveEntityNames(source, ["99", "100"], ["500"]);

    expect(source.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      ["100"],
      ["500"],
    );
    expect(names).toEqual(new Map([["100", "entity one hundred"]]));
  });

  it("asks Archivist nothing when there is nothing to look up", async () => {
    const source = archivist({});

    expect(await resolveEntityNames(source, ["1", "2"], ["500"])).toEqual(
      new Map(),
    );
    expect(source.getDefinitiveFactsBatch).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", undefined],
    ["empty", []],
  ])(
    "refuses the scope when it is %s, instead of looking up with none",
    async (_, scope) => {
      const source = archivist({ "40018": "car" });

      await expect(
        resolveEntityNames(source, ["40018"], scope as any),
      ).rejects.toThrow("Name lookup needs the caller's visible collections");
      expect(source.getDefinitiveFactsBatch).not.toHaveBeenCalled();
    },
  );

  it("fails with one message for a hidden entity and a missing one", async () => {
    // Archivist answers both with no facts, so the message can't tell them apart
    const source = archivist({ "40018": "car" });

    const error = await resolveEntityNames(
      source,
      ["40018", "1900000001"],
      ["500"],
    )
      .then(() => null)
      .catch((e) => e);

    expect(error).toBeInstanceOf(UnresolvedEntityError);
    expect(error.uids).toEqual(["1900000001"]);
    expect(error.message).toBe(
      "Can't use entity 1900000001: it doesn't exist or isn't visible to you",
    );
  });

  it("names every unresolved UID", async () => {
    const error = await resolveEntityNames(
      archivist({}),
      ["40018", "40019"],
      ["500"],
    )
      .then(() => null)
      .catch((e) => e);

    expect(error.message).toBe(
      "Can't use entities 40018, 40019: they don't exist or aren't visible to you",
    );
  });

  it("treats a name made only of spaces as unresolved", async () => {
    await expect(
      resolveEntityNames(archivist({ "40018": "  " }), ["40018"], ["500"]),
    ).rejects.toBeInstanceOf(UnresolvedEntityError);
  });

  it("lets an Archivist error through", async () => {
    const source = {
      getDefinitiveFactsBatch: jest.fn(async () => {
        throw new Error("Archivist timed out");
      }),
    };

    await expect(
      resolveEntityNames(source as any, ["40018"], ["500"]),
    ).rejects.toThrow("Archivist timed out");
  });
});

import {
  GraphLookup,
  resolveCase,
  resolveRef,
  scopeOf,
  verifyCases,
} from "../../search-eval/resolve";
import { EvalCase } from "../../search-eval/types";
import { Uid } from "@relica/types";

/** #960: resolving and verifying the search eval set (search-eval/resolve.ts). */

// A tiny graph: entity → names and the collection of its facts.
const ENTITIES: Record<Uid, { names: string[]; collection: Uid | null }> = {
  "670024": { names: ["car"], collection: "100" }, // library, public
  "1000006647": { names: ["car"], collection: "100" }, // Relica, public
  "1000006648": { names: ["car"], collection: "100" }, // Relica homonym
  "1000003760": { names: ["marc's vase"], collection: "999" }, // someone's private
  "730000": { names: ["anything", "something"], collection: null }, // global
};
const RELICA: Record<string, Uid[]> = {
  "car|vehicle": ["1000006647", "1000006648"],
  "my car|car": ["1000009999"],
};

const lookup: GraphLookup = {
  findRelica: async (name, kind) => RELICA[`${name}|${kind}`] ?? [],
  namesOf: async (uid) => ENTITIES[uid]?.names ?? [],
  visibleIn: async (uid, scope) => {
    const e = ENTITIES[uid];
    return !!e && (e.collection === null || scope.includes(e.collection));
  },
  publicCollections: async () => ["100"],
};

const evalCase = (over: Partial<EvalCase>): EvalCase => ({
  id: "c",
  bucket: "exact",
  split: "tune",
  query: "car",
  expect: [],
  source: { kind: "synthetic" },
  ...over,
});

describe("search eval refs", () => {
  it("takes a library ref at its UID", async () => {
    expect(await resolveRef(lookup, { uid: "670024", name: "car" })).toEqual({
      uid: "670024",
    });
  });

  it("picks the pinned entity among Relica homonyms", async () => {
    const ref = { name: "car", kind: "vehicle", pin: "1000006648" };
    expect(await resolveRef(lookup, ref)).toEqual({ uid: "1000006648" });
  });

  it("flags drift when the only match is not the pin", async () => {
    const r = await resolveRef(lookup, {
      name: "my car",
      kind: "car",
      pin: "1000001234",
    });
    expect(r.uid).toBe("1000009999");
    expect(r.drift).toMatch(/1000009999 now, pinned 1000001234/);
  });

  it("refuses to guess among homonyms when the pin is gone", async () => {
    const r = await resolveRef(lookup, {
      name: "car",
      kind: "vehicle",
      pin: "1000000001",
    });
    expect(r.uid).toBeNull();
    expect(r.problem).toMatch(/none of them the pin/);
  });

  it("resolves every field of a case, valuesOf included", async () => {
    const r = await resolveCase(
      lookup,
      evalCase({
        expect: [{ uid: "670024", name: "car" }],
        forbid: [{ uid: "1000003760" } as never],
        valuesOf: { name: "car", kind: "vehicle", pin: "1000006647" },
      }),
    );
    expect(r.resolved.expect).toEqual(["670024"]);
    expect(r.resolved.forbid).toEqual(["1000003760"]);
    expect(r.valuesOf).toBe("1000006647");
    expect(r.problems).toEqual([]);
  });

  it("builds benson's scope from his collection and the public ones", async () => {
    expect(await scopeOf(lookup, "7")).toEqual(["7", "100"]);
  });
});

describe("search eval verify", () => {
  const scope = ["7", "100"];

  it("passes a case whose answers benson can see, global included", async () => {
    const { problems } = await verifyCases(
      lookup,
      [
        evalCase({
          expect: [
            { uid: "670024", name: "car" },
            { uid: "730000", name: "something" },
          ],
        }),
      ],
      scope,
    );
    expect(problems).toEqual([]);
  });

  it("reports a renamed library entity and a hidden answer", async () => {
    const { problems } = await verifyCases(
      lookup,
      [
        evalCase({
          expect: [
            { uid: "670024", name: "automobile" },
            { uid: "1000003760", name: "marc's vase" },
          ],
        }),
      ],
      scope,
    );
    expect(problems.map((p) => p.problem)).toEqual([
      `670024 isn't named "automobile" any more`,
      "1000003760 is hidden from benson",
    ]);
  });

  it("reports a forbidden entity benson can see", async () => {
    const { problems } = await verifyCases(
      lookup,
      [evalCase({ forbid: [{ uid: "670024", name: "car" }] })],
      scope,
    );
    expect(problems[0].problem).toMatch(/forbidding it tests nothing/);
  });

  it("reports a Relica ref with no match and an entity with no facts", async () => {
    const { problems } = await verifyCases(
      lookup,
      [
        evalCase({
          expect: [
            { name: "bicycle", kind: "vehicle", pin: "1000000002" },
            { uid: "12345", name: "ghost" },
          ],
        }),
      ],
      scope,
    );
    expect(problems.map((p) => p.problem)).toEqual([
      'no "bicycle" under "vehicle"',
      "12345 has no facts",
    ]);
  });
});

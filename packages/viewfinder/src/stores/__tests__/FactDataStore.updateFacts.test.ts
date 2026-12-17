import type { Fact } from "@relica/types";
import FactDataStore from "../FactDataStore";

// #1377: facts the graph rewrote replace the held ones, in place; a fact this
// session doesn't hold is never added.
const fact = (uid: number, lh_object_name = "Dick Jones"): Fact => ({
  fact_uid: String(uid),
  lh_object_uid: "1900983559",
  lh_object_name,
  rel_type_uid: "1225",
  rh_object_uid: "990010",
});

let store: FactDataStore;

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  store = new FactDataStore();
  store.facts = [fact(10), fact(11), fact(12)];
});

it("replaces the held facts it is given, keeping their order", () => {
  store.updateFacts([fact(11, "Richard Jones"), fact(10, "Richard Jones")]);

  expect(store.facts).toEqual([
    fact(10, "Richard Jones"),
    fact(11, "Richard Jones"),
    fact(12),
  ]);
});

it("never adds a fact the session doesn't hold", () => {
  store.updateFacts([fact(99, "Richard Jones")]);

  expect(store.facts.map((f) => f.fact_uid)).toEqual(["10", "11", "12"]);
});

it("never matches a fact UID given as a number (#33)", () => {
  store.updateFacts([{ ...fact(12, "Richard Jones"), fact_uid: 12 as any }]);

  expect(store.facts[2].lh_object_name).toBe("Dick Jones");
});

it("keeps the same array when nothing it holds changed", () => {
  const before = store.facts;

  store.updateFacts([fact(99)]);

  expect(store.facts).toBe(before);
});

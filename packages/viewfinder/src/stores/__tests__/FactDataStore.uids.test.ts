import type { Fact } from "@relica/types";
import FactDataStore from "../FactDataStore";

// #33: the store holds facts as Archivist answers them, UIDs as text. A
// number list like [1146, 1225, 1726] matches no text relation, so the
// definitive facts came back empty without an error.

const fact = (fact_uid: string, lh: string, rel: string, rh: string): Fact => ({
  fact_uid,
  lh_object_uid: lh,
  rel_type_uid: rel,
  rh_object_uid: rh,
});

let store: FactDataStore;

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  store = new FactDataStore();
  store.addFacts([
    fact("2000000001", "#34E-1", "1726", "928233"),
    fact("2000000002", "#34E-1", "5025", "1000000099"),
    fact("2000000003", "1000000099", "1225", "550020"),
    fact("2000000004", "#340E-2", "1726", "928234"),
  ]);
});

afterEach(() => jest.restoreAllMocks());

it("finds a # number's defining fact", () => {
  expect(store.findDefinitiveFacts("#34E-1").map((f) => f.fact_uid)).toEqual([
    "2000000001",
  ]);
});

it("finds an individual's classification", () => {
  expect(
    store.findDefinitiveFacts("1000000099").map((f) => f.fact_uid),
  ).toEqual(["2000000003"]);
});

it("keeps 3.4 and 3.40 apart", () => {
  expect(store.findAllRelatedFacts("#34E-1").map((f) => f.fact_uid)).toEqual([
    "2000000001",
    "2000000002",
  ]);
  expect(store.findAllRelatedFacts("#340E-2").map((f) => f.fact_uid)).toEqual([
    "2000000004",
  ]);
});

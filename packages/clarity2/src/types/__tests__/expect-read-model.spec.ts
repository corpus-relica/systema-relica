import { describe, it, expect } from "@jest/globals";

import { expectReadModel } from "./expect-read-model";

// #1247: the reader specs check every model they read against its read
// schema. This pins that the check can fail.

const kindOfPhysicalObject = {
  uid: "40018",
  name: "car",
  nature: "kind",
  category: "physical-object",
  definitions: ["that is a road vehicle"],
  supertypes: [{ uid: "730044", name: "kind 730044" }],
};

describe("expectReadModel", () => {
  it("accepts a model its schema describes", () => {
    expect(() => expectReadModel(kindOfPhysicalObject)).not.toThrow();
  });

  it("refuses a field the schema doesn't declare", () => {
    expect(() =>
      expectReadModel({ ...kindOfPhysicalObject, possible_roles: [] }),
    ).toThrow("possible_roles");
  });

  it("refuses a declared field of the wrong shape", () => {
    expect(() =>
      expectReadModel({
        ...kindOfPhysicalObject,
        possible_kinds_of_roles: ["4729"],
      }),
    ).toThrow("possible_kinds_of_roles");
  });

  it("picks the schema by nature, category and time type", () => {
    const point = {
      uid: "1",
      name: "a point",
      nature: "individual",
      category: "aspect",
      classifiers: [{ uid: "550023", name: "kind 550023" }],
      type: "point_in_time",
      timestamp_value: 0,
      unix_time_ms: 0,
      iso_string: "1970-01-01T00:00:00.000Z",
      formatted_display: "1970-01-01 00:00:00 UTC",
    };
    expect(() => expectReadModel(point)).not.toThrow();
    expect(() =>
      expectReadModel({ ...point, type: "point-in-time" }),
    ).toThrow();
    expect(() =>
      expectReadModel({
        uid: "2",
        name: "overcast",
        nature: "qualification",
        category: "aspect",
        definitions: [],
        supertypes: [],
      }),
    ).toThrow("supertypes");
  });
});

import type { FieldSpec } from "@relica/types";
import {
  acceptProposal,
  constraintOf,
  describeValue,
  isEntityRef,
  parseCardinality,
  pickerOf,
  previewCsv,
  sameStep,
  stampOf,
  searchOf,
  valueTypeOf,
  withCell,
  withItem,
} from "../sessionValues";

// #1157: the session page's value logic, without rendering.

const supertype: FieldSpec = {
  id: "supertype",
  label: "Supertype",
  required: true,
  valueType: "entity",
  sources: [{ kind: "search", search: { type: "constraint", uid: "730044" } }],
};
const functions: FieldSpec = {
  id: "intended-functions",
  label: "Intended functions",
  required: false,
  valueType: "entity",
  many: true,
  sources: [{ kind: "search", search: { type: "constraint", uid: "193671" } }],
};
const aspects: FieldSpec = {
  id: "defining-aspects",
  label: "Defining aspects",
  required: false,
  sources: [],
  columns: [
    {
      id: "aspect",
      label: "Aspect",
      required: true,
      valueType: "entity",
      sources: [],
    },
    {
      id: "value",
      label: "Value",
      required: true,
      valueType: "entity",
      sources: [
        {
          kind: "search",
          search: { type: "values-of", fromColumn: "aspect" },
        },
        { kind: "context" },
      ],
    },
  ],
};
const bicycle = { uid: "500", name: "bicycle", isDraft: false };
const transport = { uid: "600", name: "transport", isDraft: false };

describe("session values", () => {
  it("replaces a single value with an accepted proposal", () => {
    expect(acceptProposal(supertype, null, { value: bicycle })).toEqual(
      bicycle,
    );
  });

  it("adds an accepted proposal to a list once", () => {
    const once = acceptProposal(functions, [], { value: transport });
    expect(once).toEqual([transport]);
    expect(acceptProposal(functions, once, { value: transport })).toEqual([
      transport,
    ]);
  });

  it("puts an accepted proposal in its row cell, or a new row", () => {
    const rows = [{ aspect: null, value: null }];
    expect(
      acceptProposal(aspects, rows, {
        value: bicycle,
        row: 0,
        column: "aspect",
      }),
    ).toEqual([{ aspect: bicycle, value: null }]);
    expect(
      acceptProposal(aspects, rows, { value: "electric", column: "value" }),
    ).toEqual([
      { aspect: null, value: null },
      { aspect: null, value: "electric" },
    ]);
  });

  it("searches a cell among the values of the row's picked kind, not a draft's", () => {
    const search = searchOf(aspects.columns![1])!;
    expect(
      constraintOf(search, {
        aspect: { uid: "550003", name: "colour", isDraft: false },
      }),
    ).toBe("550003");
    expect(
      constraintOf(search, {
        aspect: { uid: "-2", name: "propulsion", isDraft: true },
      }),
    ).toBeUndefined();
    expect(constraintOf(searchOf(supertype)!)).toBe("730044");
  });

  // #33: a pick's UID is text; a draft's is negative text (#31). The old
  // checks (`typeof uid === "number"`, `uid > 0`) refused every text pick.
  it("takes a picked # number and tells it from a draft", () => {
    const three = { uid: "#34E-1", name: "3.4", isDraft: false };
    expect(isEntityRef(three)).toBe(true);
    expect(isEntityRef({ uid: "-1", name: "new", isDraft: true })).toBe(true);
    expect(isEntityRef({ uid: 730044, name: "physical object" })).toBe(false);
    expect(isEntityRef({ uid: "007", name: "bond" })).toBe(false);
    expect(
      constraintOf(searchOf(aspects.columns![1])!, { aspect: three }),
    ).toBe("#34E-1");
  });

  it("opens the picker on kinds, individuals or values (#1209)", () => {
    expect(pickerOf(searchOf(supertype)!)).toBe("kinds");
    expect(pickerOf({ type: "individuals-of", uid: "730044" })).toBe(
      "individuals",
    );
    expect(pickerOf(searchOf(aspects.columns![1])!)).toBe("values");
  });

  it("changes, adds and removes list items and cells", () => {
    expect(withItem([1, 2], 2, 3)).toEqual([1, 2, 3]);
    expect(withItem([1, 2], 0, null)).toEqual([2]);
    expect(withCell([{ a: null }], 0, "a", "x")).toEqual([{ a: "x" }]);
  });

  it("reads cardinalities as people type them", () => {
    expect(parseCardinality("1,1")).toEqual({ min: 1, max: 1 });
    expect(parseCardinality("0 - n")).toEqual({ min: 0, max: "n" });
    expect(parseCardinality("2,1")).toBeNull();
    expect(parseCardinality("lots")).toBeNull();
  });

  it("describes values in plain words", () => {
    expect(describeValue({ uid: "-1", name: "hub motor", isDraft: true })).toBe(
      "hub motor (new)",
    );
    expect(describeValue({ min: 0, max: "n" })).toBe("0–n");
    expect(describeValue([])).toBe("—");
    expect(
      valueTypeOf({
        id: "x",
        label: "x",
        required: false,
        sources: [{ kind: "context" }],
      }),
    ).toBe("text");
  });

  it("keeps proposals only on the step of the frame they were asked for", () => {
    const vm = (frameId: string, stepId: string) => ({
      sessionId: "s",
      activeFrame: { frameId },
      currentStep: { id: stepId },
    });
    const stamp = stampOf(vm("root", "dnkpo-what"));
    expect(sameStep(stamp, vm("root", "dnkpo-what"))).toBe(true);
    // A child's first step has the same field ids: not the same step.
    expect(sameStep(stamp, vm("child", "dnkpo-what"))).toBe(false);
    expect(sameStep(stamp, vm("root", "dnkpo-names"))).toBe(false);
    expect(sameStep(stamp, null)).toBe(false);
  });
});

describe("previewCsv", () => {
  it("gives every fact and column, quoting what needs it, with Archivist's reasons", () => {
    const csv = previewCsv({
      key: "k",
      errors: [],
      warnings: [],
      facts: [
        {
          lh_object_uid: "4",
          lh_object_name: "bicycle wheel",
          rel_type_uid: "5519",
          rel_type_name: "is by definition a possible part of a",
          rh_object_uid: "19",
          rh_object_name: "bicycle",
          lh_cardinalities: "2,2",
        },
        {
          lh_object_uid: "7",
          lh_object_name: "bicycle saddle",
          rel_type_uid: "1146",
          rel_type_name: "is a specialization of",
          rh_object_uid: "730063",
          rh_object_name: "artefact",
          partial_definition: 'the "seat", where a rider sits',
        },
      ],
      factCheck: {
        status: "checked",
        valid: false,
        validationErrors: [{ index: 1, message: "no such role" }],
      },
    });
    const lines = csv.trimEnd().split("\n");
    expect(lines[0]).toBe(
      "lh_object_uid,lh_object_name,rel_type_uid,rel_type_name,rh_object_uid,rh_object_name,lh_cardinalities,rh_cardinalities,partial_definition,full_definition,uom_uid,uom_name,archivist",
    );
    expect(lines[1]).toBe(
      '4,bicycle wheel,5519,is by definition a possible part of a,19,bicycle,"2,2",,,,,,',
    );
    expect(lines[2]).toBe(
      '7,bicycle saddle,1146,is a specialization of,730063,artefact,,,"the ""seat"", where a rider sits",,,,no such role',
    );
  });
});

import { GellishBaseService } from "../gellish-base.service";

/**
 * getNames()[0] is taken as a thing's name (the method interpreter, Submit's
 * name filling): its own defining names come before its synonyms (#1269).
 */
describe("GellishBaseService.getNames order", () => {
  const named = (names: string[]) => names.map((n) => ({ lh_object_name: n }));

  function service(rows: {
    spec?: string[];
    cls?: string[];
    syn?: string[];
    qual?: string[];
    inv?: string[];
    base?: string[];
  }) {
    const svc = new GellishBaseService(
      { execQuery: jest.fn(async () => named(rows.qual ?? [])) } as any,
      {} as any,
    );
    svc._getSpecializationFactInternal = jest.fn(async () =>
      named(rows.spec ?? []),
    ) as any;
    svc._getClassificationFactInternal = jest.fn(async () =>
      named(rows.cls ?? []),
    ) as any;
    svc._getSynonymsInternal = jest.fn(async () =>
      named(rows.syn ?? []),
    ) as any;
    svc._getBasePhrasesInternal = jest.fn(async () => rows.base ?? []) as any;
    svc._getInversesInternal = jest.fn(async () =>
      (rows.inv ?? []).map((n) => ({
        lh_object_name: n,
        rh_object_name: "fwd",
      })),
    ) as any;
    return svc;
  }

  it("names a value by its qualification, not its synonym", async () => {
    const svc = service({ qual: ["French"], syn: ["francais"] });
    expect(await svc.getNames("910039")).toEqual(["French", "francais"]);
  });

  it("keeps kinds and individuals first, inverses last", async () => {
    const svc = service({
      spec: ["car"],
      syn: ["automobile"],
      inv: ["is driven by"],
    });
    expect(await svc.getNames("1")).toEqual([
      "car",
      "automobile",
      "is driven by",
    ]);
    expect(
      await service({ cls: ["Zephyr"], syn: ["Z"] }).getNames("2"),
    ).toEqual(["Zephyr", "Z"]);
  });

  it("lists a relation's base phrases (6066) after its name, before its other names (#17)", async () => {
    const svc = service({
      spec: ["classification of an individual thing"],
      base: ["is classified as a", "is an"],
      syn: ["classification"],
      inv: ["is a classifier of"],
    });
    const { allNames, inverseNames } = await svc.getNamesWithInverses("1225");
    expect(allNames).toEqual([
      "classification of an individual thing",
      "is classified as a",
      "is an",
      "classification",
      "is a classifier of",
    ]);
    expect([...inverseNames]).toEqual(["is a classifier of"]);
  });
});

import { GellishBaseService } from "../gellish-base.service";
import { publicCollectionsQuery } from "../../fact/public-collections";

describe("GellishBaseService.getNames", () => {
  interface Names {
    spec?: string[];
    cls?: string[];
    syn?: string[];
    qual?: string[];
    inv?: string[];
    base?: string[];
  }

  const RELATION: Record<keyof Names, string> = {
    spec: "rel_type_uid = '1146'",
    cls: "rel_type_uid = '1225'",
    syn: "rel_type_uid = '1981'",
    qual: "rel_type_uid = '1726'",
    inv: "rel_type_uid = '1986'",
    base: "rel_type_uid = '6066'",
  };

  function service(rows: Names) {
    const execQuery = jest.fn(async (sql: string, _params: unknown[]) => {
      if (sql === publicCollectionsQuery) return [{ uid: "1049" }];
      const kind = (Object.keys(RELATION) as (keyof Names)[]).find((k) =>
        sql.includes(RELATION[k]),
      );
      return (kind ? rows[kind] ?? [] : []).map((name) => ({
        lh_object_name: name,
        rh_object_name: "fwd",
      }));
    });
    const svc = new GellishBaseService({ execQuery } as any, {} as any);
    return { svc, execQuery };
  }

  it("names a value by its qualification, not its synonym", async () => {
    const { svc } = service({ qual: ["French"], syn: ["francais"] });
    expect(await svc.getNames("910039", null)).toEqual(["French", "francais"]);
  });

  it("keeps kinds and individuals first, inverses last", async () => {
    const kind = service({
      spec: ["car"],
      syn: ["automobile"],
      inv: ["is driven by"],
    });
    expect(await kind.svc.getNames("1", null)).toEqual([
      "car",
      "automobile",
      "is driven by",
    ]);
    const individual = service({ cls: ["Zephyr"], syn: ["Z"] });
    expect(await individual.svc.getNames("2", null)).toEqual(["Zephyr", "Z"]);
  });

  it("lists a relation's base phrases (6066) after its name, before its other names (#17)", async () => {
    const { svc } = service({
      spec: ["classification of an individual thing"],
      base: ["is classified as a", "is an"],
      syn: ["classification"],
      inv: ["is a classifier of"],
    });
    const { allNames, inverseNames } = await svc.getNamesWithInverses(
      "1225",
      null,
    );
    expect(allNames).toEqual([
      "classification of an individual thing",
      "is classified as a",
      "is an",
      "classification",
      "is a classifier of",
    ]);
    expect([...inverseNames]).toEqual(["is a classifier of"]);
  });

  it("reads every name from the caller's and the public collections only", async () => {
    const { svc, execQuery } = service({ cls: ["Zephyr"] });
    await svc.getNames("2", ["500"]);

    const reads = execQuery.mock.calls.filter(
      ([sql]) => sql !== publicCollectionsQuery,
    );
    expect(reads).toHaveLength(6);
    for (const [, params] of reads) {
      expect(params).toEqual(["2", ["500", "1049"]]);
    }
  });
});

import { FactHandlers } from "../fact.handlers";

/**
 * Unit tests for FactHandlers.handleGetRelationNames (#832).
 * The handler turns getNamesWithInverses() into a stable, de-duplicated ordered
 * list of { label, isInverse } forms (canonical + synonyms, then inverses).
 */
describe("FactHandlers.handleGetRelationNames (#832)", () => {
  let getNamesWithInverses: jest.Mock;
  let handlers: FactHandlers;
  const client: any = {};

  beforeEach(() => {
    getNamesWithInverses = jest.fn();
    const gellishBaseService: any = { getNamesWithInverses };
    handlers = new FactHandlers(
      {} as any, // factService
      gellishBaseService,
    );
  });

  it("builds an ordered list with isInverse derived from the inverse set", async () => {
    getNamesWithInverses.mockResolvedValue({
      allNames: ["is classified as a", "is an", "classifies"],
      inverseNames: new Set(["classifies"]),
    });

    const res = await handlers.handleGetRelationNames({ uid: "1225" }, client);

    expect(res.forms).toEqual([
      { label: "is classified as a", isInverse: false },
      { label: "is an", isInverse: false },
      { label: "classifies", isInverse: true },
    ]);
  });

  it("de-duplicates repeated names, keeping first occurrence/order", async () => {
    getNamesWithInverses.mockResolvedValue({
      allNames: ["is a", "is a", "is an", "contains", "contains"],
      inverseNames: new Set(["contains"]),
    });

    const res = await handlers.handleGetRelationNames({ uid: "42" }, client);

    expect(res.forms.map((f) => f.label)).toEqual([
      "is a",
      "is an",
      "contains",
    ]);
    expect(res.forms.find((f) => f.label === "contains")?.isInverse).toBe(true);
  });

  it("passes the coerced numeric uid through", async () => {
    getNamesWithInverses.mockResolvedValue({
      allNames: [],
      inverseNames: new Set(),
    });

    await handlers.handleGetRelationNames({ uid: "1225" } as any, client);

    expect(getNamesWithInverses).toHaveBeenCalledWith(1225);
  });

  it("filters out falsy labels", async () => {
    getNamesWithInverses.mockResolvedValue({
      allNames: ["", null, "real"],
      inverseNames: new Set(),
    });

    const res = await handlers.handleGetRelationNames({ uid: "7" }, client);

    expect(res.forms).toEqual([{ label: "real", isInverse: false }]);
  });

  it("tolerates a null allNames", async () => {
    getNamesWithInverses.mockResolvedValue({
      allNames: null,
      inverseNames: new Set(),
    });

    const res = await handlers.handleGetRelationNames({ uid: "7" }, client);

    expect(res).toEqual({ forms: [] });
  });
});

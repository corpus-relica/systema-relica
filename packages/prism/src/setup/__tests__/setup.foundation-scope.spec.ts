import { SetupService } from "../setup.service";

describe("SetupService: what setup tells Archivist it sees (#190)", () => {
  const LOADED = ["1042", "1049", "1000000000"];
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    spies.push(
      jest.spyOn(console, "log").mockImplementation(() => undefined),
      jest.spyOn(console, "error").mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  it("describes setup as seeing every collection it loaded", async () => {
    const postgres = {
      query: jest.fn(async (sql: string) => ({
        rows: sql.includes("SELECT DISTINCT f.collection_uid")
          ? LOADED.map((collection_uid) => ({ collection_uid }))
          : [],
      })),
    };
    const archivist = {
      isConnected: jest.fn(() => true),
      connect: jest.fn(),
      calibrateTempUIDCounters: jest.fn().mockResolvedValue({}),
      createKind: jest.fn().mockResolvedValue({ lh_object_uid: "1000000600" }),
      createIndividual: jest
        .fn()
        .mockResolvedValue({ fact: { lh_object_uid: "1000000601" } }),
      createFact: jest.fn().mockResolvedValue({}),
    };
    const service = new SetupService(
      postgres as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      archivist as any,
      {} as any,
    );
    await (service as any).createFoundationEntities();

    const sees = {
      visibleCollections: LOADED,
      writableCollections: [],
      isAdmin: true,
    };
    expect(archivist.createKind.mock.calls.map((c) => c.at(-1))).toEqual([
      sees,
    ]);
    expect(archivist.createIndividual.mock.calls.map((c) => c.at(-1))).toEqual([
      sees,
    ]);
    expect(
      archivist.createFact.mock.calls.map(([fact]) => fact.callerScope),
    ).toEqual(LOADED.map(() => sees));
  });
});

import {
  CutOffService,
  CUT_OFF_SETTINGS,
  ADMIN_WHY,
  GLOBAL_WHY,
  LOOP_WHY,
} from "../cut-off.service";
import { cutOffBreaksQuery } from "../cut-off.sql";

const MINE = "1900000001";
const LIBRARY = "1049";

const scope = (isAdmin = false) => ({
  visibleCollections: [MINE, LIBRARY],
  writableCollections: [MINE],
  defaultCollectionId: MINE,
  isAdmin,
});

const row = (over: Record<string, unknown>) => ({
  uid: "9001",
  shape: "dead-end",
  name: "Nowhere",
  collection_uid: String(MINE),
  collection_name: "benson's Facts",
  visible: true,
  kinds: 0,
  values: 0,
  individuals: 0,
  hidden_below: 0,
  members: [],
  sample: [],
  ...over,
});

describe("things cut off from anything, listed (#1397)", () => {
  let execQuery: jest.Mock;
  let service: CutOffService;

  beforeEach(() => {
    execQuery = jest.fn();
    service = new CutOffService({ execQuery } as any);
    service.now = () => new Date("2026-10-25T00:00:00.000Z");
  });

  it("names only visible breaks, biggest first, and counts the rest", async () => {
    execQuery.mockResolvedValue([
      row({ uid: "9001", kinds: 1 }),
      row({ uid: "9002", kinds: 3, values: 1 }),
      row({ uid: "9003", visible: false, name: null, collection_uid: null }),
    ]);
    const list = await service.list(scope());
    expect(execQuery).toHaveBeenCalledWith(
      cutOffBreaksQuery,
      [[MINE, LIBRARY]],
      CUT_OFF_SETTINGS,
    );
    expect(list.breaks.map((b) => b.uid)).toEqual(["9002", "9001"]);
    expect(list).toEqual(
      expect.objectContaining({
        total: 2,
        hidden: 1,
        computedAt: "2026-10-25T00:00:00.000Z",
      }),
    );
  });

  it("caps the list but still counts every visible break", async () => {
    execQuery.mockResolvedValue(
      Array.from({ length: 5 }, (_, i) => row({ uid: String(9000 + i) })),
    );
    const list = await service.list(scope(), 2);
    expect(list.breaks).toHaveLength(2);
    expect(list.total).toBe(5);
  });

  it("offers attach only on a dead end in a collection the caller may write", async () => {
    execQuery.mockResolvedValue([
      row({ uid: "1" }),
      row({
        uid: "2",
        collection_uid: String(LIBRARY),
        collection_name: "library",
      }),
      row({ uid: "3", collection_uid: null, collection_name: null }),
      row({ uid: "4", shape: "loop" }),
    ]);
    const asUser = new Map(
      (await service.list(scope())).breaks.map((b) => [b.uid, b]),
    );
    expect(asUser.get("1")).toEqual(
      expect.objectContaining({ canAttach: true, why: null }),
    );
    expect(asUser.get("2")).toEqual(
      expect.objectContaining({ canAttach: false, why: ADMIN_WHY }),
    );
    expect(asUser.get("3")).toEqual(
      expect.objectContaining({
        canAttach: false,
        why: GLOBAL_WHY,
        collection: null,
      }),
    );
    expect(asUser.get("4")).toEqual(
      expect.objectContaining({ canAttach: false, why: LOOP_WHY }),
    );

    const asAdmin = new Map(
      (await service.list(scope(true))).breaks.map((b) => [b.uid, b]),
    );
    expect(["1", "2", "3"].map((uid) => asAdmin.get(uid)?.canAttach)).toEqual([
      true,
      true,
      true,
    ]);
    expect(asAdmin.get("4")?.canAttach).toBe(false);
  });
});

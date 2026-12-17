import { PointInTimeReader } from "../point-in-time/point-in-time.reader";
import { ArchivistService } from "../../../core/archivist/archivist.service";

// A point on dev: pt-t.1753378200000 > 5025 > 1753378200000 (value 1000000036).
describe("PointInTimeReader (#1226)", () => {
  const getRelatedFacts = jest.fn();
  const reader = new PointInTimeReader({
    getRelatedFacts,
  } as unknown as ArchivistService);
  const base = { uid: "1000000054", name: "pt-t.1753378200000" };

  beforeEach(() => getRelatedFacts.mockReset());

  it("reads the time from the value's name, not its UID", async () => {
    getRelatedFacts.mockResolvedValue([
      {
        lh_object_uid: "1000000054",
        rel_type_uid: "5025",
        rh_object_uid: "1000000036",
        rh_object_name: "1753378200000",
      },
    ]);

    const model = await reader.enrichPointInTimeAspect(base, ["1"]);

    expect(model.unix_time_ms).toBe(1753378200000);
    expect(model.timestamp_value).toBe(1753378200000);
    expect(model.iso_string).toBe("2025-07-24T17:30:00.000Z");
    expect(model.formatted_display).toBe("2025-07-24 17:30:00 UTC");
    expect(getRelatedFacts).toHaveBeenCalledWith("1000000054", "5025", ["1"]);
  });

  it("gives no time, not 1970, for a point with no value", async () => {
    getRelatedFacts.mockResolvedValue([]);

    const model = await reader.enrichPointInTimeAspect(base, ["1"]);

    expect(model.unix_time_ms).toBeNull();
    expect(model.iso_string).toBeNull();
    expect(model.formatted_display).toBeNull();
  });
});

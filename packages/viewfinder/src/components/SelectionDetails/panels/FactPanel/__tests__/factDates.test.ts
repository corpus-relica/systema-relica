import { factDates } from "../factDates";

const valueOf = (rows: ReturnType<typeof factDates>, key: string) =>
  rows.find((row) => row.key === key)?.value;

describe("factDates (#1451)", () => {
  it("shows created_at as Created, never effective_from", () => {
    const rows = factDates({
      created_at: "2026-11-29T22:00:00.000Z",
      effective_from: "1994-01-01",
      latest_update: "2026-11-29T22:00:00.000Z",
    } as any);
    expect(valueOf(rows, "Created")).toBe("2026-11-29T22:00:00.000Z");
  });

  it("shows a date, not Unknown, for a fact with created_at and no effective_from", () => {
    const rows = factDates({
      created_at: "2026-11-29T22:00:00.000Z",
      effective_from: null,
      latest_update: "2026-11-29T22:00:00.000Z",
    } as any);
    expect(valueOf(rows, "Created")).toBe("2026-11-29T22:00:00.000Z");
    expect(valueOf(rows, "Created")).not.toBe("Unknown");
  });

  it("falls back to updated_at for Last Modified when latest_update is empty", () => {
    const rows = factDates({
      created_at: "2026-11-29T22:00:00.000Z",
      latest_update: null,
      updated_at: "2026-11-30T08:00:00.000Z",
    });
    expect(valueOf(rows, "Last Modified")).toBe("2026-11-30T08:00:00.000Z");
    expect(valueOf(factDates({}), "Last Modified")).toBe("Unknown");
  });
});

import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import TemporalAspectDetails, {
  isTemporal,
  whenText,
} from "../IndividualDetails/Temporal";
import IndividualSection from "../IndividualDetails/IndividualSection";

const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));
jest.mock("../IndividualDetails/PhysicalObject", () => () => null);

const at = (
  rel: number,
  uid: number,
  name: string,
  factUid = uid,
): {
  relation: { uid: string; name: string };
  thing: any;
  factUid: string;
} => ({
  relation: { uid: String(rel), name: "" },
  thing: { uid: String(uid), name },
  factUid: String(factUid),
});

// Shaped like dev's models (#1231).
describe("a time's panel", () => {
  it("shows a point's time and what it is the time of", () => {
    const point = {
      uid: "1000006736",
      name: "TheCollision - point in time",
      type: "point_in_time",
      unix_time_ms: Date.UTC(2026, 9, 1, 14, 30),
      time_of: [at(4800, 1000006709, "TheCollision")],
      start_of: [{ uid: "5", name: "period·1" }],
      end_of: [],
    };
    render(<TemporalAspectDetails {...point} />);

    expect(whenText(point, "UTC")).toBe("Oct 1, 2026, 14:30");
    expect(screen.getByText("Time of")).toBeInTheDocument();
    expect(screen.getByText("TheCollision")).toBeInTheDocument();
    expect(screen.getByText("Start of")).toBeInTheDocument();
    expect(screen.queryByText("End of")).not.toBeInTheDocument();
    expect(screen.queryByText("Period of")).not.toBeInTheDocument();
  });

  it("shows a period's times and tells a deadline from a period", () => {
    const start = Date.UTC(2026, 7, 22, 9, 0);
    const period = {
      uid: "1000007007",
      name: "period·1787554798999",
      type: "period_in_time",
      start_point: { uid: "1", unix_time_ms: start },
      end_point: { uid: "2", unix_time_ms: start + 2 * 3600000 },
      duration_ms: 2 * 3600000,
      time_of: [
        at(4871, 1000006832, "Paint the roof"),
        at(4872, 1000001686, "burger assembly"),
      ],
    };
    render(<TemporalAspectDetails {...period} />);

    expect(whenText(period, "UTC")).toBe("Aug 22, 2026, 09:00 → 11:00 (2 h)");
    expect(screen.getByText("Deadline of")).toBeInTheDocument();
    expect(screen.getByText("Paint the roof")).toBeInTheDocument();
    expect(screen.getByText("Period of")).toBeInTheDocument();
  });

  it("says a period with no end is ongoing", () => {
    expect(
      whenText(
        {
          uid: "1",
          name: "p",
          type: "period_in_time",
          start_point: { uid: "1", unix_time_ms: Date.UTC(2026, 6, 12, 6, 28) },
        },
        "UTC",
      ),
    ).toBe("since Jul 12, 2026, 06:28, ongoing");
  });

  it("reads a date, a month and a year from the calendar", () => {
    const date = (calendar_date: any) => ({
      uid: "1",
      name: "d",
      calendar_date,
    });
    expect(whenText(date({ year: 1978, month: 5, day: 14 }))).toBe(
      "May 14, 1978",
    );
    expect(whenText(date({ year: 2026, month: 3, day: null }))).toBe(
      "March 2026",
    );
    expect(whenText(date({ year: 2026, month: null, day: null }))).toBe("2026");
  });

  it("is what an aspect gets when it is a time, not 'Aspect of / Value'", () => {
    render(
      <IndividualSection
        data={{
          category: "aspect",
          uid: "19780514",
          name: "05/14/1978",
          calendar_date: { year: 1978, month: 5, day: 14 },
          time_of: [at(4866, 1000000081, "Marc-Philippe")],
        }}
      />,
    );

    expect(screen.getByText("When")).toBeInTheDocument();
    expect(screen.getByText("Birth date of")).toBeInTheDocument();
    expect(screen.queryByText("Value")).not.toBeInTheDocument();
    expect(isTemporal({ category: "aspect" })).toBe(false);
  });
});

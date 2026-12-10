import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import StateKindDetails from "../KindDetails/State";
import IndividualStateDetails from "../IndividualDetails/State";
import { formatDuration, formatPeriod } from "../shared/time";

// Clicking a name loads it in the graph; the socket and stores stay out.
const loadInGraph = jest.fn();
jest.mock("../shared/useLoadInGraph", () => ({
  useLoadInGraph: () => loadInGraph,
}));

beforeEach(() => loadInGraph.mockClear());

// Shaped like the models Clarity2 returns (#1155).
describe("state kind panel", () => {
  it("lists the kind's defining aspects with their values", () => {
    render(
      <StateKindDetails
        definitive_kinds_of_aspects={[
          {
            uid: "502",
            name: "sky of a clear-weather state",
            grantedBy: { uid: "900", name: "clear-weather state" },
            own: true,
            factUid: "1",
            value: { uid: "910", name: "clear" },
          },
        ]}
      />,
    );

    expect(screen.getByText("Defining Aspects (1)")).toBeInTheDocument();
    expect(screen.getByText("▾ Own (1)")).toBeInTheDocument();
    expect(
      screen.getByText("sky of a clear-weather state"),
    ).toBeInTheDocument();
    expect(screen.getByText(": clear")).toBeInTheDocument();
  });

  it("shows nothing for a kind with no defining aspects (weather state)", () => {
    const { container } = render(
      <StateKindDetails definitive_kinds_of_aspects={[]} />,
    );

    expect(screen.queryByText(/Defining Aspects/)).not.toBeInTheDocument();
    expect(container.textContent).toBe("");
  });
});

// Jul 12, 2026 06:28:48 UTC and 7 h 45 min later.
const START = Date.UTC(2026, 6, 12, 6, 28, 48);
const END = START + (7 * 60 + 45) * 60000;

describe("period text", () => {
  const period = (start: number | null, end: number | null) => ({
    uid: "1",
    name: "period·1",
    start_ms: start,
    end_ms: end,
    duration_ms: start != null && end != null ? end - start : null,
  });

  it("shows start, end and duration, the end's date only on another day", () => {
    expect(formatPeriod(period(START, END), "UTC")).toBe(
      "Jul 12, 2026, 06:28 → 14:13 (7 h 45 min)",
    );
    expect(formatPeriod(period(START, START + 26 * 3600000), "UTC")).toBe(
      "Jul 12, 2026, 06:28 → Jul 13, 2026, 08:28 (1 d 2 h)",
    );
  });

  it("says a current state's period is ongoing", () => {
    expect(formatPeriod(period(START, null), "UTC")).toBe(
      "since Jul 12, 2026, 06:28, ongoing",
    );
  });

  it("says so when a period has no times", () => {
    expect(formatPeriod(period(null, null), "UTC")).toBe("no times recorded");
  });

  it("writes durations in days, hours and minutes", () => {
    expect(formatDuration(2326)).toBe("2 s");
    expect(formatDuration(12 * 60000)).toBe("12 min");
    expect(formatDuration(3 * 3600000)).toBe("3 h");
    expect(formatDuration(2 * 86400000)).toBe("2 d");
  });
});

describe("individual state panel", () => {
  // "San Francisco - state" on dev, as Clarity2's model gives it (#1155).
  const sfState = {
    state_of: [{ uid: "1000003765", name: "San Francisco" }],
    period: {
      uid: "1000006388",
      name: "period·1783900128217",
      start_ms: START,
      end_ms: END,
      duration_ms: END - START,
    },
    previous_state: {
      uid: "1000006331",
      name: "San Francisco - state",
      period: {
        uid: "1000006330",
        name: "p",
        start_ms: START - 3600000,
        end_ms: START,
        duration_ms: 3600000,
      },
    },
    next_state: {
      uid: "1000006549",
      name: "San Francisco - state",
      period: {
        uid: "1000006548",
        name: "p",
        start_ms: END,
        end_ms: null,
        duration_ms: null,
      },
    },
    began_by: {
      uid: "1000006385",
      name: "San Francisco - state - weather change",
    },
    ended_by: null,
    aspects: [
      {
        uid: "1000006389",
        name: "San Francisco - state-sky condition",
        classifier: { uid: "1000004340", name: "sky condition" },
        value: { uid: "1000004350", name: "overcast", unit: null },
      },
      {
        uid: "1000006390",
        name: "San Francisco - state-temperature",
        classifier: { uid: "1000004341", name: "temperature" },
        value: {
          uid: "1000006397",
          name: "70.6",
          unit: { uid: "1000004360", name: "degree Fahrenheit" },
        },
      },
    ],
  };

  it("shows the thing, the period, the neighbours with their times and the cause", () => {
    render(<IndividualStateDetails {...sfState} />);

    expect(screen.getByText("In state of")).toBeInTheDocument();
    expect(screen.getByText("San Francisco")).toBeInTheDocument();
    expect(screen.getByText(/→ .* \(7 h 45 min\)$/)).toBeInTheDocument();
    expect(screen.getByText("Before")).toBeInTheDocument();
    expect(screen.getByText("After")).toBeInTheDocument();
    expect(screen.getByText(/, ongoing\)$/)).toBeInTheDocument();
    expect(screen.getByText("Began with")).toBeInTheDocument();
    expect(
      screen.getByText("San Francisco - state - weather change"),
    ).toBeInTheDocument();
    // Nothing ended it yet, so the section is hidden.
    expect(screen.queryByText("Ended by")).not.toBeInTheDocument();
  });

  it("lists the aspects by their kind, with the value and unit", () => {
    render(<IndividualStateDetails {...sfState} />);

    expect(screen.getByText("sky condition")).toBeInTheDocument();
    expect(screen.getByText(": overcast")).toBeInTheDocument();
    expect(screen.getByText("temperature")).toBeInTheDocument();
    expect(screen.getByText(": 70.6 degree Fahrenheit")).toBeInTheDocument();
  });

  it("loads the aspect, the period or the next state in the graph on a click", () => {
    render(<IndividualStateDetails {...sfState} />);

    fireEvent.click(screen.getByText("temperature"));
    expect(loadInGraph).toHaveBeenCalledWith("1000006390");

    fireEvent.click(screen.getByText(/→ .* \(7 h 45 min\)$/));
    expect(loadInGraph).toHaveBeenCalledWith("1000006388");

    fireEvent.click(screen.getAllByText("San Francisco - state")[1]);
    expect(loadInGraph).toHaveBeenCalledWith("1000006549");
  });

  it("shows None for a state of nothing, with no period or aspects ('Be fit')", () => {
    render(
      <IndividualStateDetails
        state_of={[]}
        period={null}
        previous_state={null}
        next_state={null}
        began_by={null}
        ended_by={null}
        aspects={[]}
      />,
    );

    expect(screen.getAllByText("None")).toHaveLength(3);
    expect(screen.queryByText("Before")).not.toBeInTheDocument();
    expect(screen.queryByText("Began with")).not.toBeInTheDocument();
  });
});

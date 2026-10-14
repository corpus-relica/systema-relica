import {
  assertStaysDefined,
  definingRelations,
  LastDefinitionError,
} from "../grounding";

/**
 * #810: a thing can't lose its last defining fact (1146/1225/1726 or a
 * subtype) while other facts still mention it; it may go entirely. The SQL
 * is pinned by delete-grounding.e2e.
 */
describe("assertStaysDefined", () => {
  it("passes while another defining fact remains", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: true, mentioned: true }),
    ).not.toThrow();
  });

  it("passes when nothing else mentions the thing: it goes entirely", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: false, mentioned: false }),
    ).not.toThrow();
  });

  it("refuses leaving a mentioned thing undefined, naming only the thing", () => {
    expect(() =>
      assertStaysDefined("gizmo", { defined: false, mentioned: true }),
    ).toThrow(
      new LastDefinitionError(
        '"gizmo" would be left without a supertype or classification. Add its new one first, or delete the whole thing.',
      ),
    );
  });
});

describe("definingRelations", () => {
  it("is the three relations with every subtype, once each", async () => {
    const cones: Record<number, number[]> = {
      1146: [1726, 5396, 5683],
      1225: [5020],
      1726: [5396],
    };
    const cache = { allDescendantsOf: jest.fn(async (uid) => cones[uid]) };
    await expect(definingRelations(cache)).resolves.toEqual([
      1146, 1726, 5396, 5683, 1225, 5020,
    ]);
  });
});

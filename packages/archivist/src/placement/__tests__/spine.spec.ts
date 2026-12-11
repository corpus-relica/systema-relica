import type { NOUSPlaceSpineRow } from "@relica/websocket-contracts";
import { Spine } from "../spine";
import { mergeRanks } from "../retrieval";

/**
 * #1427: the spine is built as place-eval's taxonomy (#1426) is. Since #21 no
 * kind is left out of it (2020 has no "to occur" verb tree to leave out).
 */
const ROWS: NOUSPlaceSpineRow[] = [
  ["730044", "physical object", "730000", "anything", "that occupies space"],
  ["790123", "state", "730000", "anything", ""],
  ["501", "entering", "790123", "state", "that goes in"],
  ["502", "walking", "790123", "state", ""],
  ["503", "strolling", "502", "walking", ""],
  // a kind with two supertypes is a child of both
  ["504", "passing", "501", "entering", "that goes by"],
  ["504", "passing", "790123", "state", "that passes"],
  ["101", "artefact", "730044", "physical object", "that is made"],
  ["102", "lamp", "101", "artefact", "that emits light"],
  ["103", "oil lamp", "102", "lamp", ""],
  ["104", "electric lamp", "102", "lamp", ""],
];

describe("placement spine", () => {
  const spine = new Spine(ROWS);

  it("keeps the rows' order for children", () => {
    expect(spine.childrenOf("102")).toEqual(["103", "104"]);
    expect(spine.childrenOf("790123")).toEqual(["501", "502", "504"]);
    expect(spine.childrenOf("501")).toEqual(["504"]);
    expect(spine.kinds.get("504")!.parents).toEqual(["501", "790123"]);
  });

  it("writes a card from the spine", () => {
    expect(spine.card("102")).toEqual({
      uid: "102",
      name: "lamp",
      category: "physical-object",
      definitions: [{ asKindOf: "artefact", text: "that emits light" }],
      lineage: ["anything", "physical object", "artefact", "lamp"],
      directSupertypes: ["artefact"],
      children: ["oil lamp", "electric lamp"],
      childCount: 2,
    });
    expect(spine.category("504")).toBe("state");
  });
});

describe("mergeRanks", () => {
  it("merges by reciprocal rank, names first in ties", () => {
    expect(mergeRanks(["1", "2", "3"], ["3", "4", "1"])).toEqual([
      "1",
      "3",
      "2",
      "4",
    ]);
    expect(mergeRanks(["5"], ["6"])).toEqual(["5", "6"]);
  });

  it("keeps 24", () => {
    const many = Array.from({ length: 40 }, (_, i) => String(i + 1));
    expect(mergeRanks(many, [])).toEqual(many.slice(0, 24));
  });
});

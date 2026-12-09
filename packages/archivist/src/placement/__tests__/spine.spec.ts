import type { NOUSPlaceSpineRow } from "@relica/websocket-contracts";
import { Spine } from "../spine";
import { mergeRanks } from "../retrieval";

/**
 * #1427: the spine is built as place-eval's taxonomy (#1426) is, and the verb
 * tree goes with everything it leaves without a supertype, nothing else.
 */
const ROWS: NOUSPlaceSpineRow[] = [
  ["730044", "physical object", "730000", "anything", "that occupies space"],
  ["790123", "state", "730000", "anything", ""],
  ["192806", "to occur", "790123", "state", "that happens"],
  ["501", "to enter", "192806", "to occur", "to go in"],
  ["502", "to walk", "192806", "to occur", ""],
  ["503", "to stroll", "502", "to walk", ""],
  // a verb kind with a second supertype outside the tree stays, without the verb link
  ["504", "to pass", "192806", "to occur", "to go by"],
  ["504", "to pass", "790123", "state", "that passes"],
  ["101", "artefact", "730044", "physical object", "that is made"],
  ["102", "lamp", "101", "artefact", "that emits light"],
  ["103", "oil lamp", "102", "lamp", ""],
  ["104", "electric lamp", "102", "lamp", ""],
];

describe("placement spine", () => {
  const spine = new Spine(ROWS);

  it("keeps the rows' order for children", () => {
    expect(spine.childrenOf("102")).toEqual(["103", "104"]);
    expect(spine.childrenOf("192806")).toEqual(["501", "502", "504"]);
  });

  it("leaves out the verb tree and what it orphans, as place-eval's gone_with", () => {
    expect([...spine.goneWith("192806")].sort()).toEqual([
      "192806",
      "501",
      "502",
      "503",
    ]);
    const pruned = spine.withoutExcluded();
    for (const uid of ["192806", "501", "502", "503"])
      expect(pruned.has(uid)).toBe(false);
    expect(pruned.has("504")).toBe(true);
    expect(pruned.kinds.get("504")!.parents).toEqual(["790123"]);
    expect(pruned.kinds.get("504")!.defs).toEqual([
      { parent: "790123", text: "that passes" },
    ]);
    expect(pruned.rows).toHaveLength(ROWS.length - 5);
  });

  it("does nothing when the caller can't see the verb tree", () => {
    const noVerbs = new Spine(
      ROWS.filter(([lh, , rh]) => lh !== "192806" && rh !== "192806"),
    );
    expect(noVerbs.withoutExcluded()).toBe(noVerbs);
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

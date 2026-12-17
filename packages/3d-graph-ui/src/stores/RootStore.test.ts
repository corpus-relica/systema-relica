import RootStore from "./RootStore";

// #1013: hovered-affordance routing. The rule under test: an icon hover is
// ALSO a node hover — hoveredNode is retained (or set) alongside
// hoveredAffordance, and any non-affordance hover clears the affordance.
describe("RootStore hovered affordance", () => {
  let store: RootStore;

  beforeEach(() => {
    store = new RootStore();
  });

  it("starts with no hovered affordance and no configured affordances", () => {
    expect(store.hoveredAffordance).toBeNull();
    expect(store.nodeAffordances).toEqual([]);
  });

  it("setHoveredAffordance records uid + id without touching hoveredNode", () => {
    store.setHoveredNode("42");
    store.setHoveredAffordance("42", "unload");
    expect(store.hoveredAffordance).toEqual({ uid: "42", id: "unload" });
    expect(store.hoveredNode).toBe("42");
  });

  it("setHoveredAffordance is identity-stable for a repeated same hit", () => {
    store.setHoveredAffordance("42", "unload");
    const first = store.hoveredAffordance;
    store.setHoveredAffordance("42", "unload");
    expect(store.hoveredAffordance).toBe(first);
  });

  it("setHoveredAffordance replaces on a different icon or node", () => {
    store.setHoveredAffordance("42", "unload");
    store.setHoveredAffordance("42", "pin");
    expect(store.hoveredAffordance).toEqual({ uid: "42", id: "pin" });
    store.setHoveredAffordance("7", "pin");
    expect(store.hoveredAffordance).toEqual({ uid: "7", id: "pin" });
  });

  it("unsetHoveredAffordance clears the affordance but leaves hoveredNode", () => {
    store.setHoveredNode("42");
    store.setHoveredAffordance("42", "unload");
    store.unsetHoveredAffordance();
    expect(store.hoveredAffordance).toBeNull();
    expect(store.hoveredNode).toBe("42");
  });

  it("unsetHoveredNode does not implicitly clear the affordance (renderer owns that)", () => {
    store.setHoveredNode("42");
    store.setHoveredAffordance("42", "unload");
    store.unsetHoveredNode();
    expect(store.hoveredAffordance).toEqual({ uid: "42", id: "unload" });
  });

  it("isPointerOnAffordanceStrip is false with no strip mounted", () => {
    expect(store.isPointerOnAffordanceStrip()).toBe(false);
  });

  it("isPointerOnAffordanceStrip asks the registered element's live :hover state", () => {
    const el = document.createElement("div");
    let hovered = false;
    el.matches = ((sel: string) =>
      sel === ":hover" && hovered) as typeof el.matches;
    store.setAffordanceStripElement(el);
    expect(store.isPointerOnAffordanceStrip()).toBe(false);
    hovered = true;
    expect(store.isPointerOnAffordanceStrip()).toBe(true);
  });

  it("unregistering the strip (unmount under pointer) cannot leave hover wedged", () => {
    const el = document.createElement("div");
    el.matches = (() => true) as typeof el.matches;
    store.setHoveredNode("42");
    store.setAffordanceStripElement(el);
    store.setHoveredAffordance("42", "unload");
    expect(store.isPointerOnAffordanceStrip()).toBe(true);
    // strip torn down without any pointerleave — the label was unloaded
    store.setAffordanceStripElement(null);
    expect(store.isPointerOnAffordanceStrip()).toBe(false);
    expect(store.hoveredAffordance).toBeNull();
    expect(store.hoveredNode).toBe("42");
  });

  it("setNodeAffordances stores the config and normalizes null/undefined to []", () => {
    store.setNodeAffordances([{ id: "unload", glyph: "×", title: "Unload" }]);
    expect(store.nodeAffordances).toHaveLength(1);
    expect(store.nodeAffordances[0].id).toBe("unload");
    store.setNodeAffordances(null);
    expect(store.nodeAffordances).toEqual([]);
    store.setNodeAffordances(undefined);
    expect(store.nodeAffordances).toEqual([]);
  });
});

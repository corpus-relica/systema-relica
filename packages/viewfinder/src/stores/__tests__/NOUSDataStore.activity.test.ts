import NOUSDataStore from "../NOUSDataStore";

// #995: what the agent did to the environment outlives the turn that did it,
// and only the latest few are kept on screen.
describe("NOUSDataStore environment activity", () => {
  let store: NOUSDataStore;
  beforeEach(() => {
    store = new NOUSDataStore();
  });

  it("keeps entries in order, each with its own id", () => {
    store.addEnvironmentActivity("NOUS loaded car");
    store.addEnvironmentActivity("NOUS loaded car");
    expect(store.environmentActivity).toEqual([
      { id: 1, description: "NOUS loaded car" },
      { id: 2, description: "NOUS loaded car" },
    ]);
  });

  it("keeps only the latest five, ids still counting up", () => {
    for (let n = 1; n <= 7; n++) store.addEnvironmentActivity(`step ${n}`);
    expect(store.environmentActivity.map((entry) => entry.id)).toEqual([
      3, 4, 5, 6, 7,
    ]);
    expect(store.environmentActivity[0].description).toBe("step 3");
  });

  it("survives the end of a turn and its answer, and goes with the conversation", () => {
    store.beginTurn();
    store.addEnvironmentActivity("NOUS loaded car");
    store.addMessage("assistant", "Loaded it.");
    store.endTurn();
    store.beginTurn();
    expect(store.environmentActivity).toHaveLength(1);

    store.clearMessages();
    expect(store.environmentActivity).toEqual([]);
  });
});

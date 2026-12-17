import { DeletionEventBus } from "../deletion-event-bus.service";
import { runInScope } from "../../graph/transaction-scope";
import { Uid } from "@relica/types";

/** #1050: the bus services announce committed deletions on. */
describe("DeletionEventBus (#1050)", () => {
  let bus: DeletionEventBus;
  const row = (
    fact_uid: Uid,
    lh: Uid = "1",
    rel: Uid = "1146",
    rh: Uid = "2",
  ) => ({
    fact_uid,
    lh_object_uid: lh,
    rel_type_uid: rel,
    rh_object_uid: rh,
    lh_object_name: "a",
    collection_uid: null,
  });

  beforeEach(() => {
    bus = new DeletionEventBus();
  });

  it("announces deleted facts with their UIDs and rows, their UIDs text as stored", () => {
    const listener = jest.fn();
    bus.onFactsDeleted(listener);

    bus.factsDeleted([row("10", "5", "1146", "6"), row("11")]);

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({
      fact_uids: ["10", "11"],
      deletedFacts: [
        expect.objectContaining({
          fact_uid: "10",
          lh_object_uid: "5",
          rel_type_uid: "1146",
          rh_object_uid: "6",
          lh_object_name: "a",
          collection_uid: null,
        }),
        expect.objectContaining({ fact_uid: "11" }),
      ],
    });
  });

  it("announces deleted entities with the facts that touched them", () => {
    const listener = jest.fn();
    bus.onEntitiesDeleted(listener);

    bus.entitiesDeleted(["7"], [row("20", "7"), row("21", "3", "1225", "7")]);

    expect(listener).toHaveBeenCalledWith({
      uids: ["7"],
      deletedFacts: [
        expect.objectContaining({ fact_uid: "20", lh_object_uid: "7" }),
        expect.objectContaining({ fact_uid: "21", rh_object_uid: "7" }),
      ],
    });
  });

  it("announces nothing when nothing was deleted", () => {
    const facts = jest.fn();
    const entities = jest.fn();
    bus.onFactsDeleted(facts);
    bus.onEntitiesDeleted(entities);

    bus.factsDeleted([]);
    bus.factsDeleted(undefined as any);
    bus.entitiesDeleted(["7"], []);

    expect(facts).not.toHaveBeenCalled();
    expect(entities).not.toHaveBeenCalled();
  });

  it("announces nothing inside a rolled-back scope", async () => {
    const facts = jest.fn();
    const entities = jest.fn();
    bus.onFactsDeleted(facts);
    bus.onEntitiesDeleted(entities);

    await runInScope({ query: jest.fn() } as any, async () => {
      bus.factsDeleted([row("10")]);
      bus.entitiesDeleted(["7"], [row("20", "7")]);
    }).result;

    expect(facts).not.toHaveBeenCalled();
    expect(entities).not.toHaveBeenCalled();
  });

  it("waits for the COMMIT inside a committing scope (#1054)", async () => {
    const facts = jest.fn();
    const entities = jest.fn();
    bus.onFactsDeleted(facts);
    bus.onEntitiesDeleted(entities);

    const { scope, result } = runInScope(
      { query: jest.fn() } as any,
      async () => {
        bus.factsDeleted([row("10")]);
        bus.entitiesDeleted(["7"], [row("20", "7")]);
      },
      "commit",
    );
    await result;
    expect(facts).not.toHaveBeenCalled();
    expect(entities).not.toHaveBeenCalled();

    for (const work of scope.afterCommit) await work();
    expect(facts).toHaveBeenCalledTimes(1);
    expect(facts.mock.calls[0][0].fact_uids).toEqual(["10"]);
    expect(entities).toHaveBeenCalledTimes(1);
  });

  it("never throws when a listener does, and still reaches the others", () => {
    const second = jest.fn();
    bus.onFactsDeleted(() => {
      throw new Error("socket gone");
    });
    bus.onFactsDeleted(second);
    jest.spyOn((bus as any).logger, "error").mockImplementation(() => {});

    expect(() => bus.factsDeleted([row("10")])).not.toThrow();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("stops announcing to a listener once it unsubscribes", () => {
    const listener = jest.fn();
    const unsubscribe = bus.onFactsDeleted(listener);

    unsubscribe();
    bus.factsDeleted([row("10")]);

    expect(listener).not.toHaveBeenCalled();
  });
});

import { ThingChangeBus } from "../thing-change-bus.service";
import { runInScope } from "../../graph/transaction-scope";
import type { Uid } from "@relica/types";

/** #964: the bus services announce committed fact creations and edits on. */
describe("ThingChangeBus (#964)", () => {
  let bus: ThingChangeBus;
  const row = (lh: Uid = "1", rel: Uid = "1146", rh: Uid = "2") => ({
    lh_object_uid: lh,
    rel_type_uid: rel,
    rh_object_uid: rh,
  });

  beforeEach(() => {
    bus = new ThingChangeBus();
  });

  it("announces each kind of change", () => {
    const listener = jest.fn();
    bus.onChange(listener);

    bus.factsCreated([row("1"), row("2")]);
    bus.factChanged(row("1"), row("3"));
    bus.entityRenamed("7", "Richard Jones", [
      { fact_uid: "11", set: { lh_object_name: "Richard Jones" } },
    ]);
    bus.collectionUpdated("9", "Field notes", [row("9", "1225", "970178")]);
    bus.thingChanged("8");

    expect(listener.mock.calls.map(([change]) => change)).toEqual([
      { kind: "facts-created", rows: [row("1"), row("2")] },
      { kind: "fact-changed", before: row("1"), after: row("3") },
      {
        kind: "entity-renamed",
        uid: "7",
        name: "Richard Jones",
        changes: [{ fact_uid: "11", set: { lh_object_name: "Richard Jones" } }],
      },
      {
        kind: "collection-updated",
        uid: "9",
        name: "Field notes",
        rows: [row("9", "1225", "970178")],
      },
      { kind: "thing-changed", uid: "8" },
    ]);
  });

  it("announces nothing when nothing was written", () => {
    const listener = jest.fn();
    bus.onChange(listener);

    bus.factsCreated([]);
    bus.factsCreated(undefined as any);
    bus.factChanged(null, row());
    bus.factChanged(row(), null);

    expect(listener).not.toHaveBeenCalled();
  });

  it("announces nothing inside a rolled-back scope (a dry run commits nothing)", async () => {
    const listener = jest.fn();
    bus.onChange(listener);

    await runInScope({ query: jest.fn() } as any, async () => {
      bus.factsCreated([row()]);
      bus.factChanged(row("1"), row("2"));
      bus.entityRenamed("7", "Richard Jones", []);
      bus.collectionUpdated("9", "Field notes", []);
      bus.thingChanged("8");
    }).result;

    expect(listener).not.toHaveBeenCalled();
  });

  it("waits for the COMMIT inside a committing scope (#1054)", async () => {
    const listener = jest.fn();
    bus.onChange(listener);

    const { scope, result } = runInScope(
      { query: jest.fn() } as any,
      async () => {
        bus.factsCreated([row()]);
        bus.entityRenamed("7", "Richard Jones", []);
      },
      "commit",
    );
    await result;
    expect(listener).not.toHaveBeenCalled();

    for (const work of scope.afterCommit) await work();
    expect(listener.mock.calls.map(([change]) => change.kind)).toEqual([
      "facts-created",
      "entity-renamed",
    ]);
  });

  it("never throws when a listener does, and still reaches the others", () => {
    const second = jest.fn();
    bus.onChange(() => {
      throw new Error("NOUS gone");
    });
    bus.onChange(second);

    expect(() => bus.factsCreated([row()])).not.toThrow();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("stops announcing to a listener that unsubscribed", () => {
    const listener = jest.fn();
    const off = bus.onChange(listener);
    off();

    bus.thingChanged("1");

    expect(listener).not.toHaveBeenCalled();
  });
});

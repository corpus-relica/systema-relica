import { createActor } from "xstate";
import { SetupStatusSchema } from "@relica/websocket-contracts";
import { SetupService } from "../setup.service";
import { setupMachine } from "../setup.machine";

/**
 * The setup status Prism sends (`setup/get-status` and every broadcast) must
 * match the contract in every state (#1383): progress used to be -1 in
 * `error`, where the contract allows 0-100. Built directly with stubs, as
 * setup.admin-last.spec does.
 */
describe("SetupService: the setup status (#1383)", () => {
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    spies.push(
      jest.spyOn(console, "log").mockImplementation(() => undefined),
      jest.spyOn(console, "warn").mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  function newService() {
    return new SetupService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  }

  const initialContext = createActor(setupMachine).getSnapshot().context;

  /** Every state the machine can be in, as its snapshot value. */
  const stateValues: any[] = Object.entries(setupMachine.root.states).flatMap(
    ([name, node]): any[] => {
      const children = Object.keys(node.states);
      return children.length === 0
        ? [name]
        : children.map((child) => ({ [name]: child }));
    },
  );

  function format(context: any, value: any) {
    return (newService() as any).formatStateForClient(context, value);
  }

  it("covers the machine's states, compound ones by their children", () => {
    expect(stateValues).toContain("error");
    expect(stateValues).toContainEqual({
      building_caches: "building_embeddings",
    });
  });

  it.each(stateValues.map((value) => [JSON.stringify(value), value]))(
    "matches the contract in %s",
    (_label, value) => {
      const status = format(initialContext, value);
      const parsed = SetupStatusSchema.safeParse(status);
      expect(parsed.error?.issues).toBeUndefined();
      expect(parsed.success).toBe(true);
    },
  );

  it("answers progress 0 and the reason in error", () => {
    const status = format(
      { ...initialContext, errorMessage: "Setup didn't finish." },
      "error",
    );
    expect(status.progress).toBe(0);
    expect(status.error).toBe("Setup didn't finish.");
  });

  it("broadcasts the formatted status to the gateway", () => {
    const service = newService();
    const gateway = { broadcastSetupStatus: jest.fn() };
    service.setWebSocketGateway(gateway);

    (service as any).broadcastStateUpdate(initialContext, "checking_db");

    expect(gateway.broadcastSetupStatus).toHaveBeenCalledWith(
      expect.objectContaining({ status: "checking_db", progress: 5 }),
    );
  });

  it("carries on when no gateway is connected yet", () => {
    const service = newService();
    expect(() =>
      (service as any).broadcastStateUpdate(initialContext, "idle"),
    ).not.toThrow();
  });
});

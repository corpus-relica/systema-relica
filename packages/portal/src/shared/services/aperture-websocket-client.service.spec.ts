import {
  ApertureEvents,
  PortalSystemEvents,
} from "@relica/websocket-contracts";
import { ApertureWebSocketClientService } from "./aperture-websocket-client.service";

/**
 * Portal forwards Aperture's environment events to the environment's room,
 * `env:<environmentId>`, wrapped as `{ payload }` (Viewfinder's socket reads
 * `payload || data`).
 */
describe("ApertureWebSocketClientService forwarding", () => {
  let listeners: Record<string, (payload: any) => void>;
  let to: jest.Mock;
  let emit: jest.Mock;

  beforeEach(async () => {
    listeners = {};
    const apertureClient = {
      on: jest.fn(
        (event: string, listener: any) => (listeners[event] = listener),
      ),
    };
    const service = new ApertureWebSocketClientService(apertureClient as any);
    emit = jest.fn();
    to = jest.fn(() => ({ emit }));
    service.setPortalGateway({ server: { to } });
    (service as any).logger = { debug: jest.fn(), warn: jest.fn() };
    await service.onModuleInit();
  });

  it("forwards facts Aperture updated to the environment's room (#1377)", () => {
    const payload = {
      facts: [{ fact_uid: "11", lh_object_name: "Richard Jones" }],
      userId: "42",
      environmentId: "env-a",
    };

    listeners[ApertureEvents.UPDATED_FACTS](payload);

    expect(to).toHaveBeenCalledWith("env:env-a");
    expect(emit).toHaveBeenCalledWith(PortalSystemEvents.UPDATED_FACTS, {
      payload,
    });
  });

  it("forwards nothing without an environment to send it to", () => {
    listeners[ApertureEvents.UPDATED_FACTS]({ facts: [] });

    expect(to).not.toHaveBeenCalled();
  });

  it.each([
    [ApertureEvents.LOADED_FACTS, PortalSystemEvents.LOADED_FACTS],
    [ApertureEvents.UNLOADED_FACTS, PortalSystemEvents.UNLOADED_FACTS],
    [ApertureEvents.UPDATED_FACTS, PortalSystemEvents.UPDATED_FACTS],
  ])("forwards %s as %s", (from, as) => {
    listeners[from]({ environmentId: "env-b" });

    expect(emit).toHaveBeenCalledWith(as, {
      payload: { environmentId: "env-b" },
    });
  });
});

import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { MethodActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { MethodHandlers } from "../handlers/method.handlers";

/**
 * #1264: method:dry-run-script is a real route on the gateway. Decorators on
 * the handler classes are inert (#835), so a route missing here would time
 * out with no error.
 */
describe("method:dry-run-script route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(MethodActions.DRY_RUN_SCRIPT);
  });

  describe("MethodHandlers.handleMethodDryRunScript", () => {
    const runtime = {
      dryRunScript: jest.fn().mockResolvedValue({ ok: true, steps: [] }),
    };
    const handlers = new MethodHandlers(runtime as any, {} as any, {} as any);
    const steps = [{ let: "a", target: "730044", method: "create" }];

    beforeEach(() => runtime.dryRunScript.mockClear());

    it("passes the script and the caller description apart", async () => {
      await handlers.handleMethodDryRunScript(
        {
          steps,
          visibleCollections: ["500"],
          defaultCollectionId: "500",
          collectionUid: "77",
          isAdmin: true,
          userId: 3,
          author: "hugo",
          authorUid: "1000000081",
        },
        {} as any,
      );

      expect(runtime.dryRunScript).toHaveBeenCalledWith(
        steps,
        ["500"],
        "500",
        "77",
        true,
        [],
        { author: { username: "hugo", personUid: "1000000081" } },
      );
    });

    it("is not an admin unless Portal says so", async () => {
      await expect(
        handlers.handleMethodDryRunScript(
          {
            steps,
            visibleCollections: ["500"],
            isAdmin: "yes",
            author: "hugo",
          },
          {} as any,
        ),
      ).rejects.toThrow("isAdmin");
      expect(runtime.dryRunScript).not.toHaveBeenCalled();

      await handlers.handleMethodDryRunScript(
        { steps, visibleCollections: ["500"], author: "hugo" },
        {} as any,
      );
      expect(runtime.dryRunScript).toHaveBeenCalledWith(
        steps,
        ["500"],
        null,
        undefined,
        false,
        [],
        { author: { username: "hugo", personUid: null } },
      );
    });

    it.each([
      ["no collections", { steps }, "visibleCollections"],
      ["no steps", { visibleCollections: ["500"] }, "steps"],
      [
        "a step with an unknown field",
        {
          steps: [{ target: 1, method: "m", params: {} }],
          visibleCollections: ["500"],
        },
        "steps.0",
      ],
    ])(
      "refuses a payload with %s, naming the field",
      async (_l, data, field) => {
        await expect(
          handlers.handleMethodDryRunScript(data, {} as any),
        ).rejects.toThrow(field);
        expect(runtime.dryRunScript).not.toHaveBeenCalled();
      },
    );
  });
});

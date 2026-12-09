import { ApertureSocketClient } from "../ApertureSocketClient";
import { ApertureActions } from "@relica/websocket-contracts";

// #995: every environment change carries who made it. Portal stamps "user" on
// Viewfinder's changes and "agent" on the agent's; a method that dropped the
// argument would deliver the change with no origin, which reads as unknown.
// These four were the ones that did.
describe("Aperture client forwards origin", () => {
  const client = Object.create(
    ApertureSocketClient.prototype,
  ) as ApertureSocketClient;
  const send = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("on deselect, specialization load, subtype cone unload and fact instance load", async () => {
    await client.deselectEntity("7", "env-1", "user");
    await client.loadSpecializationHierarchy(
      7,
      "42",
      undefined,
      ["11"],
      "user",
    );
    await client.unloadSubtypesCone(7, "42", undefined, ["11"], "user");
    await client.loadFactInstance(7, "env-1", "2000000001", ["11"], "user");

    expect(send.mock.calls).toEqual([
      [
        ApertureActions.ENTITY_DESELECT,
        { userId: "7", environmentId: "env-1", origin: "user" },
      ],
      [
        ApertureActions.SPECIALIZATION_LOAD,
        {
          userId: 7,
          uid: "42",
          environmentId: undefined,
          visibleCollections: ["11"],
          origin: "user",
        },
      ],
      [
        ApertureActions.SUBTYPE_UNLOAD_CONE,
        {
          userId: 7,
          uid: "42",
          environmentId: undefined,
          visibleCollections: ["11"],
          origin: "user",
        },
      ],
      [
        ApertureActions.RELATION_INSTANCE_LOAD,
        {
          userId: 7,
          factUid: "2000000001",
          environmentId: "env-1",
          visibleCollections: ["11"],
          origin: "user",
        },
      ],
    ]);
  });
});

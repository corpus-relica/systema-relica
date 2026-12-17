import { ArchivistSocketClient } from "../ArchivistSocketClient";
import { DeleteScope, FactActions } from "@relica/websocket-contracts";
import { isTempUid, isUid } from "@relica/types";

// #32: Shutter's signup mints each account's person with createIndividual, and
// Prism's setup uses createKind too. They sent the new thing as the JSON number
// 1 and the relation as a number; Archivist's temp check takes text, so it
// stored "1" as the thing itself and every new account got person "1".
describe("Archivist mint client: UIDs are text", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const scope: DeleteScope = {
    visibleCollections: ["500"],
    writableCollections: ["500"],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("createIndividual sends a temporary UID and the classification as text", async () => {
    await client.createIndividual(
      "990010",
      "person",
      "Ada",
      "a person",
      "500",
      scope,
    );

    const [action, payload] = send.mock.calls[0];
    expect(action).toBe(FactActions.CREATE);
    expect(isTempUid(payload.lh_object_uid)).toBe(true);
    expect(payload.rel_type_uid).toBe("1225");
    expect(payload.rh_object_uid).toBe("990010");
    expect(payload.collection_uid).toBe("500");
  });

  it("createKind sends a temporary UID and the specialization as text", async () => {
    await client.createKind(
      "730044",
      "physical object",
      "gadget",
      "a gadget",
      scope,
    );

    const [action, payload] = send.mock.calls[0];
    expect(action).toBe(FactActions.CREATE);
    expect(isTempUid(payload.lh_object_uid)).toBe(true);
    expect(payload.rel_type_uid).toBe("1146");
    expect(payload.rh_object_uid).toBe("730044");
  });

  it("sends no UID field as a number", async () => {
    await client.createIndividual(
      "990010",
      "person",
      "Ada",
      "a person",
      "500",
      scope,
    );
    await client.createKind(
      "730044",
      "physical object",
      "gadget",
      "a gadget",
      scope,
    );

    for (const [, payload] of send.mock.calls) {
      for (const [key, value] of Object.entries(payload)) {
        if (/_uid$/.test(key) && value != null) expect(isUid(value)).toBe(true);
      }
    }
  });
});

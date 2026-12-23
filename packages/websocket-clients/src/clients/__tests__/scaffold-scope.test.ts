import { ClarityActions, PushActions } from "@relica/websocket-contracts";
import { ArchivistSocketClient } from "../ArchivistSocketClient";
import { ClaritySocketClient } from "../ClaritySocketClient";

describe("scaffold through the socket clients (#193)", () => {
  it("both clients send the caller's collections with a scaffold", async () => {
    const spec = { name: { _field: "lh_object_name" } };
    const payload = { _uid: "1001", name: "car" };
    const options = { placeholderStart: 5 };

    for (const [Client, action] of [
      [ArchivistSocketClient, PushActions.SCAFFOLD],
      [ClaritySocketClient, ClarityActions.SCAFFOLD_FACTS],
    ] as const) {
      const client = Object.create(Client.prototype);
      client.sendRequestMessage = jest.fn();

      await client.scaffoldFacts(spec, payload, ["500", "1049"], options);

      expect(client.sendRequestMessage.mock.calls).toEqual([
        [
          action,
          { spec, payload, visibleCollections: ["500", "1049"], options },
        ],
      ]);
    }
  });
});

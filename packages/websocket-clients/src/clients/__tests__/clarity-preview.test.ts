import { ClaritySocketClient } from "../ClaritySocketClient";
import { ClarityActions } from "@relica/websocket-contracts";

// #1103: preview carries the caller's collections, which Clarity2's writers
// use to look up entity names.
describe("Clarity preview client", () => {
  const client = Object.create(
    ClaritySocketClient.prototype,
  ) as ClaritySocketClient;
  const send = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("sends the model with the caller's visible collections", async () => {
    const model = { type: "physical-object", name: "sports car" };
    await client.previewModel(model, [500, 1049]);

    expect(send.mock.calls).toEqual([
      [
        ClarityActions.PREVIEW_MODEL,
        { model, visibleCollections: [500, 1049] },
      ],
    ]);
  });
});

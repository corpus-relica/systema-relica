import { ArchivistSocketClient } from "../ArchivistSocketClient";

/**
 * #1454: the two positional method calls put the caller (Portal's
 * description of the session) in the payload they send Archivist.
 */
describe("Archivist method clients send the caller (#1454)", () => {
  it("invokeMethod and dryRunInvokeMethod put the author and authorUid in the payload", async () => {
    const client = Object.create(
      ArchivistSocketClient.prototype,
    ) as ArchivistSocketClient;
    const send = jest.fn().mockResolvedValue({});
    (client as any).sendRequestMessage = send;
    const caller = { author: "benson", authorUid: "1000006983" };

    await client.invokeMethod(
      "5",
      "m",
      {},
      ["500"],
      "500",
      "500",
      false,
      [],
      caller,
    );
    await client.dryRunInvokeMethod(
      "5",
      "m",
      {},
      ["500"],
      "500",
      "500",
      undefined,
      false,
      [],
      { author: "benson" },
    );
    expect(send.mock.calls[0][1]).toMatchObject({
      author: "benson",
      authorUid: "1000006983",
    });
    expect(send.mock.calls[1][1]).toMatchObject({
      author: "benson",
      authorUid: null,
    });

    // no caller: nothing claimed (Archivist refuses such a call)
    await client.invokeMethod("5", "m", {}, ["500"]);
    expect(send.mock.calls[2][1]).not.toHaveProperty("author");
    expect(send.mock.calls[2][1]).not.toHaveProperty("authorUid");
  });
});

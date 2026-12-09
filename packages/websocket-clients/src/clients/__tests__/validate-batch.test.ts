import { ArchivistSocketClient } from "../ArchivistSocketClient";
import { FactActions } from "@relica/websocket-contracts";

// #1105: a dry run of submitFactBatch — the facts, and no caller scope.
describe("Archivist validateFactBatch", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("sends the facts to fact:validateBatch and returns the verdict", async () => {
    const facts = [
      { lh_object_uid: "1", rel_type_uid: "1146", rh_object_uid: "730044" },
    ];
    const verdict = { valid: true, validationErrors: [] };
    send.mockResolvedValue(verdict);

    await expect(client.validateFactBatch(facts)).resolves.toBe(verdict);
    expect(send.mock.calls).toEqual([[FactActions.VALIDATE_BATCH, { facts }]]);
  });

  it("sends the caller's collections when given, so duplicates are reported (#810)", async () => {
    const facts = [
      { lh_object_uid: "2001", rel_type_uid: "1190", rh_object_uid: "2002" },
    ];
    send.mockResolvedValue({ valid: true, validationErrors: [] });

    await client.validateFactBatch(facts, ["500", "600"]);
    expect(send.mock.calls).toEqual([
      [
        FactActions.VALIDATE_BATCH,
        { facts, visibleCollections: ["500", "600"] },
      ],
    ]);
  });
});

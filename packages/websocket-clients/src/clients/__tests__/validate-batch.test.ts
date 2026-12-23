import { ArchivistSocketClient } from "../ArchivistSocketClient";
import { FactActions } from "@relica/websocket-contracts";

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

    await expect(client.validateFactBatch(facts, [])).resolves.toBe(verdict);
    expect(send.mock.calls).toEqual([
      [FactActions.VALIDATE_BATCH, { facts, visibleCollections: [] }],
    ]);
  });

  it("sends the caller's collections", async () => {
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

  it("sends one fact to fact:validate with the caller's collections", async () => {
    const fact = {
      lh_object_uid: "2001",
      rel_type_uid: "1190",
      rh_object_uid: "2002",
    };
    send.mockResolvedValue({ valid: true });

    await client.validateFact(fact, ["500"]);
    expect(send.mock.calls).toEqual([
      [FactActions.VALIDATE, { ...fact, visibleCollections: ["500"] }],
    ]);
  });
});

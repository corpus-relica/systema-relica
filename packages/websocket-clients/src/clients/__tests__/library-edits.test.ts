import { LibraryEditActions } from "@relica/websocket-contracts";
import {
  ArchivistSocketClient,
  DRY_RUN_TIMEOUT_MS,
} from "../ArchivistSocketClient";

const callerScope = {
  visibleCollections: ["1049"],
  writableCollections: [],
  isAdmin: true,
};
const edit = { kind: "rename" as const, uid: "730044", name: "physical thing" };

// #1340: a library edit is a script dry run or commit: the scripts' time
// limit, never queued while Archivist is away, uncertain when it times out.
describe("library edit requests (#1340)", () => {
  let client: ArchivistSocketClient;
  let send: jest.Mock;
  let connected: boolean;

  beforeEach(() => {
    client = Object.create(
      ArchivistSocketClient.prototype,
    ) as ArchivistSocketClient;
    send = jest.fn().mockResolvedValue({ answer: true });
    connected = true;
    (client as any).sendRequestMessage = send;
    (client as any).isConnected = () => connected;
  });

  it("sends the preview and the commit with the scripts' time limit", async () => {
    await client.previewLibraryEdit({ edit, callerScope });
    await client.commitLibraryEdit({ edit, key: "k", callerScope });
    expect(send.mock.calls).toEqual([
      [
        LibraryEditActions.PREVIEW_EDIT,
        { edit, callerScope },
        DRY_RUN_TIMEOUT_MS,
      ],
      [
        LibraryEditActions.COMMIT_EDIT,
        { edit, key: "k", callerScope },
        DRY_RUN_TIMEOUT_MS,
      ],
    ]);
  });

  it("refuses at once when Archivist isn't connected", async () => {
    connected = false;
    await expect(
      client.previewLibraryEdit({ edit, callerScope }),
    ).rejects.toThrow("Archivist isn't connected.");
    await expect(
      client.commitLibraryEdit({ edit, key: "k", callerScope }),
    ).rejects.toThrow("nothing was written");
    expect(send).not.toHaveBeenCalled();
  });

  it("answers a commit with no answer in time as uncertain", async () => {
    send.mockRejectedValueOnce(new Error("Request timeout after 120000ms"));
    expect(
      await client.commitLibraryEdit({ edit, key: "k", callerScope }),
    ).toMatchObject({ outcome: "uncertain" });
  });
});

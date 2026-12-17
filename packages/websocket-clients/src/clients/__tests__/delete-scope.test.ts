import { ArchivistSocketClient } from "../ArchivistSocketClient";
import {
  EntityActions,
  DeleteScope,
  FactActions,
  MethodActions,
  METHOD_AUTHOR_UNCERTAIN_MESSAGE,
} from "@relica/websocket-contracts";

// #1045/#1061: every delete forwards the caller's DeleteScope to Archivist.
describe("Archivist delete client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const deleteScope: DeleteScope = {
    visibleCollections: ["500", "600"],
    writableCollections: ["500"],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
    (client as any).isConnected = () => true;
  });

  it("forwards the scope on every delete action", async () => {
    await client.deleteFact("1", deleteScope);
    await client.deleteEntity("2", deleteScope);
    await client.deleteEntities(["3", "4"], deleteScope);
    await client.unrelateByTriple("5", "5935", "6", deleteScope);
    await client.removeMethodDefinition("7", deleteScope, "k");
    await client.deleteCollection("8", deleteScope);

    expect(send.mock.calls).toEqual([
      [FactActions.DELETE, { fact_uid: "1", deleteScope }],
      [EntityActions.DELETE, { uid: "2", deleteScope }],
      [EntityActions.DELETE_BATCH, { uids: ["3", "4"], deleteScope }],
      [
        FactActions.UNRELATE_BY_TRIPLE,
        {
          lh_object_uid: "5",
          rel_type_uid: "5935",
          rh_object_uid: "6",
          deleteScope,
        },
      ],
      [
        MethodActions.REMOVE_DEFINITION,
        { methodEntityUid: "7", deleteScope, key: "k" },
      ],
      [EntityActions.COLLECTION_DELETE, { uid: "8", deleteScope }],
    ]);
  });
});

// #1072: collection update forwards the caller's scope, and only the fields
// Archivist reads.
describe("Archivist collection update client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const callerScope: DeleteScope = {
    visibleCollections: ["500"],
    writableCollections: ["500"],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards uid, name, description and the scope", async () => {
    await client.updateCollection(
      { uid: "500", name: "n", description: "d", extra: 1 } as any,
      callerScope,
    );

    expect(send).toHaveBeenCalledWith(EntityActions.COLLECTION_UPDATE, {
      uid: "500",
      name: "n",
      description: "d",
      callerScope,
    });
  });
});

describe("Archivist entity rename client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const callerScope: DeleteScope = {
    visibleCollections: ["500"],
    writableCollections: ["500"],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards the uid, the new name and the scope", async () => {
    await client.renameEntity("42", "gadget", callerScope);

    expect(send).toHaveBeenCalledWith(EntityActions.RENAME, {
      entity_uid: "42",
      new_name: "gadget",
      callerScope,
    });
  });
});

// #1326: only an admin may define or update a method, so both forward the
// caller description.
describe("Archivist method author client (#1326, #1327)", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const callerScope: DeleteScope = {
    visibleCollections: ["500"],
    writableCollections: ["500"],
    isAdmin: true,
  };
  const define = {
    name: "fx_noop",
    kindUid: "730044",
    params: [],
    dsl: "return $self",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
    (client as any).isConnected = () => true;
  });

  it("previews each write with the scope and no key", async () => {
    await client.previewDefineMethod(define, callerScope);
    await client.previewUpdateMethod("9", { dsl: "return $self" }, callerScope);
    await client.previewRemoveMethod("9", callerScope);

    expect(send.mock.calls).toEqual([
      [MethodActions.PREVIEW_DEFINE, { ...define, callerScope }],
      [
        MethodActions.PREVIEW_UPDATE,
        { methodEntityUid: "9", dsl: "return $self", callerScope },
      ],
      [
        MethodActions.PREVIEW_REMOVE,
        { methodEntityUid: "9", deleteScope: callerScope },
      ],
    ]);
  });

  it("sends each write with the scope and the preview's key", async () => {
    await client.defineMethod(define, callerScope, "k1");
    await client.updateMethodDefinition(
      "9",
      { dsl: "return $self" },
      callerScope,
      "k2",
    );
    await client.removeMethodDefinition("9", callerScope, "k3");

    expect(send.mock.calls).toEqual([
      [MethodActions.DEFINE, { ...define, callerScope, key: "k1" }],
      [
        MethodActions.UPDATE_DEFINITION,
        { methodEntityUid: "9", dsl: "return $self", callerScope, key: "k2" },
      ],
      [
        MethodActions.REMOVE_DEFINITION,
        { methodEntityUid: "9", deleteScope: callerScope, key: "k3" },
      ],
    ]);
  });

  it("refuses a write at once while Archivist is disconnected", async () => {
    (client as any).isConnected = () => false;
    await expect(client.defineMethod(define, callerScope, "k")).rejects.toThrow(
      "Archivist isn't connected; nothing was written",
    );
    expect(send).not.toHaveBeenCalled();
  });

  it("answers uncertain when a write times out", async () => {
    send.mockRejectedValueOnce(new Error("Request timeout after 30000ms"));
    expect(await client.removeMethodDefinition("9", callerScope, "k")).toEqual({
      outcome: "uncertain",
      message: METHOD_AUTHOR_UNCERTAIN_MESSAGE,
    });
  });
});

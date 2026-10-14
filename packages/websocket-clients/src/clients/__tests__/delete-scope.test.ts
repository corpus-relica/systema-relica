import { ArchivistSocketClient } from "../ArchivistSocketClient";
import {
  ConceptActions,
  DeleteScope,
  EntityActions,
  FactActions,
  MethodActions,
} from "@relica/websocket-contracts";

// #1045/#1061: every delete forwards the caller's DeleteScope to Archivist.
describe("Archivist delete client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const deleteScope: DeleteScope = {
    visibleCollections: [500, 600],
    writableCollections: [500],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards the scope on every delete action", async () => {
    await client.deleteFact(1, deleteScope);
    await client.deleteEntity(2, deleteScope);
    await client.deleteEntities([3, 4], deleteScope);
    await client.unrelateByTriple(5, 5935, 6, deleteScope);
    await client.removeMethodDefinition(7, deleteScope);
    await client.deleteCollection(8, deleteScope);

    expect(send.mock.calls).toEqual([
      [FactActions.DELETE, { fact_uid: 1, deleteScope }],
      [ConceptActions.DELETE, { uid: 2, deleteScope }],
      [ConceptActions.DELETE_BATCH, { uids: [3, 4], deleteScope }],
      [
        FactActions.UNRELATE_BY_TRIPLE,
        { lh_object_uid: 5, rel_type_uid: 5935, rh_object_uid: 6, deleteScope },
      ],
      [MethodActions.REMOVE_DEFINITION, { methodEntityUid: 7, deleteScope }],
      [
        EntityActions.COLLECTION_DELETE,
        { uid: 8, deleteScope, confirmReferences: false },
      ],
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
    visibleCollections: [500],
    writableCollections: [500],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards uid, name, description and the scope", async () => {
    await client.updateCollection(
      { uid: 500, name: "n", description: "d", extra: 1 } as any,
      callerScope,
    );

    expect(send).toHaveBeenCalledWith(EntityActions.COLLECTION_UPDATE, {
      uid: 500,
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
    visibleCollections: [500],
    writableCollections: [500],
    isAdmin: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards the uid, the new name and the scope", async () => {
    await client.renameEntity(42, "gadget", callerScope);

    expect(send).toHaveBeenCalledWith(EntityActions.RENAME, {
      entity_uid: 42,
      new_name: "gadget",
      callerScope,
    });
  });
});

// #1326: only an admin may define or update a method, so both forward the
// caller description.
describe("Archivist method author client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  const callerScope: DeleteScope = {
    visibleCollections: [500],
    writableCollections: [500],
    isAdmin: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("forwards the definition and the scope on a define", async () => {
    await client.defineMethod(
      { name: "fx_noop", kindUid: 730044, params: [], dsl: "return $self" },
      callerScope,
    );

    expect(send).toHaveBeenCalledWith(MethodActions.DEFINE, {
      name: "fx_noop",
      kindUid: 730044,
      params: [],
      dsl: "return $self",
      callerScope,
    });
  });

  it("forwards the changes and the scope on an update", async () => {
    await client.updateMethodDefinition(
      9,
      { dsl: "return $self" },
      callerScope,
    );

    expect(send).toHaveBeenCalledWith(MethodActions.UPDATE_DEFINITION, {
      methodEntityUid: 9,
      dsl: "return $self",
      callerScope,
    });
  });
});

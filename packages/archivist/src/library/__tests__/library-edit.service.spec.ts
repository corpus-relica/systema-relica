import {
  ADMIN_REQUIRED_MESSAGE,
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { LibraryEditService } from "../library-edit.service";
import { Uid } from "@relica/types";

/**
 * #1340: an admin's deliberate library edits run the everyday method as a
 * one-step script, with the library writable for that call and the new fact
 * in the replaced fact's collection. Only for library things; previewed, then
 * committed with the preview's key.
 */
const LIBRARY = "1049";
const MINE = "1000006985";
const HIDDEN = "1000000141";

const admin: DeleteScope = {
  visibleCollections: [LIBRARY, MINE],
  writableCollections: [MINE],
  defaultCollectionId: MINE,
  isAdmin: true,
};

const row = (
  rel_type_uid: Uid,
  rh_object_uid: Uid,
  collection_uid: Uid | null,
  collection_name: string | null = "facts about concepts",
) => ({
  rel_type_uid,
  rh_object_uid,
  lh_object_name: "physical object",
  collection_uid,
  collection_name,
});

describe("LibraryEditService (#1340)", () => {
  let defining: any[];
  let execQuery: jest.Mock;
  let dryRunScript: jest.Mock;
  let commitScript: jest.Mock;
  let service: LibraryEditService;

  const rename = {
    kind: "rename" as const,
    uid: "730044",
    name: "physical thing",
  };
  const move = {
    kind: "move" as const,
    uid: "730044",
    fromUid: "730067",
    toUid: "730000",
  };

  beforeEach(() => {
    defining = [row("1146", "730067", LIBRARY)];
    execQuery = jest.fn(async (sql: string) =>
      /count\(\*\)/.test(sql) ? [{ n: 103 }] : defining,
    );
    dryRunScript = jest.fn(async () => ({
      ok: true,
      steps: [],
      wouldCreate: [{ fact_uid: "2" }],
      wouldDelete: [{ fact_uid: "1" }],
      validation: { valid: true, validationErrors: [], checked: 1 },
      key: "script-key",
    }));
    commitScript = jest.fn(async () => ({
      outcome: "committed",
      steps: [],
      created: [{ fact_uid: "3" }],
      deleted: ["1"],
      validation: { valid: true, validationErrors: [], checked: 1 },
    }));
    service = new LibraryEditService(
      { dryRunScript, commitScript } as any,
      { execQuery } as any,
    );
  });

  it("is for admins only", async () => {
    await expect(
      service.preview(rename, { ...admin, isAdmin: false }),
    ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
    expect(dryRunScript).not.toHaveBeenCalled();
  });

  it("denies opaquely a thing with no definition or a hidden one", async () => {
    defining = [];
    await expect(service.preview(rename, admin)).rejects.toThrow(
      UPDATE_DENIED_MESSAGE,
    );
    defining = [row("1146", "730067", LIBRARY), row("1726", "5", HIDDEN)];
    await expect(service.preview(rename, admin)).rejects.toThrow(
      UPDATE_DENIED_MESSAGE,
    );
  });

  it("previews a rename as the rename method, with the library writable", async () => {
    const preview = await service.preview(rename, admin);

    expect(dryRunScript).toHaveBeenCalledWith(
      [
        {
          target: "730044",
          method: "rename",
          args: { name: "physical thing" },
        },
      ],
      admin.visibleCollections,
      MINE,
      MINE,
      true,
      [],
      { libraryEdit: true },
    );
    expect(preview).toMatchObject({
      collection: null,
      renamed: { from: "physical object", to: "physical thing", facts: 103 },
      reasons: [],
    });
    expect(preview.key).toEqual(expect.any(String));
  });

  it("writes a move in the collection of the fact it replaces", async () => {
    const preview = await service.preview(move, admin);

    expect(dryRunScript).toHaveBeenCalledWith(
      [
        {
          target: "730044",
          method: "changeSupertype",
          args: { fromUid: "730067", toUid: "730000" },
        },
      ],
      admin.visibleCollections,
      MINE,
      LIBRARY,
      true,
      [],
      { libraryEdit: true },
    );
    expect(preview.collection).toEqual({
      uid: LIBRARY,
      name: "facts about concepts",
    });
    expect(preview.wouldCreate).toEqual([{ fact_uid: "2" }]);
    expect(preview.wouldDelete).toEqual([{ fact_uid: "1" }]);
  });

  it("previews a reclassify as the reclassify method", async () => {
    defining = [row("1225", "40", LIBRARY)];

    await service.preview(
      { kind: "reclassify", uid: "9", fromKindUid: "40", newKindUid: "41" },
      admin,
    );

    expect(dryRunScript.mock.calls[0][0]).toEqual([
      {
        target: "9",
        method: "reclassify",
        args: { fromKindUid: "40", newKindUid: "41" },
      },
    ]);
  });

  it("refuses a thing outside the library, pointing at the method", async () => {
    defining = [row("1146", "730067", MINE, "benson's Facts")];

    const preview = await service.preview(rename, admin);

    expect(preview.reasons).toEqual([
      '"physical object" isn\'t in the library: change it with the rename method.',
    ]);
    expect(preview.key).toBeUndefined();
    expect(dryRunScript).not.toHaveBeenCalled();
  });

  it("passes on the method's own refusal", async () => {
    dryRunScript.mockResolvedValueOnce({
      ok: false,
      steps: [],
      failedStep: {
        index: 0,
        target: "730044",
        method: "changeSupertype",
        message: "changeSupertype: that would make a cycle",
      },
      wouldCreate: [],
      wouldDelete: [],
    });

    const preview = await service.preview(move, admin);

    expect(preview.reasons).toEqual([
      "changeSupertype: that would make a cycle",
    ]);
    expect(preview.key).toBeUndefined();
  });

  it("refuses renaming to the same name", async () => {
    const preview = await service.preview(
      { ...rename, name: "physical object" },
      admin,
    );
    expect(preview.reasons).toEqual([
      'It is already called "physical object".',
    ]);
  });

  it("commits with the dry run's script key, as the preview showed", async () => {
    const { key } = await service.preview(move, admin);

    const result = await service.commit(move, key!, admin);

    expect(commitScript).toHaveBeenCalledWith(
      [expect.objectContaining({ method: "changeSupertype" })],
      "script-key",
      admin.visibleCollections,
      MINE,
      LIBRARY,
      true,
      [],
      { libraryEdit: true },
    );
    expect(result).toEqual({
      outcome: "written",
      created: [{ fact_uid: "3" }],
      deleted: ["1"],
    });
  });

  it("refuses a commit whose preview no longer matches", async () => {
    const { key } = await service.preview(rename, admin);
    execQuery.mockImplementation(async (sql: string) =>
      /count\(\*\)/.test(sql) ? [{ n: 104 }] : defining,
    );

    const result = await service.commit(rename, key!, admin);

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
    expect(commitScript).not.toHaveBeenCalled();
  });

  it("answers a failed step at commit as invalid", async () => {
    const { key } = await service.preview(move, admin);
    commitScript.mockResolvedValueOnce({
      outcome: "refused",
      reason: "failed-step",
      message: "Step 1 failed",
    });

    expect(await service.commit(move, key!, admin)).toEqual({
      outcome: "refused",
      reason: "invalid",
      message: "Step 1 failed",
    });
  });
});

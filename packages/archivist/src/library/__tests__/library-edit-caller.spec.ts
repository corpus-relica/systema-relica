import { DeleteScope } from "@relica/websocket-contracts";
import { LibraryEditService } from "../library-edit.service";
import { LibraryHandlers } from "../../websocket/handlers/library.handlers";
import { METHOD_CALLER_REQUIRED_MESSAGE } from "../../method-runtime/method-caller";

/**
 * #1454: an admin's library edit is a fact like any other in #860's history,
 * so it is written as the admin who asked (decision P3). The handlers take
 * the author Portal sends and refuse a request without one; the service
 * runs the script as that admin, and with no caller (in-process) as
 * "system".
 */
describe("LibraryEditService caller (#1454)", () => {
  const LIBRARY = "1049";
  const MINE = "1000006985";
  const admin: DeleteScope = {
    visibleCollections: [LIBRARY, MINE],
    writableCollections: [MINE],
    defaultCollectionId: MINE,
    isAdmin: true,
  };
  const rename = {
    kind: "rename" as const,
    uid: "730044",
    name: "physical thing",
  };
  const HUGO = { username: "HugoEbris", personUid: "1000000081" };

  let dryRunScript: jest.Mock;
  let commitScript: jest.Mock;
  let service: LibraryEditService;

  beforeEach(() => {
    const defining = [
      {
        rel_type_uid: "1146",
        rh_object_uid: "730067",
        lh_object_name: "physical object",
        collection_uid: LIBRARY,
        collection_name: "facts about concepts",
      },
    ];
    dryRunScript = jest.fn(async () => ({
      ok: true,
      steps: [],
      wouldCreate: [{ fact_uid: "2" }],
      wouldDelete: [],
      validation: { valid: true, validationErrors: [], checked: 1 },
      key: "script-key",
    }));
    commitScript = jest.fn(async () => ({
      outcome: "committed",
      steps: [],
      created: [{ fact_uid: "3" }],
      deleted: [],
      validation: { valid: true, validationErrors: [], checked: 1 },
    }));
    service = new LibraryEditService(
      { dryRunScript, commitScript } as any,
      {
        execQuery: jest.fn(async (sql: string) =>
          /count\(\*\)/.test(sql) ? [{ n: 1 }] : defining,
        ),
      } as any,
    );
  });

  it("the library handlers refuse a request that names no author", async () => {
    const preview = jest.fn();
    const commit = jest.fn();
    const handlers = new LibraryHandlers({ preview, commit } as any);
    for (const extra of [{}, { author: "   " }]) {
      await expect(
        handlers.handlePreview({ edit: rename, callerScope: admin, ...extra }),
      ).rejects.toThrow(METHOD_CALLER_REQUIRED_MESSAGE);
      await expect(
        handlers.handleCommit({
          edit: rename,
          key: "k",
          callerScope: admin,
          ...extra,
        }),
      ).rejects.toThrow(METHOD_CALLER_REQUIRED_MESSAGE);
    }
    expect(preview).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("the library handlers hand the author and person UID to the service", async () => {
    const preview = jest.fn().mockResolvedValue({});
    const commit = jest.fn().mockResolvedValue({});
    const handlers = new LibraryHandlers({ preview, commit } as any);
    await handlers.handlePreview({
      edit: rename,
      callerScope: admin,
      author: "HugoEbris",
      authorUid: "1000000081",
    });
    await handlers.handleCommit({
      edit: rename,
      key: "k",
      callerScope: admin,
      author: "HugoEbris",
      authorUid: null,
    });
    expect(preview).toHaveBeenCalledWith(rename, admin, HUGO);
    expect(commit).toHaveBeenCalledWith(rename, "k", admin, {
      username: "HugoEbris",
      personUid: null,
    });
  });

  it("a preview and a commit run the script as the admin who asked", async () => {
    const { key } = await service.preview(rename, admin, HUGO);
    const result = await service.commit(rename, key!, admin, HUGO);
    expect(result.outcome).toBe("written");
    // the preview's dry run and the commit's own plan, then the commit
    expect(dryRunScript).toHaveBeenCalledTimes(2);
    for (const call of dryRunScript.mock.calls) {
      expect(call.at(-1)).toEqual({ libraryEdit: true, author: HUGO });
    }
    expect(commitScript).toHaveBeenCalledTimes(1);
    expect(commitScript.mock.calls[0].at(-1)).toEqual({
      libraryEdit: true,
      author: HUGO,
    });
  });

  it("with no caller they run as system", async () => {
    const { key } = await service.preview(rename, admin);
    await service.commit(rename, key!, admin);
    for (const call of [
      ...dryRunScript.mock.calls,
      ...commitScript.mock.calls,
    ]) {
      const options = call.at(-1);
      expect(options.libraryEdit).toBe(true);
      // no author: the runtime writes "system"
      expect(options.author).toBeUndefined();
    }
  });
});

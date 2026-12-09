import { MethodHandlers } from "../handlers/method.handlers";
import { METHOD_CALLER_REQUIRED_MESSAGE } from "../../method-runtime/method-caller";

/**
 * #1454: Portal names the caller on every method call (author = the
 * session's username, authorUid = its person UID), and Archivist's four
 * method handlers hand it to the runtime, which writes it on every fact. A
 * call that names no author is refused before anything runs, so no wire
 * call writes its facts as "system" (decision P2).
 */
describe("method routes carry their caller (#1454)", () => {
  const runtime = {
    invokeWithFactDetails: jest.fn().mockResolvedValue({}),
    dryRunInvoke: jest.fn().mockResolvedValue({}),
    dryRunScript: jest.fn().mockResolvedValue({ ok: true, steps: [] }),
    commitScript: jest.fn().mockResolvedValue({ outcome: "committed" }),
  };
  const handlers = new MethodHandlers(runtime as any, {} as any, {} as any);
  const steps = [{ target: "730044", method: "create" }];
  const scope = {
    visibleCollections: ["500"],
    defaultCollectionId: "500",
    collectionUid: "500",
  };

  /** The four calls, each with the payload extras given. */
  const calls = (extra: Record<string, unknown>) =>
    [
      [
        "invoke",
        runtime.invokeWithFactDetails,
        () =>
          handlers.handleMethodInvoke(
            { entityUid: "1", methodName: "m", params: {}, ...scope, ...extra },
            {} as any,
          ),
      ],
      [
        "dry run",
        runtime.dryRunInvoke,
        () =>
          handlers.handleMethodDryRun(
            { entityUid: "1", methodName: "m", params: {}, ...scope, ...extra },
            {} as any,
          ),
      ],
      [
        "script dry run",
        runtime.dryRunScript,
        () =>
          handlers.handleMethodDryRunScript(
            { steps, ...scope, ...extra },
            {} as any,
          ),
      ],
      [
        "script commit",
        runtime.commitScript,
        () =>
          handlers.handleMethodCommitScript(
            { steps, key: "k", ...scope, ...extra },
            {} as any,
          ),
      ],
    ] as const;

  beforeEach(() => Object.values(runtime).forEach((fn) => fn.mockClear()));

  it("invoke, dry run, script dry run and script commit hand the caller's username and person UID to the runtime", async () => {
    for (const [name, fn, call] of calls({
      author: "benson",
      authorUid: "1000006983",
    })) {
      await call();
      const options = fn.mock.calls[0].at(-1);
      expect([name, options]).toEqual([
        name,
        { author: { username: "benson", personUid: "1000006983" } },
      ]);
    }
    // a caller with no person UID
    for (const [name, fn, call] of calls({ author: "benson" })) {
      await call();
      expect([name, fn.mock.calls[1].at(-1)]).toEqual([
        name,
        { author: { username: "benson", personUid: null } },
      ]);
    }
  });

  it("each of the four refuses a call that names no author, running nothing", async () => {
    // no author at all: the handler's own message on all four
    for (const [name, , call] of calls({})) {
      await expect([name, await call().catch((e) => e.message)]).toEqual([
        name,
        METHOD_CALLER_REQUIRED_MESSAGE,
      ]);
    }
    for (const extra of [
      {},
      { author: "" },
      { author: "   " },
      { author: 7 },
      { author: "benson", authorUid: "not a number" },
    ]) {
      for (const [name, fn, call] of calls(extra)) {
        // the handler's own message, or the schema's naming the author field
        await expect(call()).rejects.toThrow(/author/);
        expect([name, JSON.stringify(extra), fn.mock.calls.length]).toEqual([
          name,
          JSON.stringify(extra),
          0,
        ]);
      }
    }
  });
});

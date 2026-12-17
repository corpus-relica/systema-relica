import { Test, TestingModule } from "@nestjs/testing";
import { UnauthorizedException } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { MethodController } from "./method.controller";
import { MethodService } from "./method.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

/**
 * #1454: every REST method call (relica-mcp, the SDK, NOUS's importer,
 * Viewfinder) carries the session's username and person UID to Archivist,
 * which writes them as the author of the method's facts. Built over the REAL
 * MethodService with a mocked Archivist client, so the controller-to-client
 * hop is under test too.
 */
describe("MethodController method callers (#1454)", () => {
  let controller: MethodController;
  let archivist: Record<string, jest.Mock>;

  const session = (extra: Record<string, unknown> = {}) =>
    ({
      userId: "36",
      username: "benson",
      email: "benson@example.com",
      jwt: "a.b.c",
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      personUid: "1000006983",
      ...extra,
    }) as any;
  const steps = [{ target: "730044", method: "create" }];
  const invokeBody = { entityUid: "1", methodName: "m", params: {} } as any;

  /** The four calls, by the controller. */
  const calls = (user: any) =>
    [
      ["invoke", () => controller.invokeMethod(user, invokeBody)],
      ["dry-run", () => controller.dryRunMethod(user, invokeBody)],
      ["dry-run-script", () => controller.dryRunMethodScript(user, { steps })],
      [
        "commit-script",
        () => controller.commitMethodScript(user, { steps, key: "k" }),
      ],
    ] as const;

  beforeEach(async () => {
    archivist = {
      invokeMethod: jest.fn().mockResolvedValue({}),
      dryRunInvokeMethod: jest.fn().mockResolvedValue({}),
      dryRunMethodScript: jest.fn().mockResolvedValue({ ok: true }),
      commitMethodScript: jest.fn().mockResolvedValue({ outcome: "x" }),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        MethodService,
        { provide: ArchivistSocketClient, useValue: archivist },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  /** What each Archivist call was given as the caller. */
  const callers = () => ({
    invoke: archivist.invokeMethod.mock.calls[0]?.at(-1),
    "dry-run": archivist.dryRunInvokeMethod.mock.calls[0]?.at(-1),
    "dry-run-script": pick(archivist.dryRunMethodScript.mock.calls[0]?.[0]),
    "commit-script": pick(archivist.commitMethodScript.mock.calls[0]?.[0]),
  });
  const pick = (payload: any) =>
    payload && { author: payload.author, authorUid: payload.authorUid };

  it("the real MethodService hands the caller to the Archivist client on invoke and dry-run", async () => {
    await controller.invokeMethod(session(), invokeBody);
    await controller.dryRunMethod(session(), invokeBody);
    // the caller is the client's last, trailing argument
    expect(archivist.invokeMethod.mock.calls[0]).toHaveLength(9);
    expect(archivist.dryRunInvokeMethod.mock.calls[0]).toHaveLength(10);
    expect(archivist.invokeMethod.mock.calls[0][8]).toEqual({
      author: "benson",
      authorUid: "1000006983",
    });
    expect(archivist.dryRunInvokeMethod.mock.calls[0][9]).toEqual({
      author: "benson",
      authorUid: "1000006983",
    });
  });

  it("sends the session's username and person UID with invoke, dry-run, dry-run-script and commit-script", async () => {
    for (const [, call] of calls(session())) await call();
    const caller = { author: "benson", authorUid: "1000006983" };
    expect(callers()).toEqual({
      invoke: caller,
      "dry-run": caller,
      "dry-run-script": caller,
      "commit-script": caller,
    });
  });

  it("sends the username and a null person UID for a session with no person", async () => {
    // an srt_ token whose user's settings name no person
    for (const [, call] of calls(session({ personUid: null }))) await call();
    const caller = { author: "benson", authorUid: null };
    expect(callers()).toEqual({
      invoke: caller,
      "dry-run": caller,
      "dry-run-script": caller,
      "commit-script": caller,
    });
  });

  it("refuses a session with no username with 401 on all four, calling nothing", async () => {
    for (const [name, call] of calls(session({ username: undefined }))) {
      const error = await call().then(
        () => undefined,
        (e) => e,
      );
      expect([name, error instanceof UnauthorizedException]).toEqual([
        name,
        true,
      ]);
      expect(error.message).not.toContain("@");
    }
    for (const fn of Object.values(archivist)) {
      expect(fn).not.toHaveBeenCalled();
    }
  });
});

import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintFixtureKind,
} from "../../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../../test/e2e/method-services";
import { MethodAuthoringGate } from "../method-authoring-gate";

/**
 * Checked method authoring (#1327) on a clone of dev: the mount check reads
 * the library's real roles and role players, and every write needs the
 * preview's key.
 */
describe("Checked method authoring — E2E (#1327)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let gate: MethodAuthoringGate;
  let collectionUid: number;

  const OCCURRENCE = 193671;
  const CREATION_OR_TERMINATION = 1341; // 2026's only role player
  const TRIGGERING = 2026;
  const RELATION = 2850;
  const admin = () => ({
    visibleCollections: [collectionUid],
    writableCollections: [collectionUid],
    defaultCollectionId: collectionUid,
    isAdmin: true,
  });

  let happening: number; // a kind of occurrence
  let changeover: number; // a kind of creation or termination
  let vague: number; // a relation that declares no roles of its own

  const triggers = (rel: number) => `let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
$self > ${rel} > $other`;
  const method = (name: string, kindUid: number, dsl: string) => ({
    name,
    kindUid,
    params: [{ name: "otherUid", type: "uid", required: true }],
    dsl,
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    gate = new MethodAuthoringGate(
      s.registry,
      s.author,
      s.graphService,
      s.gellishBaseService,
      (s.factService as any).validationService,
      s.cacheService,
    );
    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
    const kind = (name: string, parentUid: number) =>
      mintFixtureKind(s.factService, { name, parentUid, collectionUid });
    happening = await kind("fx_happening", OCCURRENCE);
    changeover = await kind("fx_changeover", CREATION_OR_TERMINATION);
    vague = await kind("fx_loosely related to", RELATION);
  }, 60000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (pgPool) await pgPool.end();
    if (redis) redis.disconnect();
  });

  it("refuses a mount whose things can't play the role, and accepts one that can", async () => {
    const wrong = await gate.previewDefine(
      method("fx_triggers", happening, triggers(TRIGGERING)),
    );
    expect(wrong.key).toBeUndefined();
    expect(wrong.reasons).toEqual([
      expect.stringMatching(
        /^Things of fx_happening \(\d+\) can't play 'triggering' \(4604\), role 1 of relation 2026/,
      ),
    ]);

    const right = method("fx_triggers", changeover, triggers(TRIGGERING));
    const preview = await gate.previewDefine(right);
    expect(preview.reasons).toEqual([]);
    const result = await gate.define(right, preview.key!);
    expect(result).toMatchObject({ outcome: "written", op: "define" });
    expect(
      await s.registry.lookup(changeover, "fx_triggers", "individual"),
    ).toBeTruthy();
  }, 30000);

  it("refuses a second method of that name on the same kind and side", async () => {
    const again = await gate.previewDefine(
      method("fx_triggers", changeover, triggers(TRIGGERING)),
    );
    expect(again.reasons).toEqual([
      expect.stringMatching(
        /^A method 'fx_triggers' is already mounted on fx_changeover \(\d+\) for its individuals \(method \d+\): update that one instead$/,
      ),
    ]);
  }, 30000);

  it("warns, without refusing, on a relation that declares no role of its own", async () => {
    const preview = await gate.previewDefine(
      method("fx_loosely", happening, triggers(vague)),
    );
    expect(preview.reasons).toEqual([]);
    expect(preview.warnings).toEqual([
      `Relation ${vague} declares no role 1 of its own, only 'relator' of relation 2850, which anything may play: any kind passes the mount check for it`,
    ]);
    expect(preview.key).toBeDefined();
  }, 30000);

  it("refuses a body the interpreter would misread", async () => {
    const preview = await gate.previewDefine(
      method(
        "fx_sloppy",
        changeover,
        `${triggers(TRIGGERING)} [unit=$other]
invoke: fx_nowhere($self)
assert: fx_noSuchCheck($self)`,
      ),
    );
    expect(preview.reasons).toEqual([
      "Unknown bracket key [unit=…]: the interpreter would ignore it",
      "Unknown assert validator 'fx_noSuchCheck'",
      "invoke: 'fx_nowhere' isn't a mounted method",
    ]);
  }, 30000);

  it("updates with the key, and refuses a stale key after another edit", async () => {
    const { entityUid } = (await s.registry.lookup(
      changeover,
      "fx_triggers",
      "individual",
    ))!;
    const first = await gate.previewUpdate(entityUid!, {
      description: "first",
    });
    const second = await gate.previewUpdate(entityUid!, {
      description: "second",
    });
    expect(
      await gate.update(entityUid!, { description: "second" }, second.key!),
    ).toMatchObject({ outcome: "written", op: "update" });
    expect(
      await gate.update(entityUid!, { description: "first" }, first.key!),
    ).toMatchObject({ outcome: "refused", reason: "changed" });
    const stored = await s.registry.lookupByEntityUid(entityUid!);
    expect(JSON.parse(stored!.fullDefinition).description).toBe("second");
  }, 30000);

  it("refuses removing the last method of a name another still calls, then allows it", async () => {
    const callerDef = method(
      "fx_calls_triggers",
      changeover,
      `let $self = $entityUid.$entityName
let $other = $otherUid.$otherName
invoke: fx_triggers($self, otherUid=$other)`,
    );
    const callerPreview = await gate.previewDefine(callerDef);
    expect(callerPreview.reasons).toEqual([]);
    const caller = await gate.define(callerDef, callerPreview.key!);
    expect(caller.outcome).toBe("written");
    const callerUid = (caller as any).methodEntityUid;

    const { entityUid } = (await s.registry.lookup(
      changeover,
      "fx_triggers",
      "individual",
    ))!;
    const blocked = await gate.previewRemove(entityUid!);
    expect(blocked.reasons).toEqual([
      `'fx_calls_triggers' (method ${callerUid}) still calls 'fx_triggers', and no other method of that name would remain: change or remove 'fx_calls_triggers' first`,
    ]);
    expect((await gate.remove(entityUid!, admin(), "any")).outcome).toBe(
      "refused",
    );

    const dropCaller = await gate.previewRemove(callerUid);
    expect(
      await gate.remove(callerUid, admin(), dropCaller.key!),
    ).toMatchObject({ outcome: "written", op: "remove" });

    const now = await gate.previewRemove(entityUid!);
    expect(now.reasons).toEqual([]);
    expect(await gate.remove(entityUid!, admin(), now.key!)).toMatchObject({
      outcome: "written",
    });
    expect(await s.registry.lookupByEntityUid(entityUid!)).toBeUndefined();
  }, 60000);
});

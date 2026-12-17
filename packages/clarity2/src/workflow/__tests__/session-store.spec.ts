import { describe, it, expect, beforeEach, afterEach } from "@jest/globals";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { randomUUID } from "crypto";
import {
  FileSessionStore,
  SESSION_SCHEMA_VERSION,
} from "../session/session-store";
import type { SessionRecord } from "../types/session-model.types";

// The file store (#1157 live check): sessions survive a Clarity2 restart.

const record = (owner: string, updatedAt: string): SessionRecord =>
  ({
    sessionId: randomUUID(),
    ownerUserId: owner,
    procedureId: "DNKPO",
    updatedAt,
    frameStack: [],
    drafts: { uidCounter: 0, completedCounter: 0, records: [] },
    history: [],
  }) as any;

describe("FileSessionStore", () => {
  let dir: string;
  const now = Date.parse("2026-09-30T12:00:00Z");
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sessions-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps a session across a restart (a new store on the same directory)", async () => {
    const a = record("7", "2026-09-30T11:00:00.000Z");
    await new FileSessionStore(dir, undefined, () => now).save(a);
    const again = new FileSessionStore(dir, undefined, () => now);
    expect(await again.get(a.sessionId)).toEqual({
      ...a,
      schemaVersion: SESSION_SCHEMA_VERSION,
    });
  });

  it("drops a session stored before text UIDs (#31), and deletes its file", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    const old = record("7", "2026-09-30T11:00:00.000Z");
    // stored by the code before #31: numeric draft UIDs, no version
    writeFileSync(
      join(dir, `${old.sessionId}.json`),
      JSON.stringify({ ...old, drafts: { ...old.drafts, uidCounter: -1 } }),
    );
    expect(await store.get(old.sessionId)).toBeUndefined();
    expect(await store.listByOwner("7")).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("lists only the owner's sessions, most recently changed first", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    const older = record("7", "2026-09-30T10:00:00.000Z");
    const newer = record("7", "2026-09-30T11:00:00.000Z");
    await store.save(older);
    await store.save(newer);
    await store.save(record("8", "2026-09-30T11:30:00.000Z"));
    expect((await store.listByOwner("7")).map((r) => r.sessionId)).toEqual([
      newer.sessionId,
      older.sessionId,
    ]);
  });

  it("forgets a session nobody changed for a day, and deletes its file", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    const stale = record("7", "2026-09-29T11:00:00.000Z");
    await store.save(stale);
    expect(await store.get(stale.sessionId)).toBeUndefined();
    expect(readdirSync(dir)).toEqual([]);
  });

  it("reads and writes only ids shaped like the runtime's", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    writeFileSync(join(tmpdir(), "outside.json"), "{}");
    expect(await store.get("../outside")).toBeUndefined();
    await expect(
      store.save({
        ...record("7", "2026-09-30T11:00:00.000Z"),
        sessionId: "../x",
      }),
    ).rejects.toThrow("Not a session id");
    await store.delete("../outside");
    expect(statSync(join(tmpdir(), "outside.json")).isFile()).toBe(true);
    rmSync(join(tmpdir(), "outside.json"));
  });

  it("deletes a session, and ignores a file it can't read", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    const a = record("7", "2026-09-30T11:00:00.000Z");
    await store.save(a);
    writeFileSync(join(dir, `${randomUUID()}.json`), "{ half a sess");
    expect(await store.listByOwner("7")).toHaveLength(1);
    await store.delete(a.sessionId);
    expect(await store.get(a.sessionId)).toBeUndefined();
  });

  it("keeps its files private to the service's user", async () => {
    const store = new FileSessionStore(dir, undefined, () => now);
    const a = record("7", "2026-09-30T11:00:00.000Z");
    await store.save(a);
    expect(statSync(join(dir, `${a.sessionId}.json`)).mode & 0o077).toBe(0);
  });
});

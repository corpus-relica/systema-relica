import { mkdirSync } from "fs";
import { readFile, readdir, rename, rm, writeFile } from "fs/promises";
import { join } from "path";
import type { SessionRecord } from "../types/session-model.types";

/**
 * Where modelling sessions live between requests (#1160).
 *
 * The runtime only ever reads and writes whole records of plain data, so a
 * persistent store (see "Where a persistent store will live" in ADR-028)
 * replaces these without touching anything else. Clarity2 runs the file
 * store; the tests use the one in memory.
 */
export interface SessionStore {
  get(sessionId: string): Promise<SessionRecord | undefined>;
  save(record: SessionRecord): Promise<void>;
  delete(sessionId: string): Promise<void>;
  /** The owner's sessions, most recently changed first. */
  listByOwner(ownerUserId: string): Promise<SessionRecord[]>;
}

/** 24 hours without a change. */
export const DEFAULT_IDLE_EXPIRY_MS = 24 * 60 * 60 * 1000;

/**
 * The stored session's shape. 2 (#31): UIDs are text and a draft's id is
 * "-1", "-2", …; a file written before (numbers, negative drafts) is no
 * session and is deleted when found, as an expired one is.
 */
export const SESSION_SCHEMA_VERSION = 2;

/**
 * Sessions in this process's memory. A record is copied in and out, so what
 * is kept is exactly what a persistent store would keep, and a session that
 * isn't plain data fails here first. A session nobody has changed for
 * `idleExpiryMs` is gone.
 */
export class InMemorySessionStore implements SessionStore {
  private readonly records = new Map<string, SessionRecord>();

  constructor(
    private readonly idleExpiryMs = DEFAULT_IDLE_EXPIRY_MS,
    private readonly now: () => number = Date.now,
  ) {}

  async get(sessionId: string): Promise<SessionRecord | undefined> {
    this.sweep();
    const record = this.records.get(sessionId);
    return record ? copy(record) : undefined;
  }

  async save(record: SessionRecord): Promise<void> {
    this.records.set(record.sessionId, copy(record));
    this.sweep();
  }

  async delete(sessionId: string): Promise<void> {
    this.records.delete(sessionId);
  }

  async listByOwner(ownerUserId: string): Promise<SessionRecord[]> {
    this.sweep();
    return [...this.records.values()]
      .filter((record) => record.ownerUserId === ownerUserId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(copy);
  }

  private sweep(): void {
    const cutoff = this.now() - this.idleExpiryMs;
    for (const [id, record] of this.records) {
      if (Date.parse(record.updatedAt) < cutoff) this.records.delete(id);
    }
  }
}

const copy = (record: SessionRecord): SessionRecord =>
  JSON.parse(JSON.stringify(record));

/** Stored in this version's shape (never a session from before #31). */
const current = (record: SessionRecord): boolean =>
  record.schemaVersion === SESSION_SCHEMA_VERSION;

/** A session id as the runtime makes them (randomUUID); anything else is no session. */
const SESSION_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sessions as JSON files, one per session, in `dir`: they survive a restart
 * of this process (a stopgap until the persistent store in Aperture). One
 * process owns the directory; several Clarity2 processes sharing sessions
 * need that store instead. The id names the file, so only ids shaped like
 * the runtime's are read or written. A write goes to a temporary file and is
 * renamed into place, so a crash never leaves half a session.
 */
export class FileSessionStore implements SessionStore {
  constructor(
    private readonly dir: string,
    private readonly idleExpiryMs = DEFAULT_IDLE_EXPIRY_MS,
    private readonly now: () => number = Date.now,
  ) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  async get(sessionId: string): Promise<SessionRecord | undefined> {
    if (!SESSION_ID.test(sessionId)) return undefined;
    const record = await this.read(sessionId);
    if (record && (this.expired(record) || !current(record))) {
      await this.delete(sessionId);
      return undefined;
    }
    return record;
  }

  async save(record: SessionRecord): Promise<void> {
    if (!SESSION_ID.test(record.sessionId)) {
      throw new Error(`Not a session id: ${record.sessionId}`);
    }
    const file = this.file(record.sessionId);
    const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(
      temporary,
      JSON.stringify({ ...record, schemaVersion: SESSION_SCHEMA_VERSION }),
      { mode: 0o600 },
    );
    await rename(temporary, file);
  }

  async delete(sessionId: string): Promise<void> {
    if (!SESSION_ID.test(sessionId)) return;
    await rm(this.file(sessionId), { force: true });
  }

  async listByOwner(ownerUserId: string): Promise<SessionRecord[]> {
    const names = await readdir(this.dir);
    const records: SessionRecord[] = [];
    for (const name of names) {
      const id = name.endsWith(".json") ? name.slice(0, -5) : "";
      if (!SESSION_ID.test(id)) continue;
      const record = await this.read(id);
      if (!record) continue;
      if (this.expired(record) || !current(record)) {
        await this.delete(id);
      } else if (record.ownerUserId === ownerUserId) {
        records.push(record);
      }
    }
    return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  private file(sessionId: string): string {
    return join(this.dir, `${sessionId}.json`);
  }

  private expired(record: SessionRecord): boolean {
    return Date.parse(record.updatedAt) < this.now() - this.idleExpiryMs;
  }

  /** The record, or undefined when there is no file or it can't be read. */
  private async read(sessionId: string): Promise<SessionRecord | undefined> {
    try {
      return JSON.parse(await readFile(this.file(sessionId), "utf8"));
    } catch {
      return undefined;
    }
  }
}

import { AsyncLocalStorage } from "async_hooks";
import { Uid } from "@relica/types";

/**
 * Entities a writer may reference before they exist (#1163): a modelling
 * session's new kinds, each at the temporary UID it has in the batch being
 * previewed or committed. Inside `withDrafts`, Clarity2's lookups answer for
 * them from here instead of asking Archivist, which has never heard of them:
 * names (NameReader), categories (entity metadata), and "none" for the facts
 * an existing entity would have (qualifications, discriminating aspects).
 *
 * The writers stay unchanged: they reference a draft by UID exactly as they
 * reference anything else. A request-scoped context rather than a parameter,
 * for the same reason as Archivist's rolled-back scope (#1046): every lookup
 * inside the call sees it without each signature carrying it.
 */
export interface DraftRef {
  name: string;
  /** The quintessential category: physical-object, aspect, role, … */
  category: string;
  /** kind (default), individual, or qualification for a new value. */
  nature?: string;
  /** Its supertypes, as its own payload names them (all stored entities). */
  supertypes?: Uid[];
}

export type DraftRefs = ReadonlyMap<Uid, DraftRef>;

const storage = new AsyncLocalStorage<DraftRefs>();

/** Run `fn` with these drafts known to every lookup inside it. */
export function withDrafts<T>(
  drafts: DraftRefs,
  fn: () => Promise<T>,
): Promise<T> {
  return storage.run(drafts, fn);
}

/** The drafts of the current call, if any. */
export function currentDrafts(): DraftRefs | undefined {
  return storage.getStore();
}

/** The draft at `uid` in the current call, if it is one. */
export function draftAt(uid: Uid): DraftRef | undefined {
  return storage.getStore()?.get(uid);
}

/** `uids` without the current call's drafts, for a lookup Archivist can answer. */
export function withoutDrafts(uids: Uid[]): Uid[] {
  const drafts = storage.getStore();
  return drafts ? uids.filter((uid) => !drafts.has(uid)) : uids;
}

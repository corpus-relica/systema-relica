/**
 * What a client may set in a fact's history columns, on the wire (#1452,
 * part of the #860 plan). A fact's history is the platform's to write:
 *
 * - `successor_uid` (Gellish column 67), the fact that replaced this one;
 * - `latest_update` (column 10), the date of latest change, which on an
 *   ended fact is the end of its validity (Formal English §16.25);
 * - `created_at` (column 22), when Relica recorded the fact;
 * - an `approval_status` of replaced, history or deleted, which says the
 *   fact has ended.
 *
 * So a wire create or edit IGNORES the three columns (never refuses them,
 * so a client that echoes a whole row back still works) and REFUSES a
 * history status, which is a client bug, not a verdict on a fact.
 * A create keeps a stated `effective_from` (column 9, start of validity,
 * see start-of-validity.ts); an edit ignores it, since a fact's start is
 * part of what was stated when it was written.
 *
 * The people and the reason (#1453, Gellish columns 13, 6 and 24):
 * - `creator_uid`, the book's "UID of creator of fact": the person who first
 *   proposed the fact, who may not be who wrote the line. Like a start of
 *   validity, a wire create keeps a stated one and a wire edit ignores it.
 * - `author_uid`, "UID of author of latest change": the UID half of the
 *   `author` pair. Portal stamps it from the session where it describes a
 *   create (replacing any client claim), as it stamps `author`, so a wire
 *   create keeps what Portal sent; a wire edit ignores it.
 * - `reason`, why the row's status became what it is: the platform's, so
 *   ignored on every wire create and edit.
 *
 * Only the wire handlers apply this: in-process writers (method steps,
 * method authoring, the attach service, Prism's loader) keep setting the
 * columns they need. `updated_at` needs nothing here: no create or edit
 * ever writes the client's value.
 */
export const HISTORY_STATUSES = ["replaced", "history", "deleted"] as const;

/** The columns a wire create ignores; an edit ignores effective_from too */
export const IGNORED_ON_WIRE_CREATE = [
  "successor_uid",
  "latest_update",
  "created_at",
  "reason",
] as const;
export const IGNORED_ON_WIRE_EDIT = [
  ...IGNORED_ON_WIRE_CREATE,
  "effective_from",
  "creator_uid",
  "author_uid",
] as const;

export class HistoryStatusRefusedError extends Error {
  constructor(status: string) {
    super(
      `A fact can't be given the status "${status}": the platform sets that status when a fact ends.`,
    );
    this.name = "HistoryStatusRefusedError";
  }
}

export function isHistoryStatus(status: unknown): boolean {
  return (
    typeof status === "string" &&
    (HISTORY_STATUSES as readonly string[]).includes(
      status.trim().toLowerCase(),
    )
  );
}

function refuseHistoryStatus(fact: Record<string, any>): void {
  const status = fact?.approval_status;
  if (isHistoryStatus(status)) throw new HistoryStatusRefusedError(status);
}

function without<T extends Record<string, any>>(
  fact: T,
  columns: readonly string[],
): T {
  const copy: Record<string, any> = { ...fact };
  for (const column of columns) delete copy[column];
  return copy as T;
}

/** A fact a client sends to be created, cleaned of the history columns */
export function forWireCreate<T extends Record<string, any>>(fact: T): T {
  refuseHistoryStatus(fact);
  return without(fact, IGNORED_ON_WIRE_CREATE);
}

/** The changes a client sends for a fact, cleaned of the history columns */
export function forWireEdit<T extends Record<string, any>>(changes: T): T {
  refuseHistoryStatus(changes);
  return without(changes, IGNORED_ON_WIRE_EDIT);
}

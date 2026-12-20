export const HISTORY_STATUSES = ["replaced", "history", "deleted"] as const;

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

export function forWireCreate<T extends Record<string, any>>(fact: T): T {
  refuseHistoryStatus(fact);
  return without(fact, IGNORED_ON_WIRE_CREATE);
}

export function forWireEdit<T extends Record<string, any>>(changes: T): T {
  refuseHistoryStatus(changes);
  return without(changes, IGNORED_ON_WIRE_EDIT);
}

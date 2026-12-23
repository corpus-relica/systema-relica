import { isTempUid, Uid } from "@relica/types";
import {
  DeleteScope,
  FactValidationError,
  unavailableMessage,
} from "@relica/websocket-contracts";
import { mintedInScope } from "../graph/transaction-scope";
import type { RunQuery } from "./grounding";
import { seenBy } from "./public-collections";
import { universalNameOf } from "./universal-names";

type Field = FactValidationError["field"];

/** The columns that name a thing, and the field a refusal gives for each. */
export const NAMED_COLUMNS = {
  lh_object_uid: "lh",
  rel_type_uid: "rel",
  rh_object_uid: "rh",
  lh_role_uid: "general",
  rh_role_uid: "general",
  uom_uid: "general",
  lh_context_uid: "general",
  validity_context_uid: "valid_ctx",
  valid_ctx_uid: "valid_ctx",
  language_uid: "general",
} as const satisfies Record<string, Field>;

export type NamedColumn = keyof typeof NAMED_COLUMNS;

/** The columns in which a new fact's temporary UID becomes a new thing. */
export const NEW_IN_FACT: readonly NamedColumn[] = [
  "lh_object_uid",
  "rh_object_uid",
];

/** The columns in which a batch's temporary UID becomes a new thing. */
export const NEW_IN_BATCH: readonly NamedColumn[] = [
  ...NEW_IN_FACT,
  "rel_type_uid",
];

export interface WriteNews {
  /** UIDs this write has just given to new things. */
  introduced?: readonly Uid[];
  /** The columns in which a temporary UID stands for a new thing. */
  newIn?: readonly NamedColumn[];
}

export interface UnavailableThing {
  index: number;
  field: Field;
  uid: Uid;
}

export const seenDefinitionsQuery = `
  SELECT DISTINCT lh_object_uid AS uid FROM facts
   WHERE lh_object_uid = ANY($1::text[])
     AND rel_type_uid IN ('1146', '1225', '1726')
     AND (collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
`;

/** Thrown when a fact names a thing its writer can't see, or that isn't there. */
export class ThingUnavailableError extends Error {
  constructor(readonly uid: Uid) {
    super(unavailableMessage(uid));
    this.name = "ThingUnavailableError";
  }
}

/**
 * Answers every thing these facts name that the caller may not: one with no
 * defining fact in a collection they see, unless it is universal ("anything", a
 * day, a number) or new in this write. A thing that is hidden and one that
 * doesn't exist are answered alike. In the order of the facts, then of
 * NAMED_COLUMNS.
 */
export async function unavailableThings(
  run: RunQuery,
  facts: Array<Record<string, unknown>>,
  visible: readonly Uid[],
  { introduced = [], newIn = NEW_IN_FACT }: WriteNews = {},
): Promise<UnavailableThing[]> {
  const known = new Set<unknown>([...introduced, ...mintedInScope()]);
  const asked = facts.flatMap((fact, index) =>
    (Object.keys(NAMED_COLUMNS) as NamedColumn[]).flatMap((column) => {
      const uid = fact?.[column] as Uid | null | undefined;
      if (uid == null || (uid as string) === "") return [];
      if (newIn.includes(column) && isTempUid(uid)) return [];
      if (known.has(uid)) return [];
      if (typeof uid === "string" && universalNameOf(uid) !== null) return [];
      return [{ index, field: NAMED_COLUMNS[column], uid }];
    }),
  );
  if (!asked.length) return [];
  const rows = await run(seenDefinitionsQuery, [
    [...new Set(asked.map(({ uid }) => String(uid)))],
    await seenBy(run, visible),
  ]);
  const seen = new Set<unknown>(rows.map((row) => row.uid));
  return asked.filter(({ uid }) => !seen.has(uid));
}

/**
 * Throws ThingUnavailableError if one of these facts names a thing the caller
 * may not. A null `scope` always passes.
 */
export async function assertThingsAvailable(
  run: RunQuery,
  facts: Array<Record<string, unknown>>,
  scope: DeleteScope | null,
  news: WriteNews = {},
): Promise<void> {
  if (scope === null) return;
  const [first] = await unavailableThings(
    run,
    facts,
    scope.visibleCollections,
    news,
  );
  if (first) throw new ThingUnavailableError(first.uid);
}

/**
 * Answers what an update makes a fact name that it didn't: the changed columns
 * whose UID the stored fact has nowhere.
 */
export function newlyNamed(
  stored: Record<string, unknown>,
  changes: Record<string, unknown>,
): Record<string, unknown> {
  const columns = Object.keys(NAMED_COLUMNS) as NamedColumn[];
  const before = new Set(columns.map((column) => stored[column]));
  return Object.fromEntries(
    columns
      .filter((column) => column in changes && !before.has(changes[column]))
      .map((column) => [column, changes[column]]),
  );
}

import type { Uid } from "@relica/types";
import {
  definitionRefusedMessage,
  DeleteScope,
} from "@relica/websocket-contracts";
import { byFactUid } from "../graph/uid-order";
import { classifyDeleteAccess } from "./delete-access";
import { DEFINING_RELATIONS, RunQuery } from "./grounding";
import { libraryDenial } from "./library";
import { publicCollectionsQuery } from "./public-collections";
import {
  ANYTHING,
  isCanonicalDefinition,
  universalNameOf,
} from "./universal-names";
import { newInWrite, WriteNews } from "./visibility-access";

const DEFINING = DEFINING_RELATIONS.map((uid) => `'${uid}'`).join(", ");

export const definitionsQuery = `
  WITH asked AS (SELECT unnest($1::text[]) COLLATE "C" AS uid),
  without_definition AS (
    SELECT uid FROM asked
     WHERE NOT EXISTS (SELECT 1 FROM facts d
                        WHERE d.lh_object_uid = asked.uid
                          AND d.rel_type_uid IN (${DEFINING}))
  ),
  found AS (
    SELECT 'definition' AS role, f.fact_uid, f.lh_object_uid AS uid,
           f.lh_object_name AS name, f.collection_uid, f.collection_name
      FROM facts f
     WHERE f.lh_object_uid IN (SELECT uid FROM asked)
       AND f.rel_type_uid IN (${DEFINING})
    UNION ALL
    SELECT 'use', f.fact_uid, f.rh_object_uid, f.rh_object_name,
           f.collection_uid, f.collection_name
      FROM facts f
     WHERE f.rh_object_uid IN (SELECT uid FROM without_definition)
       AND f.rel_type_uid IN (${DEFINING})
  )
  SELECT * FROM found ORDER BY ${byFactUid()}
`;

export interface DefinitionRow {
  role: "definition" | "use";
  fact_uid: Uid;
  uid: Uid;
  name: string | null;
  collection_uid: Uid | null;
  collection_name: string | null;
}

export interface DefinitionGraph {
  rows: readonly DefinitionRow[];
  publicCollections: readonly Uid[];
}

export interface WrittenFact {
  lh_object_uid?: unknown;
  lh_object_name?: unknown;
  rel_type_uid?: unknown;
  rh_object_uid?: unknown;
  rh_object_name?: unknown;
  collection_uid?: unknown;
}

export type DefinitionWrite = WrittenFact & { replaces?: Uid };

export interface DefinitionNews extends WriteNews {
  alongside?: readonly WrittenFact[];
}

export type DefinitionProblem =
  | { rule: "anything" }
  | { rule: "authority"; uid: Uid; blocking: DefinitionRow | null }
  | { rule: "destination"; uid: Uid }
  | { rule: "publishes"; uid: Uid }
  | { rule: "dependency"; uid: Uid; on: Uid };

export class DefinitionRefusedError extends Error {
  constructor(reason: string) {
    super(definitionRefusedMessage(reason));
    this.name = "DefinitionRefusedError";
  }
}

interface Definition {
  lh: Uid;
  rel: Uid;
  rh: Uid;
  collection: Uid | null;
  replaces: Uid | null;
}

const textOf = (value: unknown): string | null =>
  value == null || value === "" ? null : String(value);

function definitionIn(write: DefinitionWrite): Definition | null {
  const lh = textOf(write?.lh_object_uid);
  const rel = textOf(write?.rel_type_uid);
  const rh = textOf(write?.rh_object_uid);
  if (lh === null || rel === null || rh === null) return null;
  if (!DEFINING_RELATIONS.includes(rel)) return null;
  return {
    lh,
    rel,
    rh,
    collection: textOf(write.collection_uid),
    replaces: write.replaces ?? null,
  };
}

const definitionsIn = (writes: readonly DefinitionWrite[]): Definition[] =>
  writes.flatMap((write) => definitionIn(write) ?? []);

const JUDGED_COLUMNS = [
  "lh_object_uid",
  "rel_type_uid",
  "rh_object_uid",
  "collection_uid",
] as const;

/**
 * Answers the definition an update makes of a stored fact, or null when it
 * makes none: the fact defines nothing afterwards, or already said the same in
 * the same collection.
 */
export function definitionMadeBy(
  stored: Record<string, unknown>,
  set: Record<string, unknown>,
): DefinitionWrite | null {
  const after: DefinitionWrite = {
    ...stored,
    ...set,
    replaces: stored.fact_uid as Uid,
  };
  const changed = JUDGED_COLUMNS.some(
    (column) => textOf(after[column]) !== textOf(stored[column]),
  );
  return changed && definitionIn(after) ? after : null;
}

/**
 * Answers the first rule these definitions break, or null. A public entity is
 * defined only by who may change its public definitions, in a public
 * collection, and rests only on public entities; a private one by who may
 * change all its definitions. Entities the caller can't see are passed over.
 * `alongside` lists new facts of the same write that are judged by themselves.
 */
export function judgeDefinitions(
  writes: readonly DefinitionWrite[],
  graph: DefinitionGraph,
  scope: DeleteScope,
  { alongside = [], ...news }: DefinitionNews = {},
): DefinitionProblem | null {
  const publicOnes = new Set(graph.publicCollections);
  const seenOnes = new Set([...scope.visibleCollections, ...publicOnes]);
  const isPublic = (collection: Uid | null) =>
    collection === null || publicOnes.has(collection);
  const isSeen = (collection: Uid | null) =>
    collection === null || seenOnes.has(collection);
  const mayChange = ({ collection_uid }: DefinitionRow) =>
    classifyDeleteAccess(collection_uid, scope) === "allowed";
  const isNew = newInWrite(news);

  const judged = definitionsIn(writes);
  const written = [...judged, ...definitionsIn(alongside)];
  const replaced = new Set(judged.map(({ replaces }) => replaces));
  const rowsOf = (uid: Uid, role: DefinitionRow["role"]) =>
    graph.rows.filter((row) => row.uid === uid && row.role === role);
  const collectionsAfter = (uid: Uid) => [
    ...rowsOf(uid, "definition")
      .filter((row) => !replaced.has(row.fact_uid))
      .map((row) => row.collection_uid),
    ...written
      .filter(({ lh }) => lh === uid)
      .map(({ collection }) => collection),
  ];
  const isHidden = (uid: Uid, column: "lh_object_uid" | "rh_object_uid") =>
    !isNew(column, uid) &&
    universalNameOf(uid) === null &&
    !rowsOf(uid, "definition").some((row) => isSeen(row.collection_uid));
  const isPublicParent = (uid: Uid) => {
    if (universalNameOf(uid) !== null) return true;
    const after = collectionsAfter(uid);
    return after.length === 0 || after.some(isPublic);
  };

  const problemOf = ({ lh, rel, rh, collection }: Definition) => {
    if (lh === ANYTHING) return { rule: "anything" } as const;
    if (isHidden(lh, "lh_object_uid") || isHidden(rh, "rh_object_uid")) {
      return null;
    }
    const universal = universalNameOf(lh) !== null;
    if (universal && isCanonicalDefinition(lh, rel, rh)) return null;

    const before = rowsOf(lh, "definition");
    const publicRows = (before.length ? before : rowsOf(lh, "use")).filter(
      (row) => isPublic(row.collection_uid),
    );
    const wasPublic = universal || publicRows.length > 0;
    const blocking = (publicRows.length ? publicRows : before).find(
      (row) => !mayChange(row),
    );
    if (universal ? !scope.isAdmin : blocking) {
      return {
        rule: "authority",
        uid: lh,
        blocking: universal ? null : blocking,
      } as const;
    }
    if (publicOnes.size === 0) return null;

    const after = collectionsAfter(lh);
    if (!wasPublic && !after.some(isPublic)) return null;
    if (!isPublic(collection)) return { rule: "destination", uid: lh } as const;
    if (!wasPublic && !after.every(isPublic)) {
      return { rule: "publishes", uid: lh } as const;
    }
    return isPublicParent(rh)
      ? null
      : ({ rule: "dependency", uid: lh, on: rh } as const);
  };

  for (const definition of judged) {
    const problem = problemOf(definition);
    if (problem) return problem;
  }
  return null;
}

/**
 * Answers a problem in words. An entity is named only as the caller sees it: as
 * they wrote it when it is new, else as a fact in a collection they see does,
 * else by its UID.
 */
export function describeProblem(
  problem: DefinitionProblem,
  writes: readonly DefinitionWrite[],
  graph: DefinitionGraph,
  scope: DeleteScope,
  news: DefinitionNews = {},
): string {
  const seenOnes = [...scope.visibleCollections, ...graph.publicCollections];
  const isNew = newInWrite(news);
  const sentNameOf = (uid: Uid) => {
    if (!isNew("lh_object_uid", uid)) return null;
    const ends = [...writes, ...(news.alongside ?? [])].flatMap((write) => [
      [write.lh_object_uid, write.lh_object_name],
      [write.rh_object_uid, write.rh_object_name],
    ]);
    return textOf(ends.find(([end, name]) => end === uid && !!name)?.[1]);
  };
  const seenNameOf = (uid: Uid) =>
    graph.rows.find(
      (row) =>
        row.uid === uid &&
        !!row.name &&
        (row.collection_uid === null || seenOnes.includes(row.collection_uid)),
    )?.name;
  const nameOf = (uid: Uid) => {
    const name = universalNameOf(uid) ?? seenNameOf(uid) ?? sentNameOf(uid);
    return name ? `"${name}"` : uid;
  };

  switch (problem.rule) {
    case "anything":
      return `nothing is above "anything", so no fact can define it.`;
    case "authority":
      return `${nameOf(problem.uid)} is defined in a collection you can't change.`;
    case "destination":
      return `${nameOf(problem.uid)} is public, so a fact that defines it goes in a public collection.`;
    case "publishes":
      return `${nameOf(problem.uid)} would become public while another fact that defines it is in a private collection.`;
    case "dependency":
      return `${nameOf(problem.uid)} is public, or would be, and can't rest on ${nameOf(problem.on)}, which isn't public.`;
  }
}

async function graphOf(
  run: RunQuery,
  writes: readonly DefinitionWrite[],
): Promise<DefinitionGraph | null> {
  const definitions = definitionsIn(writes);
  if (definitions.length === 0) return null;
  const uids = new Set(definitions.flatMap(({ lh, rh }) => [lh, rh]));
  const asked = [...uids].filter((uid) => universalNameOf(uid) === null);
  const rows = asked.length ? await run(definitionsQuery, [asked]) : [];
  const publicRows = await run(publicCollectionsQuery, []);
  return {
    rows: rows as unknown as DefinitionRow[],
    publicCollections: publicRows.map((row) => row.uid as Uid),
  };
}

/** Answers why a definition would be refused, and by which rule, or null. */
export async function definitionProblem(
  run: RunQuery,
  writes: readonly DefinitionWrite[],
  scope: DeleteScope,
  news: DefinitionNews = {},
): Promise<{ problem: DefinitionProblem; reason: string } | null> {
  const graph = await graphOf(run, writes);
  if (!graph) return null;
  const problem = judgeDefinitions(writes, graph, scope, news);
  if (!problem) return null;
  return {
    problem,
    reason: describeProblem(problem, writes, graph, scope, news),
  };
}

/**
 * Throws unless the caller may make every definition among these facts: the
 * error of `denied` when they have no authority over what one defines, which is
 * all a non-admin is told; DefinitionRefusedError, with the reason, for an
 * admin; in a method, that the library is read-only when that is what stops it.
 * A null `scope` always passes.
 */
export async function assertDefinitionsAllowed(
  run: RunQuery,
  writes: readonly DefinitionWrite[],
  scope: DeleteScope | null,
  denied: () => Error,
  news: DefinitionNews = {},
): Promise<void> {
  if (scope === null) return;
  const found = await definitionProblem(run, writes, scope, news);
  if (!found) return;
  const { problem, reason } = found;
  if (problem.rule === "authority") {
    const { blocking, uid } = problem;
    throw (
      libraryDenial(
        blocking,
        scope,
        `The definition of ${blocking?.name ? `"${blocking.name}"` : uid}`,
      ) ?? denied()
    );
  }
  throw scope.isAdmin ? new DefinitionRefusedError(reason) : denied();
}

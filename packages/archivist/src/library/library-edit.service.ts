import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import {
  ADMIN_REQUIRED_MESSAGE,
  DeleteScope,
  isLibraryCollection,
  UPDATE_DENIED_MESSAGE,
  type LibraryEdit,
  type LibraryEditPreview,
  type LibraryEditResult,
  type MethodScriptStep,
} from "@relica/websocket-contracts";
import { GraphServicePg } from "../graph/graph.service.pg";
import { classifyDeleteAccess } from "../fact/delete-access";
import { MethodRuntimeService } from "../method-runtime/method-runtime.service";
import { MethodAuthor } from "../method-runtime/method-runtime.types";
import { byFactUid } from "../graph/uid-order";
import { Uid } from "@relica/types";

/**
 * Changing the library on purpose (#1340).
 *
 * In a method call the library is read-only, admins included (see
 * `fact/library.ts`). These admin-only edits are the deliberate way: each is
 * a one-step script of the everyday method (`rename`, `changeSupertype`,
 * `reclassify`), so every check those methods make still applies, run with
 * the library writable for that call (`libraryEdit`) and writing in the
 * collection of the fact it replaces, so a library definition stays in the
 * library. The preview is the script's dry run; the commit is a script
 * commit (one at a time, all or nothing), refused unless the preview's key
 * still matches.
 *
 * Only for library things: something outside the library is changed with
 * the methods themselves.
 */

/** A fact defining the thing (1146/1225/1726, the thing on the left). */
interface DefiningRow {
  rel_type_uid: unknown;
  rh_object_uid: unknown;
  lh_object_name: string;
  collection_uid: unknown;
  collection_name: string | null;
}

interface Plan {
  preview: LibraryEditPreview;
  step: MethodScriptStep;
  /** Where the script writes, and the caller it runs as. */
  collectionUid: Uid | undefined;
  scriptKey: string | undefined;
}

const METHOD_OF: Record<LibraryEdit["kind"], string> = {
  rename: "rename",
  move: "changeSupertype",
  reclassify: "reclassify",
};

const definingQuery = `
  SELECT rel_type_uid, rh_object_uid, lh_object_name, collection_uid,
         collection_name
    FROM facts
   WHERE lh_object_uid = $1 AND rel_type_uid IN ('1146', '1225', '1726')
   ORDER BY ${byFactUid()}`;

/** Facts that carry the thing's name in one of rename's name slots. */
const namingFactsQuery = `
  SELECT count(*)::int AS n FROM facts
   WHERE lh_object_uid = $1 OR rh_object_uid = $1 OR rel_type_uid = $1
      OR lh_role_uid = $1 OR rh_role_uid = $1 OR uom_uid = $1
      OR lh_context_uid = $1 OR validity_context_uid = $1`;

@Injectable()
export class LibraryEditService {
  constructor(
    private readonly runtime: MethodRuntimeService,
    private readonly graphService: GraphServicePg,
  ) {}

  /**
   * What the edit would change and why it would be refused. Writes nothing.
   * `author` is the admin who asked (#1454): what the edit writes says so.
   * Without one (in-process callers) it says "system".
   */
  async preview(
    edit: LibraryEdit,
    scope: DeleteScope,
    author?: MethodAuthor,
  ): Promise<LibraryEditPreview> {
    return (await this.plan(edit, scope, author)).preview;
  }

  /**
   * Make the edit, if it still matches the preview whose `key` is sent. The
   * key covers who writes it (#1454), so another admin committing an edit
   * someone else previewed is refused as changed.
   */
  async commit(
    edit: LibraryEdit,
    key: string,
    scope: DeleteScope,
    author?: MethodAuthor,
  ): Promise<LibraryEditResult> {
    const plan = await this.plan(edit, scope, author);
    const { preview } = plan;
    if (preview.reasons.length > 0) {
      return {
        outcome: "refused",
        reason: "invalid",
        message: `${preview.reasons.join(" ")} Nothing was written.`,
      };
    }
    if (preview.key !== key || !plan.scriptKey) {
      return {
        outcome: "refused",
        reason: "changed",
        message:
          "What this edit would change has changed since the preview. Nothing was written: preview it again.",
      };
    }

    const result = await this.runtime.commitScript(
      [plan.step],
      plan.scriptKey,
      scope.visibleCollections,
      scope.defaultCollectionId ?? null,
      plan.collectionUid,
      true,
      ownedOf(scope),
      { libraryEdit: true, author },
    );
    if (result.outcome === "committed") {
      return {
        outcome: "written",
        created: result.created,
        deleted: result.deleted,
        ...(preview.renamed ? { renamed: preview.renamed } : {}),
      };
    }
    if (result.outcome === "uncertain") return result;
    return {
      outcome: "refused",
      reason: result.reason === "failed-step" ? "invalid" : result.reason,
      message: result.message,
    };
  }

  private async plan(
    edit: LibraryEdit,
    scope: DeleteScope,
    author?: MethodAuthor,
  ): Promise<Plan> {
    if (!scope.isAdmin) throw new Error(ADMIN_REQUIRED_MESSAGE);

    const defining: DefiningRow[] = await this.graphService.execQuery(
      definingQuery,
      [edit.uid],
    );
    // A thing with no definition, or one the caller can't fully see, is
    // the opaque denial: nothing about it is revealed.
    if (
      defining.length === 0 ||
      defining.some(
        (row) => classifyDeleteAccess(row.collection_uid, scope) === "unseen",
      )
    ) {
      throw new Error(UPDATE_DENIED_MESSAGE);
    }

    const name = defining[0].lh_object_name;
    const method = METHOD_OF[edit.kind];
    const reasons: string[] = [];
    if (!defining.some((row) => isLibraryCollection(row.collection_uid))) {
      reasons.push(
        `"${name}" isn't in the library: change it with the ${method} method.`,
      );
    }

    const replaced = replacedRow(edit, defining);
    const collection = replaced
      ? {
          uid: Number(replaced.collection_uid ?? 0) || null,
          name: replaced.collection_name ?? null,
        }
      : null;
    if (collection && collection.uid === null) {
      reasons.push(
        `The fact it replaces is global, which a library edit can't write yet.`,
      );
    }

    let renamed: LibraryEditPreview["renamed"];
    if (edit.kind === "rename") {
      const [{ n }] = await this.graphService.execQuery(namingFactsQuery, [
        edit.uid,
      ]);
      renamed = { from: name, to: edit.name, facts: Number(n) };
      if (edit.name === name) reasons.push(`It is already called "${name}".`);
    }

    const step: MethodScriptStep = {
      target: edit.uid,
      method,
      args: argsOf(edit),
    };
    const collectionUid =
      collection?.uid ?? scope.defaultCollectionId ?? undefined ?? undefined;

    let wouldCreate: LibraryEditPreview["wouldCreate"] = [];
    let wouldDelete: LibraryEditPreview["wouldDelete"] = [];
    let scriptKey: string | undefined;
    if (reasons.length === 0) {
      const dry = await this.runtime.dryRunScript(
        [step],
        scope.visibleCollections,
        scope.defaultCollectionId ?? null,
        collectionUid,
        true,
        ownedOf(scope),
        { libraryEdit: true, author },
      );
      wouldCreate = dry.wouldCreate;
      wouldDelete = dry.wouldDelete;
      if (!dry.ok) {
        reasons.push(dry.failedStep?.message ?? `${method} failed.`);
      } else if (dry.validation && !dry.validation.valid) {
        reasons.push(
          dry.validation.message ??
            "Submit's check refuses what this edit would write.",
        );
      } else {
        scriptKey = dry.key;
      }
    }

    const preview: LibraryEditPreview = {
      edit,
      collection: edit.kind === "rename" ? null : collection,
      wouldCreate,
      wouldDelete,
      ...(renamed ? { renamed } : {}),
      reasons,
      ...(reasons.length === 0 && scriptKey
        ? { key: keyOf(edit, scriptKey, name, renamed) }
        : {}),
    };
    return { preview, step, collectionUid, scriptKey };
  }
}

/** The defining fact a move or reclassify replaces, if the thing has it. */
function replacedRow(
  edit: LibraryEdit,
  defining: DefiningRow[],
): DefiningRow | undefined {
  if (edit.kind === "rename") return undefined;
  const [rel, from] =
    edit.kind === "move" ? [1146, edit.fromUid] : [1225, edit.fromKindUid];
  return defining.find(
    (row) => row.rel_type_uid === rel && row.rh_object_uid === from,
  );
}

function argsOf(edit: LibraryEdit): Record<string, unknown> {
  switch (edit.kind) {
    case "rename":
      return { name: edit.name };
    case "move":
      return {
        fromUid: edit.fromUid,
        toUid: edit.toUid,
        ...(edit.definition?.trim() ? { definition: edit.definition } : {}),
      };
    default:
      return { fromKindUid: edit.fromKindUid, newKindUid: edit.newKindUid };
  }
}

/** The caller's owned collections, from the writable ones. */
function ownedOf(scope: DeleteScope): Uid[] {
  return scope.writableCollections.filter(
    (uid) => uid !== scope.defaultCollectionId,
  );
}

/**
 * What the commit must still find: the dry run's script key (the facts it
 * writes and removes), and for a rename the name now and how many facts
 * carry it, since a rename writes no fact for the script key to see.
 */
function keyOf(
  edit: LibraryEdit,
  scriptKey: string,
  name: string,
  renamed: LibraryEditPreview["renamed"],
): string {
  return createHash("sha256")
    .update(JSON.stringify({ edit, scriptKey, name, renamed: renamed ?? null }))
    .digest("hex");
}

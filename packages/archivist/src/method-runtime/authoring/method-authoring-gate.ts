import { createHash } from "crypto";
import { Injectable, Logger } from "@nestjs/common";
import {
  METHOD_AUTHOR_CHANGED_MESSAGE,
  METHOD_AUTHOR_INVALID_MESSAGE,
  type DeleteScope,
  type MethodAuthorPreview,
  type MethodAuthorResult,
  type MethodBody,
  type MethodDefineInput,
  type MethodMount,
  type MethodUpdateInput,
} from "@relica/websocket-contracts";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { ValidationService } from "../../validation/validation.service";
import { extractInvokeTargets, lintMethodDSL, parseMethodDSL } from "../dsl";
import { MethodAuthorService } from "../method-author.service";
import { MethodRegistry } from "../method-registry";
import type { MethodSide, ParsedMethodDSL } from "../method-runtime.types";
import { canonicalJson } from "../script/script-key";
import { checkMount, MountCheckLookups } from "./mount-check";
import { byFactUid } from "../../graph/uid-order";

type Op = MethodAuthorPreview["op"];

/** A preview, with the key it would have even when something refuses. */
interface Checked {
  preview: MethodAuthorPreview;
  key: string;
}

const ANYTHING = 730000;

/**
 * Checked method authoring (#1327): every define, update and remove that
 * comes over the wire is previewed first (every check, nothing written) and
 * then written with the preview's key, which is refused when the method or
 * its mounts changed since. The checks:
 * - define and update: the body parses and uses only what the interpreter
 *   knows (`lintMethodDSL`); every `invoke:` names a mounted method (or the
 *   method itself); each individuals'-side mount can play the roles the body
 *   writes the called thing into (`checkMount`);
 * - define: the kind is a kind, and no method of that name is mounted on it
 *   for that side yet (update changes that one);
 * - update, remove: not a system method;
 * - remove: no other method still calls it while it is the last method of
 *   its name (calls go by name and are resolved at run time, Smalltalk's way).
 *
 * The writes themselves stay with `MethodAuthorService`, which in-process
 * callers (E2E fixtures, content checks) use directly, unchecked. Writes run
 * one at a time, so two defines of one name can't both pass the check.
 */
@Injectable()
export class MethodAuthoringGate {
  private readonly logger = new Logger(MethodAuthoringGate.name);
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly registry: MethodRegistry,
    private readonly author: MethodAuthorService,
    private readonly graphService: GraphServicePg,
    private readonly gellishBaseService: GellishBaseService,
    private readonly validationService: ValidationService,
    private readonly cacheService: CacheService,
  ) {}

  // --- previews ---

  async previewDefine(input: MethodDefineInput): Promise<MethodAuthorPreview> {
    return (await this.checkDefine(input)).preview;
  }

  async previewUpdate(
    methodEntityUid: number,
    updates: MethodUpdateInput,
  ): Promise<MethodAuthorPreview> {
    return (await this.checkUpdate(methodEntityUid, updates)).preview;
  }

  async previewRemove(methodEntityUid: number): Promise<MethodAuthorPreview> {
    return (await this.checkRemove(methodEntityUid)).preview;
  }

  // --- writes ---

  async define(
    input: MethodDefineInput,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.oneAtATime(async () => {
      const checked = await this.checkDefine(input);
      const refusal = this.refusal(checked, key);
      if (refusal) return refusal;
      const written = await this.author.defineMethod(
        input.name,
        input.kindUid,
        input.params,
        input.dsl,
        input.returns,
        input.description,
        input.isStatic,
      );
      return this.written("define", written.methodEntityUid, checked);
    });
  }

  async update(
    methodEntityUid: number,
    updates: MethodUpdateInput,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.oneAtATime(async () => {
      const checked = await this.checkUpdate(methodEntityUid, updates);
      const refusal = this.refusal(checked, key);
      if (refusal) return refusal;
      await this.author.updateDefinition(methodEntityUid, {
        dsl: updates.dsl,
        params: updates.params,
        returns: updates.returns,
        description: updates.description,
      });
      return this.written("update", methodEntityUid, checked);
    });
  }

  async remove(
    methodEntityUid: number,
    scope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.oneAtATime(async () => {
      const checked = await this.checkRemove(methodEntityUid);
      const refusal = this.refusal(checked, key);
      if (refusal) return refusal;
      // The delete rules (#1045) still decide whether its facts may go.
      await this.author.removeDefinition(methodEntityUid, scope);
      return this.written("remove", methodEntityUid, checked);
    });
  }

  // --- checks ---

  private async checkDefine(input: MethodDefineInput): Promise<Checked> {
    const side: MethodSide = input.isStatic ? "kind" : "individual";
    const reasons: string[] = [];
    const warnings: string[] = [];
    const definition: MethodBody = {
      params: input.params,
      returns: input.returns,
      dsl: input.dsl,
      description: input.description,
    };

    const kindName = await this.kindName(input.kindUid);
    if (kindName === undefined) {
      reasons.push(
        `${input.kindUid} isn't a kind, so a method can't be mounted on it`,
      );
    }
    const mounts: MethodMount[] = [{ kindUid: input.kindUid, kindName, side }];

    const existing = await this.registry.lookup(
      input.kindUid,
      input.name,
      side,
    );
    if (existing) {
      reasons.push(
        `A method '${input.name}' is already mounted on ${this.label(mounts[0])} for ${side === "kind" ? "the kind itself" : "its individuals"} (method ${existing.entityUid}): update that one instead`,
      );
    }

    await this.checkBody(
      input.name,
      null,
      input.dsl,
      mounts,
      reasons,
      warnings,
    );

    return this.answer(
      "define",
      undefined,
      input.name,
      definition,
      mounts,
      reasons,
      warnings,
      {
        input: {
          ...definition,
          name: input.name,
          kindUid: input.kindUid,
          side,
        },
      },
    );
  }

  private async checkUpdate(
    methodEntityUid: number,
    updates: MethodUpdateInput,
  ): Promise<Checked> {
    const stored = await this.stored(methodEntityUid);
    const reasons: string[] = [];
    const warnings: string[] = [];
    const mounts = await this.mounts(methodEntityUid);

    if (await this.registry.isSystemMethod(methodEntityUid)) {
      reasons.push("System methods can't be changed");
    }
    if (stored.body.native) {
      reasons.push(
        `'${stored.name}' is a native method: its body is TypeScript, not a DSL to update`,
      );
    }

    const merged: MethodBody = {
      params: updates.params ?? stored.body.params ?? [],
      returns: updates.returns ?? stored.body.returns,
      dsl: updates.dsl ?? stored.body.dsl ?? "",
      description: updates.description ?? stored.body.description,
    };
    if (!stored.body.native) {
      await this.checkBody(
        stored.name,
        methodEntityUid,
        merged.dsl,
        mounts,
        reasons,
        warnings,
      );
    }

    return this.answer(
      "update",
      methodEntityUid,
      stored.name,
      merged,
      mounts,
      reasons,
      warnings,
      { updates, stored: stored.fullDefinition },
    );
  }

  private async checkRemove(methodEntityUid: number): Promise<Checked> {
    const stored = await this.stored(methodEntityUid);
    const reasons: string[] = [];
    const mounts = await this.mounts(methodEntityUid);

    if (await this.registry.isSystemMethod(methodEntityUid)) {
      reasons.push("System methods can't be removed");
    }

    const all = await this.registry.listAll();
    const othersOfName = all.filter(
      (m) => m.name === stored.name && m.entityUid !== methodEntityUid,
    );
    if (othersOfName.length === 0) {
      const callers = new Map<number, string>();
      for (const m of all) {
        if (m.entityUid === methodEntityUid || callers.has(m.entityUid))
          continue;
        if (this.invokes(m, stored.name)) callers.set(m.entityUid, m.name);
      }
      for (const [uid, name] of callers) {
        reasons.push(
          `'${name}' (method ${uid}) still calls '${stored.name}', and no other method of that name would remain: change or remove '${name}' first`,
        );
      }
    }

    return this.answer(
      "remove",
      methodEntityUid,
      stored.name,
      stored.body.native ? undefined : this.bodyOf(stored.body),
      mounts,
      reasons,
      [],
      { stored: stored.fullDefinition },
    );
  }

  /** The checks on a body, for each of its mounts. */
  private async checkBody(
    name: string,
    methodEntityUid: number | null,
    dsl: string,
    mounts: MethodMount[],
    reasons: string[],
    warnings: string[],
  ): Promise<void> {
    let parsed: ParsedMethodDSL;
    try {
      parsed = parseMethodDSL(dsl);
    } catch (err) {
      reasons.push(`The DSL doesn't parse: ${(err as Error).message}`);
      return;
    }

    reasons.push(...lintMethodDSL(parsed));

    const targets = extractInvokeTargets(parsed).filter((t) => t !== name);
    if (targets.length > 0) {
      const mounted = new Set(
        (await this.registry.listAll())
          .filter((m) => m.entityUid !== methodEntityUid)
          .map((m) => m.name),
      );
      for (const target of targets) {
        if (!mounted.has(target)) {
          reasons.push(`invoke: '${target}' isn't a mounted method`);
        }
      }
    }

    for (const mount of mounts) {
      const result = await checkMount(this.lookups, mount, parsed);
      reasons.push(...result.reasons);
      warnings.push(...result.warnings);
    }
  }

  private readonly lookups: MountCheckLookups = {
    requiredRoles: (relUid) => this.gellishBaseService.getRequiredRoles(relUid),
    canPlay: (kindUid, roleUid) =>
      this.validationService.canPlayRoleP(kindUid, roleUid),
    lineageOf: async (uid) =>
      (await this.cacheService.lineageOf(uid)).map(Number),
  };

  // --- helpers ---

  /** Whether a listed method's body calls `name`; an unreadable body doesn't. */
  private invokes(method: { entityUid: number; dsl: string }, name: string) {
    if (!method.dsl) return false;
    try {
      return extractInvokeTargets(parseMethodDSL(method.dsl)).includes(name);
    } catch (err) {
      this.logger.warn(
        `Method ${method.entityUid}'s body doesn't parse, so it isn't counted as a caller: ${(err as Error).message}`,
      );
      return false;
    }
  }

  private async stored(methodEntityUid: number) {
    const existing = await this.registry.lookupByEntityUid(methodEntityUid);
    if (!existing) {
      throw new Error(`Method entity ${methodEntityUid} not found`);
    }
    const body =
      typeof existing.fullDefinition === "string"
        ? JSON.parse(existing.fullDefinition)
        : existing.fullDefinition;
    return {
      name: existing.name,
      body: body ?? {},
      fullDefinition: existing.fullDefinition,
    };
  }

  private bodyOf(body: any): MethodBody {
    return {
      params: body.params ?? [],
      returns: body.returns,
      dsl: body.dsl ?? "",
      description: body.description,
    };
  }

  private async mounts(methodEntityUid: number): Promise<MethodMount[]> {
    return (await this.registry.mountsOf(methodEntityUid)).map((m) => ({
      kindUid: m.kindUid,
      kindName: m.kindName,
      side: m.side,
    }));
  }

  /** The kind's name, or undefined when `uid` isn't in the taxonomy. */
  private async kindName(uid: number): Promise<string | undefined> {
    const rows = await this.graphService.execQuery(
      `(SELECT lh_object_name AS name FROM facts
         WHERE rel_type_uid = '1146' AND lh_object_uid = $1
         ORDER BY ${byFactUid()} LIMIT 1)
       UNION ALL
       (SELECT rh_object_name AS name FROM facts
         WHERE rel_type_uid = '1146' AND rh_object_uid = $1
         ORDER BY ${byFactUid()} LIMIT 1)`,
      [uid] as any,
    );
    if (rows.length > 0) return rows[0].name;
    return uid === ANYTHING ? "anything" : undefined;
  }

  private label(mount: MethodMount): string {
    return mount.kindName
      ? `${mount.kindName} (${mount.kindUid})`
      : `kind ${mount.kindUid}`;
  }

  /**
   * The preview, and its key: what would be written (the body, the mounts
   * with their wiring) and the stored state it replaces, so an edit or a
   * remount since the preview changes it.
   */
  private async answer(
    op: Op,
    methodEntityUid: number | undefined,
    name: string,
    definition: MethodBody | undefined,
    mounts: MethodMount[],
    reasons: string[],
    warnings: string[],
    replaces: Record<string, unknown>,
  ): Promise<Checked> {
    const wiring =
      methodEntityUid === undefined
        ? []
        : await this.registry.mountsOf(methodEntityUid);
    const key = createHash("sha256")
      .update(
        canonicalJson({
          op,
          methodEntityUid,
          name,
          definition,
          // Names left out: renaming a kind changes no method.
          mounts:
            wiring.length > 0
              ? wiring.map(({ kindUid, side, factUid }) => ({
                  kindUid,
                  side,
                  factUid,
                }))
              : mounts.map(({ kindUid, side }) => ({ kindUid, side })),
          replaces,
        }),
      )
      .digest("hex");
    return {
      key,
      preview: {
        op,
        ...(methodEntityUid !== undefined && { methodEntityUid }),
        name,
        ...(definition && { definition }),
        mounts,
        reasons,
        warnings,
        ...(reasons.length === 0 && { key }),
      },
    };
  }

  private refusal(checked: Checked, key: string): MethodAuthorResult | null {
    if (checked.key !== key) {
      return {
        outcome: "refused",
        reason: "changed",
        message: METHOD_AUTHOR_CHANGED_MESSAGE,
        reasons: [],
      };
    }
    if (checked.preview.reasons.length > 0) {
      return {
        outcome: "refused",
        reason: "invalid",
        message: METHOD_AUTHOR_INVALID_MESSAGE,
        reasons: checked.preview.reasons,
      };
    }
    return null;
  }

  private written(
    op: Op,
    methodEntityUid: number,
    checked: Checked,
  ): MethodAuthorResult {
    this.logger.log(
      `${op} '${checked.preview.name}' (method ${methodEntityUid}), checked`,
    );
    return {
      outcome: "written",
      op,
      methodEntityUid,
      name: checked.preview.name,
      warnings: checked.preview.warnings,
    };
  }

  /** Runs authoring writes one after another (the check, then the write). */
  private oneAtATime<T>(work: () => Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.catch(() => undefined);
    return run;
  }
}

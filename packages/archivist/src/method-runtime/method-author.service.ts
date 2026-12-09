import { Injectable, Logger } from "@nestjs/common";
import { MethodRegistry } from "./method-registry";
import { FactService } from "../fact/fact.service";
import { UIDService } from "../uid/uid.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { parseMethodDSL, extractInvokeTargets } from "./dsl";
import { NATIVE_READERS } from "./native/native-registry";
import {
  INSTANCE_METHOD_WIRING_REL_UID,
  STATIC_METHOD_WIRING_REL_UID,
} from "./method-definition.constants";
import type { ParamDef, MethodReturnEntry } from "@relica/websocket-contracts";

import { DeleteScope } from "@relica/websocket-contracts";
import { classifyDeleteAccess, DeleteDeniedError } from "../fact/delete-access";
import { Uid } from "@relica/types";
@Injectable()
export class MethodAuthorService {
  private readonly logger = new Logger(MethodAuthorService.name);

  constructor(
    private readonly registry: MethodRegistry,
    private readonly factService: FactService,
    private readonly uidService: UIDService,
    private readonly graphService: GraphServicePg,
  ) {}

  async defineMethod(
    name: string,
    kindUid: Uid,
    params: ParamDef[],
    dsl: string,
    returns?: MethodReturnEntry[],
    description?: string,
    isStatic?: boolean,
  ): Promise<{
    methodEntityUid: Uid;
    name: string;
    kindUid: Uid;
    warnings?: string[];
  }> {
    const warnings: string[] = [];

    const parsed = parseMethodDSL(dsl);

    const invokeTargets = extractInvokeTargets(parsed);
    for (const target of invokeTargets) {
      const found = await this.findMethodByName(target);
      if (!found) {
        warnings.push(
          `invoke target '${target}' not found as a registered method`,
        );
      }
    }

    const defKindUid = await this.registry.resolveMethodDefKindUid();
    const [methodEntityUid] = await this.uidService.reserveEntityUID(1);

    const fullDefinition = JSON.stringify({
      params,
      returns,
      dsl,
      description,
    });
    const wiringRelUid = isStatic
      ? STATIC_METHOD_WIRING_REL_UID
      : INSTANCE_METHOD_WIRING_REL_UID;

    const facts = [
      {
        lh_object_uid: methodEntityUid,
        lh_object_name: name,
        rel_type_uid: "1225",
        rh_object_uid: defKindUid,
        rh_object_name: "Relica method definition",
        full_definition: fullDefinition,
      },
      {
        lh_object_uid: kindUid,
        rel_type_uid: wiringRelUid,
        rh_object_uid: methodEntityUid,
        rh_object_name: name,
      },
    ];

    // Method definitions are global platform content, written unscoped
    // (#1102 left who may define methods to a follow-up).
    await this.factService.submitBinaryFacts(facts, null);

    this.logger.log(
      `Defined method '${name}' (entity ${methodEntityUid}) on kind ${kindUid}`,
    );

    return {
      methodEntityUid,
      name,
      kindUid,
      ...(warnings.length > 0 && { warnings }),
    };
  }

  /**
   * Author a NATIVE (TS-backed) method (#871). Same graph-data storage as
   * defineMethod (1225 classification + 2069/1727 wiring), but the
   * full_definition carries `{ native }` (the NATIVE_READERS key) instead of
   * `{ dsl }`, and there is no DSL to parse / invoke-target to validate. At
   * dispatch, MethodRuntimeService calls the registered reader; its returnMap
   * flows through the shared resolution layer (graph currency).
   */
  async defineNativeMethod(
    name: string,
    kindUid: Uid,
    params: ParamDef[],
    nativeName: string,
    returns?: MethodReturnEntry[],
    description?: string,
    isStatic?: boolean,
  ): Promise<{ methodEntityUid: Uid; name: string; kindUid: Uid }> {
    if (!NATIVE_READERS[nativeName]) {
      throw new Error(
        `Cannot define native method '${name}': no reader '${nativeName}' registered in NATIVE_READERS`,
      );
    }

    const defKindUid = await this.registry.resolveMethodDefKindUid();
    const [methodEntityUid] = await this.uidService.reserveEntityUID(1);

    const fullDefinition = JSON.stringify({
      params,
      returns,
      native: nativeName,
      description,
    });
    const wiringRelUid = isStatic
      ? STATIC_METHOD_WIRING_REL_UID
      : INSTANCE_METHOD_WIRING_REL_UID;

    const facts = [
      {
        lh_object_uid: methodEntityUid,
        lh_object_name: name,
        rel_type_uid: "1225",
        rh_object_uid: defKindUid,
        rh_object_name: "Relica method definition",
        full_definition: fullDefinition,
      },
      {
        lh_object_uid: kindUid,
        rel_type_uid: wiringRelUid,
        rh_object_uid: methodEntityUid,
        rh_object_name: name,
      },
    ];

    // Method definitions are global platform content, written unscoped
    // (#1102 left who may define methods to a follow-up).
    await this.factService.submitBinaryFacts(facts, null);

    this.logger.log(
      `Defined native method '${name}' (entity ${methodEntityUid}, reader '${nativeName}') on kind ${kindUid}`,
    );

    return { methodEntityUid, name, kindUid };
  }

  async updateDefinition(
    methodEntityUid: Uid,
    updates: {
      dsl?: string;
      params?: ParamDef[];
      returns?: MethodReturnEntry[];
      description?: string;
    },
  ): Promise<{ methodEntityUid: Uid; name: string; warnings?: string[] }> {
    const existing = await this.registry.lookupByEntityUid(methodEntityUid);
    if (!existing) {
      throw new Error(`Method entity ${methodEntityUid} not found`);
    }

    if (await this.registry.isSystemMethod(methodEntityUid)) {
      throw new Error("Cannot modify system method");
    }

    const warnings: string[] = [];

    if (updates.dsl !== undefined) {
      const parsed = parseMethodDSL(updates.dsl);
      const invokeTargets = extractInvokeTargets(parsed);
      for (const target of invokeTargets) {
        const found = await this.findMethodByName(target);
        if (!found) {
          warnings.push(
            `invoke target '${target}' not found as a registered method`,
          );
        }
      }
    }

    const currentFd =
      typeof existing.fullDefinition === "string"
        ? JSON.parse(existing.fullDefinition)
        : existing.fullDefinition;

    const merged = { ...currentFd };
    if (updates.dsl !== undefined) merged.dsl = updates.dsl;
    if (updates.params !== undefined) merged.params = updates.params;
    if (updates.returns !== undefined) merged.returns = updates.returns;
    if (updates.description !== undefined)
      merged.description = updates.description;

    // Internal: the handler checked the caller is an admin (#1326).
    await this.factService.upsertFact(
      existing.factUid,
      { full_definition: JSON.stringify(merged) },
      null,
    );

    this.logger.log(
      `Updated method '${existing.name}' (entity ${methodEntityUid})`,
    );

    return {
      methodEntityUid,
      name: existing.name,
      ...(warnings.length > 0 && { warnings }),
    };
  }

  /**
   * Remove a user method: its 1225 classification and 2069/1727 wiring facts.
   * `scope` is the caller's delete authority (#1045); `null` only for internal
   * callers. The removal is all-or-nothing: if the caller may not delete every
   * one of those facts, nothing is removed.
   */
  async removeDefinition(
    methodEntityUid: Uid,
    scope: DeleteScope | null,
  ): Promise<{ methodEntityUid: Uid; removed: boolean }> {
    const existing = await this.registry.lookupByEntityUid(methodEntityUid);
    if (!existing) {
      throw new Error(`Method entity ${methodEntityUid} not found`);
    }

    if (await this.registry.isSystemMethod(methodEntityUid)) {
      throw new Error("Cannot remove system method");
    }

    const rows = await this.graphService.execQuery(
      `SELECT fact_uid, collection_uid FROM facts
       WHERE (rel_type_uid = '1225' AND lh_object_uid = $1)
          OR (rel_type_uid IN ($2, $3) AND rh_object_uid = $1)`,
      [
        methodEntityUid,
        INSTANCE_METHOD_WIRING_REL_UID,
        STATIC_METHOD_WIRING_REL_UID,
      ] as any,
    );

    if (
      rows.some(
        (r: any) => classifyDeleteAccess(r.collection_uid, scope) !== "allowed",
      )
    ) {
      throw new DeleteDeniedError();
    }

    const factUids = rows.map((r: any) => Number(r.fact_uid));

    if (factUids.length > 0) {
      await this.factService.deleteFacts(factUids, scope);
    }

    this.logger.log(
      `Removed method '${existing.name}' (entity ${methodEntityUid}), deleted ${factUids.length} facts`,
    );

    return { methodEntityUid, removed: true };
  }

  private async findMethodByName(methodName: string): Promise<boolean> {
    const defKindUid = await this.registry.resolveMethodDefKindUid();

    const rows = await this.graphService.execQuery(
      `SELECT 1 FROM facts
       WHERE rel_type_uid = '1225'
         AND rh_object_uid = $1
         AND lh_object_name = $2
       LIMIT 1`,
      [defKindUid, methodName] as any,
    );

    return rows.length > 0;
  }
}

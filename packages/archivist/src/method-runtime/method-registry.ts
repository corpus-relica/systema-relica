import { Injectable, Logger } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import { MethodDefinition, MethodSide } from "./method-runtime.types";
import {
  METHOD_KIND_UID,
  INSTANCE_METHOD_WIRING_REL_UID,
  STATIC_METHOD_WIRING_REL_UID,
} from "./method-definition.constants";
import { byFactUid, byUid } from "../graph/uid-order";
import { Fact, Uid } from "@relica/types";

/** A row of `listAll`'s query: a method definition and one kind it is wired to. */
interface WiredMethodRow {
  entity_uid: Uid;
  method_name: string;
  full_definition: string;
  kind_uid: Uid;
  kind_name: string;
  wiring_rel: Uid;
}

/** The wiring relations that count for a side; both when none is given. */
export function wiringRelsFor(side?: MethodSide): Uid[] {
  if (side === "kind") return [STATIC_METHOD_WIRING_REL_UID];
  if (side === "individual") return [INSTANCE_METHOD_WIRING_REL_UID];
  return [INSTANCE_METHOD_WIRING_REL_UID, STATIC_METHOD_WIRING_REL_UID];
}

@Injectable()
export class MethodRegistry {
  private readonly logger = new Logger(MethodRegistry.name);
  private methodDefKindUid: Uid | null = null;

  constructor(private readonly graphService: GraphServicePg) {}

  async resolveMethodDefKindUid(): Promise<Uid> {
    if (this.methodDefKindUid !== null) return this.methodDefKindUid;

    // Found by NAME: entity rename refuses this kind until #1077
    // (EntityRetrievalService.renameRefusal mirrors this predicate).
    const rows = await this.graphService.execQuery<{ lh_object_uid: Uid }>(
      `SELECT lh_object_uid FROM facts
       WHERE rel_type_uid = '1146'
         AND rh_object_uid = $1
         AND lh_object_name = 'Relica method definition'
       LIMIT 1`,
      [METHOD_KIND_UID] as any,
    );

    if (rows.length === 0) {
      throw new Error(
        "Relica method definition kind not found in graph — methods not seeded?",
      );
    }

    this.methodDefKindUid = rows[0].lh_object_uid;
    this.logger.log(
      `Resolved Relica method definition kind UID: ${this.methodDefKindUid}`,
    );
    return this.methodDefKindUid;
  }

  /**
   * The method `methodName` mounted on `kindUid`. If two are (authoring
   * refuses that since #1327, but older data may have it), the lowest entity
   * UID wins, so every caller gets the same one. With a `side` (#1304), only
   * the wiring for that side counts: "kind" = 1727 (the kind itself),
   * "individual" = 2069 (its individuals). Without one, either does: that is
   * for checking a method is mounted, never for dispatch.
   */
  async lookup(
    kindUid: Uid,
    methodName: string,
    side?: MethodSide,
  ): Promise<MethodDefinition | undefined> {
    const defKindUid = await this.resolveMethodDefKindUid();

    const sql = `
      SELECT f_def.lh_object_uid, f_def.lh_object_name, f_def.full_definition
      FROM facts f_wiring
      JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
      WHERE f_wiring.rel_type_uid = ANY($1::text[])
        AND f_wiring.lh_object_uid = $2
        AND f_def.rel_type_uid = '1225'
        AND f_def.rh_object_uid = $3
        AND f_def.lh_object_name = $4
      ORDER BY ${byUid("f_def.lh_object_uid")}, ${byFactUid("f_wiring.fact_uid")}
      LIMIT 1
    `;

    const rows = await this.graphService.execQuery(sql, [
      wiringRelsFor(side),
      kindUid,
      defKindUid,
      methodName,
    ] as any);

    if (rows.length === 0) return undefined;

    return this.rowToDefinition(rows[0], kindUid);
  }

  /** The methods mounted on `kindUid`, for one side or (no `side`) both. */
  async listForKind(
    kindUid: Uid,
    side?: MethodSide,
  ): Promise<MethodDefinition[]> {
    const defKindUid = await this.resolveMethodDefKindUid();

    const sql = `
      SELECT f_def.lh_object_uid, f_def.lh_object_name, f_def.full_definition
      FROM facts f_wiring
      JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
      WHERE f_wiring.rel_type_uid = ANY($1::text[])
        AND f_wiring.lh_object_uid = $2
        AND f_def.rel_type_uid = '1225'
        AND f_def.rh_object_uid = $3
    `;

    const rows = await this.graphService.execQuery(sql, [
      wiringRelsFor(side),
      kindUid,
      defKindUid,
    ] as any);

    return rows
      .map((row: any) => this.rowToDefinition(row, kindUid))
      .filter(
        (d: MethodDefinition | undefined): d is MethodDefinition =>
          d !== undefined,
      );
  }

  async lookupByEntityUid(
    methodEntityUid: Uid,
  ): Promise<
    { factUid: Uid; name: string; fullDefinition: string } | undefined
  > {
    const defKindUid = await this.resolveMethodDefKindUid();

    const rows = await this.graphService.execQuery<
      Pick<Fact, "fact_uid" | "lh_object_name" | "full_definition">
    >(
      `SELECT fact_uid, lh_object_name, full_definition
       FROM facts
       WHERE rel_type_uid = '1225'
         AND lh_object_uid = $1
         AND rh_object_uid = $2
       LIMIT 1`,
      [methodEntityUid, defKindUid] as any,
    );

    if (rows.length === 0) return undefined;

    return {
      factUid: rows[0].fact_uid,
      name: rows[0].lh_object_name,
      fullDefinition: rows[0].full_definition,
    };
  }

  /**
   * Where a method is mounted (#1327): each 2069/1727 wiring of the method
   * entity, lowest fact UID first.
   */
  async mountsOf(methodEntityUid: Uid): Promise<
    Array<{
      kindUid: Uid;
      kindName: string;
      side: MethodSide;
      factUid: Uid;
    }>
  > {
    const rows = await this.graphService.execQuery(
      `SELECT fact_uid, lh_object_uid, lh_object_name, rel_type_uid
       FROM facts
       WHERE rel_type_uid IN ($1, $2) AND rh_object_uid = $3
       ORDER BY ${byFactUid()}`,
      [
        INSTANCE_METHOD_WIRING_REL_UID,
        STATIC_METHOD_WIRING_REL_UID,
        methodEntityUid,
      ] as any,
    );
    return rows.map((r: any) => ({
      kindUid: r.lh_object_uid,
      kindName: r.lh_object_name,
      side:
        r.rel_type_uid === STATIC_METHOD_WIRING_REL_UID
          ? ("kind" as const)
          : ("individual" as const),
      factUid: r.fact_uid,
    }));
  }

  async listAll(): Promise<
    Array<{
      entityUid: Uid;
      name: string;
      kindUid: Uid;
      kindName: string;
      wiringType: "instance" | "static";
      params: any[];
      returns?: any[];
      description?: string;
      dsl: string;
      isSystem: boolean;
    }>
  > {
    const defKindUid = await this.resolveMethodDefKindUid();

    const sql = `
      SELECT f_def.lh_object_uid AS entity_uid,
             f_def.lh_object_name AS method_name,
             f_def.full_definition,
             f_wiring.lh_object_uid AS kind_uid,
             f_wiring.lh_object_name AS kind_name,
             f_wiring.rel_type_uid AS wiring_rel
      FROM facts f_def
      JOIN facts f_wiring ON f_wiring.rh_object_uid = f_def.lh_object_uid
      WHERE f_def.rel_type_uid = '1225'
        AND f_def.rh_object_uid = $1
        AND f_wiring.rel_type_uid IN ($2, $3)
      ORDER BY f_def.lh_object_name
    `;

    const rows = await this.graphService.execQuery<WiredMethodRow>(sql, [
      defKindUid,
      INSTANCE_METHOD_WIRING_REL_UID,
      STATIC_METHOD_WIRING_REL_UID,
    ] as any);

    const results: Array<{
      entityUid: Uid;
      name: string;
      kindUid: Uid;
      kindName: string;
      wiringType: "instance" | "static";
      params: any[];
      returns?: any[];
      description?: string;
      dsl: string;
      isSystem: boolean;
    }> = [];

    for (const row of rows) {
      try {
        const raw =
          typeof row.full_definition === "string"
            ? JSON.parse(row.full_definition)
            : row.full_definition;

        results.push({
          entityUid: row.entity_uid,
          name: row.method_name,
          kindUid: row.kind_uid,
          kindName: row.kind_name,
          wiringType:
            row.wiring_rel === INSTANCE_METHOD_WIRING_REL_UID
              ? "instance"
              : "static",
          params: raw.params ?? [],
          returns: raw.returns,
          description: raw.description,
          dsl: raw.dsl ?? "",
          isSystem: raw.system === true,
        });
      } catch (err) {
        this.logger.warn(
          `Failed to parse full_definition for method entity ${row.entity_uid}: ${(err as Error).message}`,
        );
      }
    }

    return results;
  }

  async isSystemMethod(entityUid: Uid): Promise<boolean> {
    const existing = await this.lookupByEntityUid(entityUid);
    if (!existing) return false;

    try {
      const fd =
        typeof existing.fullDefinition === "string"
          ? JSON.parse(existing.fullDefinition)
          : existing.fullDefinition;
      return fd?.system === true;
    } catch {
      return false;
    }
  }

  private rowToDefinition(
    row: any,
    kindUid: Uid,
  ): MethodDefinition | undefined {
    try {
      const raw =
        typeof row.full_definition === "string"
          ? JSON.parse(row.full_definition)
          : row.full_definition;

      return {
        name: row.lh_object_name,
        kindUid,
        params: raw.params ?? [],
        description: raw.description,
        definition: raw.dsl ?? "",
        native: raw.native,
        returns: raw.returns,
        entityUid: row.lh_object_uid,
      };
    } catch (err) {
      this.logger.warn(
        `Failed to parse full_definition for method entity ${row.lh_object_uid}: ${(err as Error).message}`,
      );
      return undefined;
    }
  }
}

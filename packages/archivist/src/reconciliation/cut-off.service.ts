import { Injectable, Logger } from "@nestjs/common";
import {
  MAX_CUT_OFF_BREAKS,
  CUT_OFF_SAMPLE_SIZE,
  type CutOffBreak,
  type CutOffList,
  type CutOffThing,
  type DeleteScope,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import { classifyDeleteAccess } from "../fact/delete-access";
import { cutOffBreaksQuery } from "./cut-off.sql";
import { compareUids, Uid } from "@relica/types";

/** Like the dashboard sweeps: a slow list must not hold a connection long. */
export const CUT_OFF_SETTINGS = { statement_timeout: "30s" };

/** Breaks answered when the caller asks for no limit. */
export const DEFAULT_CUT_OFF_LIMIT = 50;

export const LOOP_WHY =
  "A loop: these kinds are each other's supertypes, with nothing above them. Delete one of the links, then attach the kind left without a supertype.";
export const ADMIN_WHY =
  "Only an admin can attach it: the links to it are in a collection you can't write to.";
export const GLOBAL_WHY =
  "Only an admin can attach it: the links to it are global.";

interface BreakRow {
  uid: Uid;
  shape: "dead-end" | "loop";
  name: string | null;
  collection_uid: Uid | null;
  collection_name: string | null;
  visible: boolean;
  kinds: number;
  values: number;
  individuals: number;
  hidden_below: number;
  members: CutOffThing[];
  sample: CutOffThing[];
}

const size = (b: CutOffBreak) =>
  b.below.kinds + b.below.values + b.below.individuals + b.hiddenBelow;

/**
 * Things cut off from "anything" (#1397), listed by break, for the people
 * who may re-attach them. Computed when asked, never on a timer (#1043's
 * rule): the dashboard asks only while its panel is open.
 */
@Injectable()
export class CutOffService {
  private readonly logger = new Logger(CutOffService.name);
  /** The clock; tests replace it. */
  now: () => Date = () => new Date();

  constructor(private readonly graphService: GraphServicePg) {}

  async list(scope: DeleteScope, limit?: number): Promise<CutOffList> {
    const started = Date.now();
    const rows = await this.graphService.execQuery<BreakRow>(
      cutOffBreaksQuery,
      [scope.visibleCollections],
      CUT_OFF_SETTINGS,
    );
    const visible = rows
      .filter((row) => row.visible)
      .map((row) => this.toBreak(row, scope))
      .sort((a, b) => size(b) - size(a) || compareUids(a.uid, b.uid));
    const max = Math.min(limit ?? DEFAULT_CUT_OFF_LIMIT, MAX_CUT_OFF_BREAKS);
    const ms = Date.now() - started;
    this.logger.debug(`Cut-off breaks: ${rows.length} in ${ms} ms`);
    return {
      breaks: visible.slice(0, max),
      total: visible.length,
      hidden: rows.length - visible.length,
      computedAt: this.now().toISOString(),
      ms,
    };
  }

  private toBreak(row: BreakRow, scope: DeleteScope): CutOffBreak {
    const collection =
      row.collection_uid == null
        ? null
        : { uid: row.collection_uid, name: row.collection_name };
    const writable =
      classifyDeleteAccess(collection?.uid ?? null, scope) === "allowed";
    const canAttach = row.shape === "dead-end" && writable;
    return {
      shape: row.shape,
      uid: row.uid,
      name: row.name,
      members: row.members,
      below: {
        kinds: row.kinds,
        values: row.values,
        individuals: row.individuals,
      },
      hiddenBelow: row.hidden_below,
      sample: row.sample.slice(0, CUT_OFF_SAMPLE_SIZE),
      collection,
      canAttach,
      why: canAttach
        ? null
        : row.shape === "loop"
          ? LOOP_WHY
          : collection
            ? ADMIN_WHY
            : GLOBAL_WHY,
    };
  }
}

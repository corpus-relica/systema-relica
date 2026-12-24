import { Injectable, Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";
import type {
  AttachFact,
  AttachPreview,
  AttachResult,
  CutOffCounts,
  DeleteScope,
  ReconcileAttachPayload,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import { FactService } from "../fact/fact.service";
import { CacheService } from "../cache/cache.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { classifyDeleteAccess } from "../fact/delete-access";
import { CreateDeniedError } from "../fact/create-access";
import { definitionProblem } from "../fact/definition-access";
import { splitDefinition } from "../fact/definition-split";
import {
  ANYTHING,
  belowQuery,
  groundingOf,
  type RunQuery,
} from "../fact/grounding";
import { checkKey } from "../stats/stats-checks.service";
import { sweepKey } from "../stats/stats-sweeps.service";
import { ADMIN_WHY, GLOBAL_WHY } from "./cut-off.service";
import { attachEndQuery, thingClassesQuery } from "./cut-off.sql";
import { Uid } from "@relica/types";

const SPECIALIZATION = "1146";
const CORRELATION = "4679";

type Attach = Omit<ReconcileAttachPayload, "callerScope">;

interface End {
  pointed: {
    name: string | null;
    collection_uid: Uid | null;
    collection_name: string | null;
  } | null;
  own_name: string | null;
  kind: boolean;
  has_supertype: boolean;
}

interface Judgement {
  preview: AttachPreview;
}

@Injectable()
export class AttachService {
  private readonly logger = new Logger(AttachService.name);
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly factService: FactService,
    private readonly cacheService: CacheService,
    private readonly gellishBase: GellishBaseService,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  private readonly run: RunQuery = (sql, params) =>
    this.graphService.execQuery(sql, params as any);

  /**
   * Answers the fact that would put a cut-off entity under a kind, what that
   * would fix, and why it would be refused. Writes nothing.
   * @throws CreateDeniedError if the caller can't see the entity or the kind
   */
  async preview(request: Attach, scope: DeleteScope): Promise<AttachPreview> {
    return (await this.judge(request, scope)).preview;
  }

  /**
   * Puts a cut-off entity under a kind, or answers why not. One at a time, each
   * judged on the graph as it is then.
   * @throws CreateDeniedError if the caller can't see the entity or the kind
   */
  attach(request: Attach, scope: DeleteScope): Promise<AttachResult> {
    const next = this.queue.then(() => this.attachNow(request, scope));
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Judges the attach on the graph as it is now, and writes it unless refused. */
  private async attachNow(
    request: Attach,
    scope: DeleteScope,
  ): Promise<AttachResult> {
    const { preview } = await this.judge(request, scope);
    if (preview.reasons.length) {
      return { outcome: "refused", reasons: preview.reasons };
    }
    const { facts } = await this.factService.submitBinaryFacts(
      [{ ...preview.fact, author: request.author }],
      scope,
      [preview.fact.lh_object_uid],
    );
    await this.forgetRootlessKinds();
    this.logger.log(
      `Attached ${preview.fact.lh_object_uid} under ${preview.fact.rh_object_uid} (fact ${facts[0].fact_uid})`,
    );
    return {
      outcome: "attached",
      factUid: facts[0].fact_uid,
      fact: preview.fact,
      fixes: preview.fixes,
      hiddenFixes: preview.hiddenFixes,
    };
  }

  /**
   * Drops the dashboard's stored results about entities cut off from
   * "anything".
   */
  private async forgetRootlessKinds() {
    try {
      await this.redis.del(
        checkKey("rootless-kinds"),
        sweepKey("rootless-kinds"),
      );
    } catch (error) {
      this.logger.warn(`Couldn't forget the rootless-kinds results: ${error}`);
    }
  }

  private async end(uid: Uid, visible: Uid[]): Promise<End> {
    const [row] = await this.run(attachEndQuery, [uid, visible]);
    return row as unknown as End;
  }

  /**
   * Answers what attaching a cut-off entity would write and fix, and every
   * reason it would be refused.
   * @throws CreateDeniedError when the caller can't see one of the two entities
   */
  private async judge(
    { breakUid, targetUid, definition }: Attach,
    scope: DeleteScope,
  ): Promise<Judgement> {
    const visible = scope.visibleCollections;
    const brk = await this.end(breakUid, visible);
    if (!brk.pointed) throw new CreateDeniedError();
    const self = breakUid === targetUid;
    const target = self
      ? { ...brk, own_name: brk.pointed.name ?? brk.own_name, kind: true }
      : targetUid === ANYTHING
        ? {
            pointed: null,
            own_name: "anything",
            kind: true,
            has_supertype: false,
          }
        : await this.end(targetUid, visible);
    if (!target.own_name) throw new CreateDeniedError();

    const breakName = brk.pointed.name ?? brk.own_name ?? `thing ${breakUid}`;
    const targetName = target.own_name;
    const b = `"${breakName}"`;
    const t = `"${targetName}"`;
    const reasons: string[] = [];

    const below: Uid[] = (
      await this.run(belowQuery, [[breakUid], [], [], [], []])
    ).map((row) => row.uid as Uid);
    const grounding = await groundingOf(this.run, below);
    const cut = below.filter((uid) => !grounding.get(uid)?.grounded);

    if (breakUid === targetUid)
      reasons.push(`${b} can't be its own supertype.`);
    if (brk.has_supertype) {
      reasons.push(
        `${b} already has a supertype: attach the thing at the top of its chain instead, or, for a loop, delete one of its links.`,
      );
    } else if (!cut.some((uid) => uid !== breakUid)) {
      reasons.push(`Nothing below ${b} is cut off from "anything".`);
    }

    if (!target.kind) {
      reasons.push(`${t} isn't a kind: pick a kind to put ${b} under.`);
    } else if (
      !self &&
      targetUid !== ANYTHING &&
      !(await groundingOf(this.run, [targetUid])).get(targetUid)?.lineage
    ) {
      reasons.push(`${t} is cut off from "anything" itself.`);
    }
    if (!self && below.includes(targetUid)) {
      reasons.push(`${t} is below ${b}: that would make a loop.`);
    }

    const classes = await this.classesOf(
      cut.filter((uid) => uid !== breakUid),
      visible,
    );
    const category = String(
      await this.gellishBase._getCategoryInternal(targetUid),
    );
    if (classes.some((thing) => thing.class === "individual")) {
      if (category === "role") {
        reasons.push(
          `${t} is a role, and nothing can be classified as a role, but individuals hang below ${b}.`,
        );
      } else if (
        category === "relation" &&
        !(await this.underCorrelation(targetUid))
      ) {
        reasons.push(
          `${t} is a relation, and individuals hang below ${b}: of the relations, only kinds of correlation have individuals.`,
        );
      }
    }

    const collection = brk.pointed.collection_uid
      ? brk.pointed.collection_uid
      : null;
    if (classifyDeleteAccess(collection, scope) !== "allowed") {
      reasons.push(collection ? ADMIN_WHY : GLOBAL_WHY);
    }

    const fixes: CutOffCounts = { kinds: 0, values: 0, individuals: 0 };
    let hiddenFixes = 0;
    if (cut.includes(breakUid)) fixes.kinds += 1;
    for (const thing of classes) {
      if (!thing.visible) hiddenFixes += 1;
      else if (thing.class === "kind") fixes.kinds += 1;
      else if (thing.class === "value") fixes.values += 1;
      else fixes.individuals += 1;
    }

    const clause = definition?.trim() ?? "";
    const fact: AttachFact = {
      lh_object_uid: breakUid,
      lh_object_name: breakName,
      rel_type_uid: SPECIALIZATION,
      rel_type_name: "is a specialization of",
      rh_object_uid: targetUid,
      rh_object_name: targetName,
      collection_uid: collection,
      collection_name: collection ? brk.pointed.collection_name : null,
      ...(clause
        ? splitDefinition(clause, targetName)
        : { partial_definition: "", full_definition: "" }),
    };
    const refused = self
      ? null
      : await definitionProblem(this.run, [fact], scope, {
          introduced: [breakUid],
        });
    if (refused) {
      const reason =
        refused.problem.rule === "authority" ? ADMIN_WHY : refused.reason;
      if (!reasons.some((given) => given === reason || given === GLOBAL_WHY)) {
        reasons.push(reason);
      }
    }
    return {
      preview: { fact, fixes, hiddenFixes, category, reasons },
    };
  }

  private async classesOf(uids: Uid[], visible: Uid[]) {
    if (!uids.length) return [];
    const rows = await this.run(thingClassesQuery, [uids, visible]);
    return rows.map((row) => ({
      uid: row.uid,
      class: String(row.class),
      visible: Boolean(row.visible),
    }));
  }

  private async underCorrelation(uid: Uid) {
    if (uid === CORRELATION) return true;
    const lineage = await this.cacheService.lineageOf(uid);
    return (lineage ?? []).includes(CORRELATION);
  }
}

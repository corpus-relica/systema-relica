import { Injectable, Optional } from "@nestjs/common";
import {
  allFactsInvolvingEntity,
  deleteEntityQuery,
} from "../graph/queries.pg";
import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService, taxonomyLhUids } from "../cache/cache.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { DeleteScope } from "@relica/websocket-contracts";
import { classifyDeleteAccess, DeleteDeniedError } from "../fact/delete-access";
import { libraryDenial } from "../fact/library";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { QUALIFICATION_UID } from "../fact/value-in-use";
import {
  assertNoneCutOff,
  definingRelations,
  LastDefinitionError,
  staysDefinedQuery,
  TouchedFact,
} from "../fact/grounding";
import {
  CascadeFact,
  deleteFactsByUidQuery,
  factsMentioningAnyQuery,
  LOCATION_IN_TIME_UID,
  timeCascade,
} from "./time-cascade";

/** A fact an entity delete would take, as the unscoped enumeration answers it. */
type InvolvedFact = TouchedFact &
  CascadeFact & {
    lh_object_name: string;
  };

@Injectable()
export class ConceptService {
  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
    // Optional so specs that build the service without it keep working;
    // CoreModule always provides it.
    @Optional() private readonly deletionEvents?: DeletionEventBus,
  ) {}

  /**
   * Refuse, before anything is deleted, unless the caller may delete every
   * fact the entity delete would remove (#1045). The enumeration is
   * deliberately unscoped (1146 facts and hidden collections included) and
   * never leaves this service; any unseen or unwritable fact gets the one
   * generic denial (#898).
   */
  private async assertEntityDeletable(uid: number, scope: DeleteScope) {
    const facts = await this.graphService.execQuery(allFactsInvolvingEntity, [
      uid,
      null,
    ]);
    const access = facts.map((fact) =>
      classifyDeleteAccess(fact.collection_uid, scope),
    );
    // A hidden fact keeps the denial opaque, whatever else is in the way.
    if (access.includes("unseen")) throw new DeleteDeniedError();
    const denied = facts.find((_, i) => access[i] === "forbidden");
    if (denied) {
      throw (
        libraryDenial(denied, scope, `Fact ${denied.fact_uid}`) ??
        new DeleteDeniedError()
      );
    }
  }

  /**
   * Whether deleting `uid` would take only facts that `byUid` takes part in,
   * or `uid`'s own 1726 links, all of which the caller may delete (#1315):
   * `removeAspect` deletes the aspect's number only then. Built on the same
   * unscoped enumeration as `assertEntityDeletable` and answers a boolean
   * only, so a fact the caller can't see means "no" and is never revealed.
   */
  async onlyUsedBy(uid: number, byUid: number, scope: DeleteScope) {
    const facts = await this.graphService.execQuery(allFactsInvolvingEntity, [
      uid,
      null,
    ]);
    return facts.every((fact) => {
      const lh = Number(fact.lh_object_uid);
      const ownQualification =
        lh === uid && Number(fact.rel_type_uid) === QUALIFICATION_UID;
      const byOther = lh === byUid || Number(fact.rh_object_uid) === byUid;
      return (
        (ownQualification || byOther) &&
        classifyDeleteAccess(fact.collection_uid, scope) === "allowed"
      );
    });
  }

  /**
   * Refuse, before anything is deleted, if deleting `uids` (with every fact
   * they take part in) would leave another thing without a defining fact
   * while other facts still mention it (#810): deleting the kind "gizmo"
   * takes "mini-gizmo is a specialization of gizmo" and "my gizmo is
   * classified as a gizmo" with it. A thing that only those facts mention
   * goes with them. Counted across all collections, like the facts deleted;
   * the refusal names things the caller saw on facts they may delete
   * (assertEntityDeletable runs first), never what else mentions them.
   */
  private async assertLeavesOthersDefined(
    uids: number[],
    facts: InvolvedFact[],
  ) {
    const going = new Set(uids.map(Number));
    const defining = await definingRelations(this.cacheService);
    const others = new Map<number, string>();
    for (const fact of facts) {
      const lh = Number(fact.lh_object_uid);
      if (going.has(lh) || !defining.includes(Number(fact.rel_type_uid))) {
        continue;
      }
      others.set(lh, fact.lh_object_name);
    }
    if (!others.size) return;

    const deleted = [...new Set(facts.map((fact) => Number(fact.fact_uid)))];
    const orphaned: string[] = [];
    for (const [uid, name] of others) {
      const [state] = await this.graphService.execQuery(staysDefinedQuery, [
        uid,
        defining,
        deleted,
      ]);
      if (state && !state.defined && state.mentioned) orphaned.push(name);
    }
    if (!orphaned.length) return;

    const listed = orphaned.slice(0, 3).map((name) => `"${name}"`);
    const more = orphaned.length - listed.length;
    throw new LastDefinitionError(
      `Deleting this would leave ${listed.join(", ")}${
        more ? ` and ${more} more` : ""
      } without a supertype or classification. Give ${
        orphaned.length === 1 ? "it" : "them"
      } a new one first, or delete ${orphaned.length === 1 ? "it" : "them"} too.`,
    );
  }

  /** Every fact the entities take part in, unscoped and internal only. */
  private async factsInvolving(uids: number[]): Promise<InvolvedFact[]> {
    return (
      await Promise.all(
        [...new Set(uids.map(Number))].map((uid) =>
          this.graphService.execQuery(allFactsInvolvingEntity, [uid, null]),
        ),
      )
    ).flat();
  }

  /**
   * Refuse, before anything is deleted, if deleting `uids` would cut another
   * thing off from the root (#1073): deleting "collected" takes "leaf is a
   * specialization of collected" with it, and leaf (with what is below it)
   * may then reach "anything" no other way. The deleted things themselves
   * don't count. A cut-off thing the caller can't see gets the one generic
   * denial (#898).
   */
  private async assertCutsNothingOff(
    uids: number[],
    facts: InvolvedFact[],
    scope: DeleteScope | null,
  ) {
    const going = new Set(uids.map(Number));
    await assertNoneCutOff(
      (sql, params) => this.graphService.execQuery(sql, params),
      facts.filter((fact) => !going.has(Number(fact.lh_object_uid))),
      {
        removing: [...new Set(facts.map((fact) => Number(fact.fact_uid)))],
        adding: [],
      },
      scope,
      () => new DeleteDeniedError(),
    );
  }

  /** 4800 "location in time" and its subtypes (4871, 4872, 1785 …). */
  private async timeRelations(): Promise<number[]> {
    return [
      LOCATION_IN_TIME_UID,
      ...(await this.cacheService.allDescendantsOf(LOCATION_IN_TIME_UID)).map(
        Number,
      ),
    ];
  }

  /**
   * Delete an entity and every fact it takes part in. `scope` is the caller's
   * delete authority; `null` only for internal callers not acting for a user.
   * Refused if it would leave another thing undefined (#810) or cut it off
   * from the root (#1073).
   * The thing's period, the period's points and their time values go too,
   * when nothing else uses them and the caller may delete them (#1392).
   * Its subtypes lose it as a parent, so they are reconciled with it (#1047).
   * The deletion is announced as the entity's, facts included (#1050); its
   * facts get no fact-deletion event of their own.
   */
  async deleteEntity(uid, scope: DeleteScope | null) {
    const deletedFacts = await this.deleteAll([uid], scope);
    return { result: "success", uid: uid, deletedFacts };
  }

  /**
   * Delete several entities. Every entity is checked before any is deleted,
   * so one denial (or one thing the batch would leave undefined, #810, or cut
   * off from the root, #1073) leaves the whole batch untouched, and the batch
   * is deleted in one transaction. A period two of them share goes when both
   * go (#1392).
   */
  async deleteEntities(uids: number[], scope: DeleteScope | null) {
    const deletedFacts = await this.deleteAll(uids, scope);
    return uids.map((uid) => ({
      result: "success",
      uid,
      deletedFacts: deletedFacts.filter(
        (fact) =>
          Number(fact.lh_object_uid) === Number(uid) ||
          Number(fact.rh_object_uid) === Number(uid),
      ),
    }));
  }

  /**
   * Check, then delete `uids` with what they take along from their place in
   * time, all or nothing (it joins an enclosing transaction, e.g. a method
   * run's). The caches and the announcement follow the commit (#1044): after
   * it when the delete has its own transaction, deferred to it otherwise.
   */
  private async deleteAll(uids: number[], scope: DeleteScope | null) {
    const { going, deletedFacts } = await this.graphService.runCommitted(
      async () => {
        if (scope !== null) {
          for (const uid of uids) await this.assertEntityDeletable(uid, scope);
        }
        const facts = await this.factsInvolving(uids);
        const along = await timeCascade(
          uids.map(Number),
          facts,
          await this.timeRelations(),
          (candidates) =>
            this.graphService.execQuery(factsMentioningAnyQuery, [candidates]),
          scope,
        );
        const going = [...uids.map(Number), ...along.uids];
        const involved = [...facts, ...along.facts];
        await this.assertLeavesOthersDefined(going, involved);
        await this.assertCutsNothingOff(going, involved, scope);

        const deletedFacts = [];
        for (const uid of uids) {
          deletedFacts.push(
            ...(await this.graphService.execWriteQuery(deleteEntityQuery, [
              uid,
            ])),
          );
        }
        if (along.facts.length) {
          deletedFacts.push(
            ...(await this.graphService.execWriteQuery(deleteFactsByUidQuery, [
              along.facts.map((fact) => fact.fact_uid),
            ])),
          );
        }
        return { going, deletedFacts };
      },
    );

    await this.cacheService.reconcile([
      ...going,
      ...taxonomyLhUids(deletedFacts),
    ]);
    this.deletionEvents?.entitiesDeleted(going, deletedFacts);
    return deletedFacts;
  }
}

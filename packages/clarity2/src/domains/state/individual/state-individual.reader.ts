import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualState } from "../../../types/semantic-models";
import {
  aspectRefsOf,
  otherRelations,
  readAspects,
  readTimedPeriod,
} from "../../one-step";
import type {
  NamedRef,
  StateAspect,
  StatePeriod,
  StateRef,
} from "@relica/types";

/** "being in state": thing > 5448 > state. */
const BEING_IN_STATE = 5448;
/** "occurrence during period": state > 4872 > period (exact: 5078/5080/5082 are under it). */
const DURING_PERIOD = 4872;
/** "change of a state": earlier > 1199 > later ("is changed into" is its phrase too). */
const CHANGE_OF_STATE = 1199;
/** "cause of begin of state" / "cause of end of state": cause > 4671 / 4672 > state. */
const CAUSE_OF_BEGIN = 4671;
const CAUSE_OF_END = 4672;

/** The rows of one relation, exactly, lowest fact UID first. */
function rowsOf(facts: any[], rel: number): any[] {
  return facts
    .filter((f) => Number(f.rel_type_uid) === rel)
    .sort((a, b) => Number(a.fact_uid) - Number(b.fact_uid));
}

const lhRef = (fact: any): NamedRef => ({
  uid: Number(fact.lh_object_uid),
  name: fact.lh_object_name ?? "",
});

const rhRef = (fact: any): NamedRef => ({
  uid: Number(fact.rh_object_uid),
  name: fact.rh_object_name ?? "",
});

/** The things in this state (thing > 5448 > state), each once. */
export function stateOf(uid: number, facts: any[]): NamedRef[] {
  const things = new Map<number, NamedRef>();
  for (const fact of rowsOf(facts, BEING_IN_STATE)) {
    if (Number(fact.rh_object_uid) !== uid) continue;
    const thing = lhRef(fact);
    if (!things.has(thing.uid)) things.set(thing.uid, thing);
  }
  return Array.from(things.values());
}

/** The state's period (state > 4872 > period); the first if there are several. */
export function periodRefOf(uid: number, facts: any[]): NamedRef | null {
  const fact = rowsOf(facts, DURING_PERIOD).find(
    (f) => Number(f.lh_object_uid) === uid,
  );
  return fact ? rhRef(fact) : null;
}

/** The state it changed from (earlier > 1199 > state). */
export function previousStateOf(uid: number, facts: any[]): NamedRef | null {
  const fact = rowsOf(facts, CHANGE_OF_STATE).find(
    (f) => Number(f.rh_object_uid) === uid,
  );
  return fact ? lhRef(fact) : null;
}

/** The state it changed into (state > 1199 > later). */
export function nextStateOf(uid: number, facts: any[]): NamedRef | null {
  const fact = rowsOf(facts, CHANGE_OF_STATE).find(
    (f) => Number(f.lh_object_uid) === uid,
  );
  return fact ? rhRef(fact) : null;
}

/** What began (4671) or ended (4672) the state: cause > rel > state. */
export function causeOf(
  uid: number,
  facts: any[],
  rel: typeof CAUSE_OF_BEGIN | typeof CAUSE_OF_END,
): NamedRef | null {
  const fact = rowsOf(facts, rel).find((f) => Number(f.rh_object_uid) === uid);
  return fact ? lhRef(fact) : null;
}

// The aspect reading is shared with occurrences and physical objects (#1230).
export { aspectRefsOf, possessedAspect as stateAspect } from "../../one-step";

@Injectable()
export class StateIndividualReader {
  private readonly logger = new Logger(StateIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly archivistService: ArchivistService,
    private readonly periodInTimeReader: PeriodInTimeReader,
  ) {}

  async retrieveIndividualStateModel(
    uid: number,
    visibleCollections: number[] = [],
  ): Promise<IndividualState> {
    try {
      this.logger.debug(`Retrieving individual state model for UID: ${uid}`);

      const baseModel =
        await this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        );
      const facts = await this.archivistService.getAllRelatedFacts(
        uid,
        visibleCollections,
      );

      const [period, previousState, nextState, aspects] = await Promise.all([
        this.period(periodRefOf(uid, facts), visibleCollections),
        this.withPeriod(previousStateOf(uid, facts), visibleCollections),
        this.withPeriod(nextStateOf(uid, facts), visibleCollections),
        this.aspects(aspectRefsOf(uid, facts), visibleCollections),
      ]);

      return {
        ...baseModel,
        category: "state",
        state_of: stateOf(uid, facts),
        period,
        previous_state: previousState,
        next_state: nextState,
        began_by: causeOf(uid, facts, CAUSE_OF_BEGIN),
        ended_by: causeOf(uid, facts, CAUSE_OF_END),
        aspects,
        other_relations: otherRelations(uid, facts, [
          { rels: BEING_IN_STATE, selfOn: "rh" },
          { rels: DURING_PERIOD, selfOn: "lh" },
          { rels: CHANGE_OF_STATE, selfOn: "both" },
          { rels: [CAUSE_OF_BEGIN, CAUSE_OF_END], selfOn: "rh" },
          { rels: 1727, selfOn: "lh" },
        ]),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual state model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /** The period's start and end, in ms; null while it has none. */
  private period(
    ref: NamedRef | null,
    visibleCollections: number[],
  ): Promise<StatePeriod | null> {
    return readTimedPeriod(this.periodInTimeReader, ref, visibleCollections);
  }

  /** Each aspect's kind and value, from the aspect's own facts. */
  private aspects(
    refs: NamedRef[],
    visibleCollections: number[],
  ): Promise<StateAspect[]> {
    return readAspects(this.archivistService, refs, visibleCollections);
  }

  /** Another state with its period (state > 4872 > period). */
  private async withPeriod(
    ref: NamedRef | null,
    visibleCollections: number[],
  ): Promise<StateRef | null> {
    if (!ref) return null;
    const facts = await this.archivistService.getRelatedFacts(
      ref.uid,
      DURING_PERIOD,
      visibleCollections,
    );
    return {
      ...ref,
      period: await this.period(
        periodRefOf(ref.uid, facts),
        visibleCollections,
      ),
    };
  }
}

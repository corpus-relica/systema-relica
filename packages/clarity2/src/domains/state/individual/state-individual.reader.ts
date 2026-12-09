import { Injectable, Logger } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualState } from "../../../types/semantic-models";
import {
  ASPECT_VALUE_RELATIONS,
  type ReadingsBook,
  asStoredBook,
  aspectRefsOf,
  firstRelatedAs,
  loadReadings,
  otherRelations,
  readAspects,
  readTimedPeriod,
  relatedAs,
  relationsIn,
} from "../../one-step";
import type {
  NamedRef,
  StateAspect,
  StatePeriod,
  StateRef,
} from "@relica/types";
import { Uid } from "@relica/types";

/** "being in state": the thing (role 1) is in the state (role 2). */
const BEING_IN_STATE = "5448";
/** "occurrence during period": the state (role 1) during a period (exact: 5078/5080/5082 are under it). */
const DURING_PERIOD = "4872";
/** "change of a state": the earlier state (role 1) and the later one (role 2). */
const CHANGE_OF_STATE = "1199";
/** "cause of begin / end of state": the cause (role 1) and the state (role 2). */
const CAUSE_OF_BEGIN = "4671";
const CAUSE_OF_END = "4672";

/*
 * The state's facts are read by the role it plays in each (#1248); the
 * book defaults to reading them as stored.
 */

/** The things in this state (5448 with the state as role 2), each once. */
export function stateOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef[] {
  return relatedAs(uid, facts, BEING_IN_STATE, 2, book);
}

/** The state's period (4872, the state as role 1); the first if there are several. */
export function periodRefOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef | null {
  return firstRelatedAs(uid, facts, DURING_PERIOD, 1, book);
}

/** The state it changed from (1199, the state as role 2). */
export function previousStateOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef | null {
  return firstRelatedAs(uid, facts, CHANGE_OF_STATE, 2, book);
}

/** The state it changed into (1199, the state as role 1). */
export function nextStateOf(
  uid: Uid,
  facts: any[],
  book: ReadingsBook = asStoredBook(),
): NamedRef | null {
  return firstRelatedAs(uid, facts, CHANGE_OF_STATE, 1, book);
}

/** What began (4671) or ended (4672) the state: the state as role 2. */
export function causeOf(
  uid: Uid,
  facts: any[],
  rel: typeof CAUSE_OF_BEGIN | typeof CAUSE_OF_END,
  book: ReadingsBook = asStoredBook(),
): NamedRef | null {
  return firstRelatedAs(uid, facts, rel, 2, book);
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
    uid: Uid,
    visibleCollections: Uid[] = [],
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

      // Which role it plays in each fact (#1248); 4872 is read on the
      // states before and after it too.
      const book = await loadReadings(
        this.archivistService,
        [
          ...relationsIn(facts, [
            BEING_IN_STATE,
            CHANGE_OF_STATE,
            CAUSE_OF_BEGIN,
            CAUSE_OF_END,
            "1727",
          ]),
          DURING_PERIOD,
          ...ASPECT_VALUE_RELATIONS,
        ],
        visibleCollections,
      );

      const [period, previousState, nextState, aspects] = await Promise.all([
        this.period(periodRefOf(uid, facts, book), visibleCollections),
        this.withPeriod(
          previousStateOf(uid, facts, book),
          book,
          visibleCollections,
        ),
        this.withPeriod(
          nextStateOf(uid, facts, book),
          book,
          visibleCollections,
        ),
        this.aspects(aspectRefsOf(uid, facts, book), book, visibleCollections),
      ]);

      return {
        ...baseModel,
        category: "state",
        state_of: stateOf(uid, facts, book),
        period,
        previous_state: previousState,
        next_state: nextState,
        began_by: causeOf(uid, facts, CAUSE_OF_BEGIN, book),
        ended_by: causeOf(uid, facts, CAUSE_OF_END, book),
        aspects,
        other_relations: otherRelations(
          uid,
          facts,
          [
            { rels: [BEING_IN_STATE, CAUSE_OF_BEGIN, CAUSE_OF_END], plays: 2 },
            { rels: [DURING_PERIOD, "1727"], plays: 1 },
            { rels: CHANGE_OF_STATE, plays: "either" },
          ],
          new Set(),
          book,
        ),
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
    visibleCollections: Uid[],
  ): Promise<StatePeriod | null> {
    return readTimedPeriod(this.periodInTimeReader, ref, visibleCollections);
  }

  /** Each aspect's kind and value, from the aspect's own facts. */
  private aspects(
    refs: NamedRef[],
    book: ReadingsBook,
    visibleCollections: Uid[],
  ): Promise<StateAspect[]> {
    return readAspects(this.archivistService, refs, visibleCollections, book);
  }

  /** Another state with its period (4872), from its facts on both sides. */
  private async withPeriod(
    ref: NamedRef | null,
    book: ReadingsBook,
    visibleCollections: Uid[],
  ): Promise<StateRef | null> {
    if (!ref) return null;
    const facts = await this.archivistService.getAllRelatedFacts(
      ref.uid,
      visibleCollections,
    );
    return {
      ...ref,
      period: await this.period(
        periodRefOf(ref.uid, facts, book),
        visibleCollections,
      ),
    };
  }
}

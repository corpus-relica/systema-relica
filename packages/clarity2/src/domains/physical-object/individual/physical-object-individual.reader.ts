import { Injectable, Logger, Inject } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualPhysicalObject } from "../shared/physical-object.types";
import { aboutRelations } from "../../information/individual/information-individual.reader";
import {
  ASPECT_VALUE_RELATIONS,
  type ReadingsBook,
  aspectRefsOf,
  factsPlaying,
  firstRelatedAs,
  loadReadings,
  otherEnd,
  otherRelations,
  phraseAs,
  readAspects,
  readTimedPeriod,
  relatedAs,
  relationsIn,
} from "../../one-step";
import type { CurrentState, NamedRef, RelatedRef } from "@relica/types";
import { Uid, compareUids } from "@relica/types";

/**
 * The relations a physical object's panel reads (#1229), each matched
 * exactly unless said otherwise, with the role the object plays in it
 * (#1248): its facts are read by role, whichever way they are stored.
 */
export const PHYSICAL_OBJECT_READ = {
  /** 1190: part (role 1) and whole (role 2). */
  PART_OF: "1190",
  /** The 4767 cone: occurrence (role 1) and what takes part (role 2). */
  INVOLVEMENT: "4767",
  /** 5083, in the cone but its own section: occurrence and place (role 2). */
  PLACE: "5083",
  /** 5448: the object (role 1) is in a state (role 2). */
  BEING_IN_STATE: "5448",
  /** 1199: earlier state (role 1), later state (role 2). */
  CHANGE_OF_STATE: "1199",
  /** 4872: state (role 1) during a period (role 2). */
  DURING: "4872",
  /**
   * 5138: place (role 1) and located (role 2), stored located first on
   * purpose (an orientation exception, `@relica/types`).
   */
  LOCATED_IN: "5138",
  /** 1487: either role. */
  CONNECTED: "1487",
  /** 4996: carrier (role 1) presents information (role 2). */
  PRESENTS: "4996",
  /** 1727: the object (role 1) has an aspect (role 2). */
  HAS_ASPECT: "1727",
} as const;

const P = PHYSICAL_OBJECT_READ;

/** How many parts the model lists; the rest are counted. */
export const PARTS_SHOWN = 25;

/** Each fact once, as the thing at its other end and how it reads from `uid`. */
const asRelatedRefs = (
  uid: Uid,
  facts: any[],
  book: ReadingsBook,
): RelatedRef[] => {
  const seen = new Set<Uid>();
  return facts
    .filter((f) => {
      const factUid = f.fact_uid;
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: f.rel_type_uid, name: phraseAs(uid, f, book) },
      thing: otherEnd(uid, f),
      factUid: f.fact_uid,
    }));
};

/**
 * What the object takes part in (#1229): the 4767 cone except 5083, with
 * the object as role 2, each fact once, the occurrence named and the
 * relation read from the object's end (5644 "is participant in").
 */
export function takesPartIn(
  uid: Uid,
  facts: any[],
  involvementCone: ReadonlySet<Uid>,
  book: ReadingsBook,
): RelatedRef[] {
  return asRelatedRefs(
    uid,
    factsPlaying(uid, facts, involvementCone, 2, book).filter(
      (f) => f.rel_type_uid !== P.PLACE,
    ),
    book,
  );
}

/**
 * The information about the object (#1229): the 1273 cone or 5586 with the
 * object as role 1, the thing it is about, read from its end ("is depicted
 * in", "is described in").
 */
export function describedIn(
  uid: Uid,
  facts: any[],
  aboutRels: ReadonlySet<Uid>,
  book: ReadingsBook,
): RelatedRef[] {
  return asRelatedRefs(uid, factsPlaying(uid, facts, aboutRels, 1, book), book);
}

/** Things related by 1487, the object playing either role, each once. */
export function connectedWith(
  uid: Uid,
  facts: any[],
  book: ReadingsBook,
): NamedRef[] {
  return relatedAs(uid, facts, P.CONNECTED, "either", book);
}

/**
 * Of one thing's states, the current ones (#1229): a state with no later
 * state (no state > 1199 > x), one per state kind (the latest start, then
 * the highest UID, if a kind has two).
 */
export function currentOnes(
  states: Array<{ state: NamedRef; ended: boolean; current: CurrentState }>,
): CurrentState[] {
  const byKind = new Map<Uid | null, CurrentState>();
  for (const { ended, current } of states) {
    if (ended) continue;
    const kind = current.kind?.uid ?? null;
    const held = byKind.get(kind);
    const later =
      !held ||
      (current.since_ms ?? -Infinity) > (held.since_ms ?? -Infinity) ||
      ((current.since_ms ?? -Infinity) === (held.since_ms ?? -Infinity) &&
        compareUids(current.state.uid, held.state.uid) > 0);
    if (later) byKind.set(kind, current);
  }
  return Array.from(byKind.values());
}

/**
 * Physical Object Individual Reader Service
 *
 * Handles retrieval operations for individual physical objects.
 * Individual physical objects are specific instances (e.g., "John's red car")
 * as opposed to kinds of physical objects (e.g., "car" as a type).
 */
@Injectable()
export class PhysicalObjectIndividualReader {
  private readonly logger = new Logger(PhysicalObjectIndividualReader.name);

  constructor(
    private readonly entityModelService: EntityBaseService,
    private readonly individualBaseService: IndividualBaseService,
    private readonly archivistService: ArchivistService,
    private readonly periodInTimeReader: PeriodInTimeReader,
    @Inject("ARCHIVIST_CLIENT")
    private readonly archivistClient: any, // ArchivistSocketClient type
  ) {}

  /**
   * Retrieve individual physical object model
   * Migrated from PhysicalObjectReader
   *
   * @param uid - The UID of the individual physical object
   * @returns Individual physical object model with all properties
   */
  async retrieveIndividualPhysicalObjectModel(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<IndividualPhysicalObject> {
    try {
      this.logger.debug(
        `Retrieving individual physical object model for UID: ${uid}`,
      );

      // One read of its facts, both sides, and the two cones it needs.
      const [baseModel, facts, involvementCone, aboutRels] = await Promise.all([
        this.entityModelService.retrieveIndividualEntityModel(
          uid,
          visibleCollections,
        ),
        this.archivistService.getAllRelatedFacts(uid, visibleCollections),
        this.archivistService.getConeUids(P.INVOLVEMENT, visibleCollections),
        aboutRelations(this.archivistService, visibleCollections),
      ]);

      // Which role the object plays in each fact (#1248); its states'
      // changes and periods are read with the same book.
      const book = await loadReadings(
        this.archivistService,
        [
          ...relationsIn(facts, involvementCone, aboutRels, [
            P.PART_OF,
            P.BEING_IN_STATE,
            P.LOCATED_IN,
            P.CONNECTED,
            P.PRESENTS,
            P.HAS_ASPECT,
          ]),
          P.CHANGE_OF_STATE,
          P.DURING,
          ...ASPECT_VALUE_RELATIONS,
        ],
        visibleCollections,
      );

      const involvements = takesPartIn(uid, facts, involvementCone, book);
      const states = relatedAs(uid, facts, P.BEING_IN_STATE, 1, book);
      const parts = relatedAs(uid, facts, P.PART_OF, 2, book);

      const [currentStates, aspects] = await Promise.all([
        this.currentStates(states, book, visibleCollections),
        readAspects(
          this.archivistService,
          aspectRefsOf(uid, facts, book),
          visibleCollections,
          book,
        ),
      ]);

      return {
        ...baseModel,
        category: "physical-object",
        part_of: relatedAs(uid, facts, P.PART_OF, 1, book),
        parts: parts.slice(0, PARTS_SHOWN),
        parts_total: parts.length,
        takes_part_in: involvements,
        current_states: currentStates,
        states_total: states.length,
        aspects,
        // the object is located (role 2) in a place (role 1)
        located_in: relatedAs(uid, facts, P.LOCATED_IN, 2, book),
        contains: relatedAs(uid, facts, P.LOCATED_IN, 1, book),
        connected_with: connectedWith(uid, facts, book),
        presents: relatedAs(uid, facts, P.PRESENTS, 1, book),
        described_in: describedIn(uid, facts, aboutRels, book),
        place_of: relatedAs(uid, facts, P.PLACE, 2, book),
        // The rest (#1228): what it takes part in is the cone's facts.
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [P.PART_OF, P.LOCATED_IN, P.CONNECTED],
              plays: "either",
            },
            {
              rels: [P.BEING_IN_STATE, P.HAS_ASPECT, P.PRESENTS],
              plays: 1,
            },
            { rels: aboutRels, plays: 1 },
            { rels: P.PLACE, plays: 2 },
          ],
          new Set(involvements.map((i) => i.factUid)),
          book,
        ),
      };
    } catch (error) {
      this.logger.error(
        `Failed to retrieve individual physical object model for UID: ${uid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * The thing's current states (#1229): for each of its states, whether a
   * later state follows it (1199 with the state as role 1), its kind, and
   * when its period (4872) started; each state's own facts, both sides.
   */
  private async currentStates(
    states: NamedRef[],
    book: ReadingsBook,
    visibleCollections: Uid[],
  ): Promise<CurrentState[]> {
    const read = await Promise.all(
      states.map(async (state) => {
        const [stateFacts, kinds] = await Promise.all([
          this.archivistService.getAllRelatedFacts(
            state.uid,
            visibleCollections,
          ),
          this.archivistService.getClassifierRefs(
            state.uid,
            visibleCollections,
          ),
        ]);
        const ended =
          factsPlaying(state.uid, stateFacts, P.CHANGE_OF_STATE, 1, book)
            .length > 0;
        let sinceMs: number | null = null;
        if (!ended) {
          const period = await readTimedPeriod(
            this.periodInTimeReader,
            firstRelatedAs(state.uid, stateFacts, P.DURING, 1, book),
            visibleCollections,
          );
          sinceMs = period?.start_ms ?? null;
        }
        return {
          state,
          ended,
          current: { state, kind: kinds[0] ?? null, since_ms: sinceMs },
        };
      }),
    );
    return currentOnes(read);
  }

  /**
   * List all individual physical objects of a specific kind
   *
   * @param kindUid - The UID of the kind of physical object
   * @param recursive - Whether to include subtypes
   * @returns Array of individual physical object models
   */
  async listIndividualPhysicalObjectsOfKind(
    kindUid: Uid,
    recursive: boolean = false,
    visibleCollections: Uid[] = [],
  ): Promise<IndividualPhysicalObject[]> {
    try {
      this.logger.debug(
        `Listing individual physical objects of kind: ${kindUid}`,
      );

      // Use archivistClient's getClassified method
      const individuals = recursive
        ? await this.archivistClient.getClassifiedRecursive(
            kindUid,
            visibleCollections,
          )
        : await this.archivistClient.getClassified(kindUid, visibleCollections);

      // Retrieve full models for each individual
      const physicalObjectModels = await Promise.all(
        individuals.map((ind: any) =>
          this.retrieveIndividualPhysicalObjectModel(
            // orientation-policy: 1225 (spine), the individual first.
            ind.lh_object_uid || ind.uid,
            visibleCollections,
          ),
        ),
      );

      return physicalObjectModels;
    } catch (error) {
      this.logger.error(
        `Failed to list individual physical objects of kind ${kindUid}`,
        error,
      );
      throw error;
    }
  }

  /**
   * Check if an entity is an individual physical object
   *
   * @param uid - The UID to check
   * @returns True if the entity is an individual physical object
   */
  async isIndividualPhysicalObject(
    uid: Uid,
    visibleCollections: Uid[] = [],
  ): Promise<boolean> {
    try {
      // First check if it's an individual
      const isIndividual = await this.individualBaseService.isIndividual(
        uid,
        visibleCollections,
      );
      if (!isIndividual) {
        return false;
      }

      // Then check if its kind is a physical object type
      const kind = await this.individualBaseService.retrieveIndividualKind(
        uid,
        visibleCollections,
      );
      if (!kind) {
        return false;
      }

      // Check if the kind has physical object (730004) as a supertype
      const supertypes = await this.archivistService.getSupertypes(
        kind.kindUid,
        visibleCollections,
      );

      // Check if any supertype is the physical object entity (730004)
      // orientation-policy: 1146/1225 (spine), the specific thing first.
      return supertypes.some((st: any) => st.rh_object_uid === "730004");
    } catch (error) {
      this.logger.error(
        `Failed to check if ${uid} is an individual physical object`,
        error,
      );
      throw error;
    }
  }

  /**
   * Create a new individual physical object
   *
   * @param name - Name of the individual physical object
   * @param kindUid - UID of the kind this individual belongs to
   * @param kindName - Name of the kind
   * @param description - Optional description
   * @param collectionUid - Optional collection UID
   * @returns Created individual physical object
   */
  async createIndividualPhysicalObject(
    name: string,
    kindUid: Uid,
    kindName: string,
    description?: string,
    collectionUid?: Uid,
  ): Promise<any> {
    try {
      // Use archivistClient's createIndividual method
      const result = await this.archivistClient.createIndividual({
        name,
        kindUid,
        kindName,
        description,
        collectionUid,
      });

      this.logger.debug(
        `Created individual physical object ${name} classified as ${kindName}`,
      );
      return result;
    } catch (error) {
      this.logger.error(
        `Failed to create individual physical object ${name}`,
        error,
      );
      throw error;
    }
  }
}

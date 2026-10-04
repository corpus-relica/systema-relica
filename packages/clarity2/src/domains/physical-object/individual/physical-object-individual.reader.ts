import { Injectable, Logger, Inject } from "@nestjs/common";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { IndividualPhysicalObject } from "../shared/physical-object.types";
import { backwardPhrase } from "../../forward-phrase";
import { aboutRelations } from "../../information/individual/information-individual.reader";
import {
  aspectRefsOf,
  firstRelated,
  otherRelations,
  readAspects,
  readTimedPeriod,
  related,
  rowsOf,
} from "../../one-step";
import type { CurrentState, NamedRef, RelatedRef } from "@relica/types";

/**
 * The relations a physical object's panel reads (#1229), each matched
 * exactly unless said otherwise; the object is first unless said otherwise.
 */
export const PHYSICAL_OBJECT_READ = {
  /** part > 1190 > whole: part first. */
  PART_OF: 1190,
  /** occurrence > R > object, R in this cone: what it takes part in. */
  INVOLVEMENT: 4767,
  /** occurrence > 5083 > place: in the cone, but its own section. */
  PLACE: 5083,
  /** object > 5448 > state. */
  BEING_IN_STATE: 5448,
  /** earlier state > 1199 > later state. */
  CHANGE_OF_STATE: 1199,
  /** state > 4872 > period. */
  DURING: 4872,
  /** located > 5138 > place: located first by convention (lore). */
  LOCATED_IN: 5138,
  /** 1487: either side. */
  CONNECTED: 1487,
  /** carrier > 4996 > information: carrier first. */
  PRESENTS: 4996,
  /** object > 1727 > aspect. */
  HAS_ASPECT: 1727,
} as const;

const P = PHYSICAL_OBJECT_READ;

/** How many parts the model lists; the rest are counted. */
export const PARTS_SHOWN = 25;

/**
 * What the object takes part in (#1229): occurrence > R > object, R in the
 * 4767 cone except 5083, each fact once, the occurrence named and R as
 * stored (the reader names R by its backward phrase).
 */
export function takesPartIn(
  uid: number,
  facts: any[],
  involvementCone: ReadonlySet<number>,
): RelatedRef[] {
  const seen = new Set<number>();
  return rowsOf(facts, involvementCone)
    .filter(
      (f) =>
        Number(f.rh_object_uid) === uid && Number(f.rel_type_uid) !== P.PLACE,
    )
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: f.rel_type_name ?? "" },
      thing: { uid: Number(f.lh_object_uid), name: f.lh_object_name ?? "" },
      factUid: Number(f.fact_uid),
    }));
}

/**
 * The information about the object (#1229): object > R > information, R in
 * the 1273 cone or 5586, with R's stored phrase ("is depicted in", "is
 * described in").
 */
export function describedIn(
  uid: number,
  facts: any[],
  aboutRels: ReadonlySet<number>,
): RelatedRef[] {
  const seen = new Set<number>();
  return rowsOf(facts, aboutRels)
    .filter((f) => Number(f.lh_object_uid) === uid)
    .filter((f) => {
      const factUid = Number(f.fact_uid);
      if (seen.has(factUid)) return false;
      seen.add(factUid);
      return true;
    })
    .map((f) => ({
      relation: { uid: Number(f.rel_type_uid), name: f.rel_type_name ?? "" },
      thing: { uid: Number(f.rh_object_uid), name: f.rh_object_name ?? "" },
      factUid: Number(f.fact_uid),
    }));
}

/** Things related by 1487 with the object on either side, each once. */
export function connectedWith(uid: number, facts: any[]): NamedRef[] {
  const things = new Map<number, NamedRef>();
  for (const ref of [
    ...related(uid, facts, P.CONNECTED, "lh"),
    ...related(uid, facts, P.CONNECTED, "rh"),
  ]) {
    if (!things.has(ref.uid)) things.set(ref.uid, ref);
  }
  return Array.from(things.values());
}

/**
 * Of one thing's states, the current ones (#1229): a state with no later
 * state (no state > 1199 > x), one per state kind (the latest start, then
 * the highest UID, if a kind has two).
 */
export function currentOnes(
  states: Array<{ state: NamedRef; ended: boolean; current: CurrentState }>,
): CurrentState[] {
  const byKind = new Map<number, CurrentState>();
  for (const { ended, current } of states) {
    if (ended) continue;
    const kind = current.kind?.uid ?? 0;
    const held = byKind.get(kind);
    const later =
      !held ||
      (current.since_ms ?? -Infinity) > (held.since_ms ?? -Infinity) ||
      ((current.since_ms ?? -Infinity) === (held.since_ms ?? -Infinity) &&
        current.state.uid > held.state.uid);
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
    uid: number,
    visibleCollections: number[] = [],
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

      const involvements = takesPartIn(uid, facts, involvementCone);
      const states = related(uid, facts, P.BEING_IN_STATE, "lh");
      const parts = related(uid, facts, P.PART_OF, "rh");

      const [takesPart, currentStates, aspects] = await Promise.all([
        this.withBackwardPhrases(involvements, visibleCollections),
        this.currentStates(states, visibleCollections),
        readAspects(
          this.archivistService,
          aspectRefsOf(uid, facts),
          visibleCollections,
        ),
      ]);

      return {
        ...baseModel,
        category: "physical-object",
        part_of: related(uid, facts, P.PART_OF, "lh"),
        parts: parts.slice(0, PARTS_SHOWN),
        parts_total: parts.length,
        takes_part_in: takesPart,
        current_states: currentStates,
        states_total: states.length,
        possessed_aspects: aspects,
        located_in: related(uid, facts, P.LOCATED_IN, "lh"),
        contains: related(uid, facts, P.LOCATED_IN, "rh"),
        connected_with: connectedWith(uid, facts),
        presents: related(uid, facts, P.PRESENTS, "lh"),
        described_in: describedIn(uid, facts, aboutRels),
        place_of: related(uid, facts, P.PLACE, "rh"),
        // The rest (#1228): what it takes part in is the cone's facts.
        other_relations: otherRelations(
          uid,
          facts,
          [
            {
              rels: [P.PART_OF, P.LOCATED_IN, P.CONNECTED],
              selfOn: "both",
            },
            {
              rels: [P.BEING_IN_STATE, P.HAS_ASPECT, P.PRESENTS],
              selfOn: "lh",
            },
            { rels: aboutRels, selfOn: "lh" },
            { rels: P.PLACE, selfOn: "rh" },
          ],
          new Set(involvements.map((i) => i.factUid)),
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
   * Each involvement named by its relation's first backward phrase (5644
   * "is participant in"), else as stored; one lookup per relation.
   */
  private async withBackwardPhrases(
    involvements: RelatedRef[],
    visibleCollections: number[],
  ): Promise<RelatedRef[]> {
    const relations = new Map<number, string>();
    for (const i of involvements) {
      if (!relations.has(i.relation.uid)) {
        relations.set(i.relation.uid, i.relation.name);
      }
    }
    const phrases = new Map<number, string>(
      await Promise.all(
        [...relations].map(
          async ([rel, name]) =>
            [
              rel,
              await backwardPhrase(
                this.archivistService,
                rel,
                name,
                visibleCollections,
              ),
            ] as [number, string],
        ),
      ),
    );
    return involvements.map((i) => ({
      ...i,
      relation: { ...i.relation, name: phrases.get(i.relation.uid)! },
    }));
  }

  /**
   * The thing's current states (#1229): for each of its states, whether a
   * later state follows it (1199), its kind, and when its period started.
   */
  private async currentStates(
    states: NamedRef[],
    visibleCollections: number[],
  ): Promise<CurrentState[]> {
    const read = await Promise.all(
      states.map(async (state) => {
        const [changes, kinds] = await Promise.all([
          this.archivistService.getRelatedFacts(
            state.uid,
            P.CHANGE_OF_STATE,
            visibleCollections,
          ),
          this.archivistService.getClassifierRefs(
            state.uid,
            visibleCollections,
          ),
        ]);
        const ended = changes.some(
          (f: any) =>
            Number(f.rel_type_uid) === P.CHANGE_OF_STATE &&
            Number(f.lh_object_uid) === state.uid,
        );
        let sinceMs: number | null = null;
        if (!ended) {
          const periodFacts = await this.archivistService.getRelatedFacts(
            state.uid,
            P.DURING,
            visibleCollections,
          );
          const period = await readTimedPeriod(
            this.periodInTimeReader,
            firstRelated(state.uid, periodFacts, P.DURING, "lh"),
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
    kindUid: number,
    recursive: boolean = false,
    visibleCollections: number[] = [],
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
    uid: number,
    visibleCollections: number[] = [],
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
      return supertypes.some((st: any) => st.rh_object_uid === 730004);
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
    kindUid: number,
    kindName: string,
    description?: string,
    collectionUid?: number,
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

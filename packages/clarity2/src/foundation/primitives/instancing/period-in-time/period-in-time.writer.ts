import { Injectable, Logger } from "@nestjs/common";
import {
  Fact,
  ValidationResult,
  FactGenerationOptions,
  ValidationOptions,
  ModelType,
  TemporalType,
} from "../../../../types/fact-generation.types";
import { TEMPORAL_ENTITY_CONSTANTS } from "../../../../constants/temporal-entities.constants";

/**
 * Temporal Generation Service
 * Handles fact generation for point-in-time and period-in-time entities
 * Domain-specific fact generation for temporal models
 */
@Injectable()
export class PeriodInTimeWriter {
  private readonly logger = new Logger(PeriodInTimeWriter.name);

  constructor() {}

  canHandle(modelType: ModelType): boolean {
    return modelType === ModelType.TEMPORAL_ENTITY;
  }

  getSupportedTypes(): ModelType[] {
    return [ModelType.TEMPORAL_ENTITY];
  }

  /**
   * Validate temporal entity model
   */
  validateModel(model: any, options: ValidationOptions): ValidationResult {
    // Validation should be handled at the domain layer
    // Primitives focus on fact generation
    return {
      valid: true,
      errors: [],
      warnings: [],
      missingFields: [],
      suggestions: [],
    };
  }

  async generateFacts(
    model: any,
    options: FactGenerationOptions,
  ): Promise<Fact[]> {
    this.logger.debug("Generating temporal entity facts", {
      preview: options.preview,
      allowPartial: options.allowPartial,
    });

    const facts: Fact[] = [];
    const entityName = model.name || model.entityName || "Temporal Entity";
    // const temporalType = this.detectTemporalType(model);

    // Generate base fact template (based on frontend baseFact.ts)
    const createBaseFact = (): Partial<Fact> => {
      const date = new Date();
      const formattedDate = date.toISOString().slice(0, 10);

      return {
        language_uid: "910036",
        language: "English",
        fact_uid: null,
        approval_status: "proposed",
        effective_from: formattedDate,
        latest_update: formattedDate,
        author: "anonymous",
        reference: "Corpus Relica Generalis",
        collection_uid: model.meta.collection,
        collection_name: "marc's facts", //TODO: fix this, will require moving NameResolver to somewhere more accessible to foundation Module
      };
    };

    // if (temporalType === TemporalType.POINT) {
    //   // Point-in-time entity facts
    //   facts.push(
    //     ...this.generatePointInTimeFacts(model, entityName, createBaseFact),
    //   );
    // } else if (temporalType === TemporalType.PERIOD) {
    // Period-in-time entity facts
    facts.push(
      ...this.generatePeriodInTimeFacts(
        model,
        entityName,
        createBaseFact,
        options,
      ),
    );
    // }

    this.logger.debug(
      `Generated ${facts.length} temporal entity facts for PERIOD entity`,
    );
    return facts;
  }

  /**
   * Generate point-in-time facts
   * Extracted from ModellingService.generatePointInTimeFacts()
   */
  private generatePointInTimeFacts(
    model: any,
    entityName: string,
    createBaseFact: () => Partial<Fact>,
  ): Fact[] {
    const facts: Fact[] = [];
    const entityUID = model.uid;
    const timestamp = model.unix_time_ms;

    // Classification fact: [entity] is classified as [point in time]
    facts.push({
      ...createBaseFact(),
      lh_object_uid: entityUID,
      lh_object_name: entityName,
      rel_type_uid: TEMPORAL_ENTITY_CONSTANTS.IS_CLASSIFIED_AS,
      rel_type_name: "is classified as",
      rh_object_uid: TEMPORAL_ENTITY_CONSTANTS.POINT_IN_TIME_UID,
      rh_object_name: "point in time",
      partial_definition: `${entityName} is a point in time occurring at ${model.timestamp}`,
    });

    // Temporal value fact: [entity] has on scale as value [timestamp]
    if (timestamp) {
      facts.push({
        ...createBaseFact(),
        lh_object_uid: entityUID + 1,
        lh_object_name: timestamp,
        rel_type_uid: 1726,
        rel_type_name: "is a qualification of",
        rh_object_uid: 1000000348,
        rh_object_name: "time in milliseconds", // Hardcoded value for Unix time in milliseconds,
        partial_definition: `${timestamp} is a qualification of time in milliseconds`,
      });

      facts.push({
        ...createBaseFact(),
        lh_object_uid: entityUID,
        lh_object_name: entityName,
        rel_type_uid: TEMPORAL_ENTITY_CONSTANTS.HAS_ON_SCALE_AS_VALUE,
        rel_type_name: "has on scale as value",
        rh_object_uid: entityUID + 1,
        rh_object_name: timestamp,
        uom_uid: TEMPORAL_ENTITY_CONSTANTS.UNIX_TIME_MILLISECONDS,
        uom_name: "Unix time in milliseconds",
        partial_definition: `${entityName} occurs at the timestamp ${model.timestamp}`,
      });
    }

    return facts;
  }

  /**
   * Generate period-in-time facts
   * Extracted from ModellingService.generatePeriodInTimeFacts()
   */
  private generatePeriodInTimeFacts(
    model: any,
    entityName: string,
    createBaseFact: () => Partial<Fact>,
    options: FactGenerationOptions,
  ): Fact[] {
    const facts: Fact[] = [];
    const entityUID = model.uid; // Matches frontend hardcoded value
    const startDateTime = model.start_point;
    const endDateTime = model.end_point;

    // Classification fact: [entity] is classified as [period in time]
    facts.push({
      ...createBaseFact(),
      lh_object_uid: entityUID,
      lh_object_name: entityName,
      rel_type_uid: TEMPORAL_ENTITY_CONSTANTS.IS_CLASSIFIED_AS,
      rel_type_name: "is classified as",
      rh_object_uid: TEMPORAL_ENTITY_CONSTANTS.PERIOD_IN_TIME_UID,
      rh_object_name: "period in time",
      partial_definition: `${entityName} is a period in time from ${startDateTime?.toISOString?.() || startDateTime.timestamp} to ${endDateTime?.toISOString?.() || endDateTime.timestamp}`,
    });

    // Generate start point in time entity and facts
    if (startDateTime) {
      const startPointName = `${entityName} start point in time`;
      const startPointFacts = this.generatePointInTimeFacts(
        startDateTime,
        startPointName,
        createBaseFact,
      );
      // Adjust UIDs for start point entity
      startPointFacts.forEach((fact) => {
        if (fact.lh_object_uid === 1) fact.lh_object_uid = entityUID + 1;
        if (fact.rh_object_uid === 2) fact.rh_object_uid = entityUID + 2;
        // fact.lh_object_name = startPointName;
      });
      facts.push(...startPointFacts);

      // Start relationship: [period entity] starts at [start point entity]
      facts.push({
        ...createBaseFact(),
        lh_object_uid: entityUID,
        lh_object_name: entityName,
        rel_type_uid: TEMPORAL_ENTITY_CONSTANTS.BEGINS_AT,
        rel_type_name: "start point of period in time",
        rh_object_uid: startDateTime.uid,
        rh_object_name: startPointName,
        partial_definition: `${entityName} starts at ${startDateTime?.toISOString?.() || startDateTime}`,
      });
    }

    // Generate end point in time entity and facts
    if (endDateTime) {
      const endPointName = `${entityName} end point in time`;
      const endPointFacts = this.generatePointInTimeFacts(
        endDateTime,
        endPointName,
        createBaseFact,
      );
      // Adjust UIDs for end point entity
      endPointFacts.forEach((fact) => {
        if (fact.lh_object_uid === 1) fact.lh_object_uid = entityUID + 3;
        if (fact.rh_object_uid === 2) fact.rh_object_uid = entityUID + 4;
        // fact.lh_object_name = endPointName;
      });
      facts.push(...endPointFacts);

      // End relationship: [period entity] ends at [end point entity]
      facts.push({
        ...createBaseFact(),
        lh_object_uid: entityUID,
        lh_object_name: entityName,
        rel_type_uid: TEMPORAL_ENTITY_CONSTANTS.TERMINATES_AT,
        rel_type_name: "end point of period in time",
        rh_object_uid: endDateTime.uid,
        rh_object_name: endPointName,
        partial_definition: `${entityName} ends at ${endDateTime?.toISOString?.() || endDateTime}`,
      });
    }

    return facts;
  }

  /**
   * Detect temporal entity type
   */
  private detectTemporalType(model: any): TemporalType | null {
    // Handle frontend form field
    if (model.temporalType === "point" || model.temporalType === "period") {
      return model.temporalType === "point"
        ? TemporalType.POINT
        : TemporalType.PERIOD;
    }

    // Handle semantic model field
    if (model.type === "point-in-time") return TemporalType.POINT;
    if (model.type === "period-in-time") return TemporalType.PERIOD;

    return null;
  }
}

import { Injectable, Logger } from "@nestjs/common";
import {
  ModelType,
  TemporalType,
  NatureCategoryType,
} from "../types/fact-generation.types";

/**
 * Model Type Detection Service
 * Single responsibility: Determine model types from input data
 * Extracted from ModellingService for better separation of concerns
 */
@Injectable()
export class ModelTypeDetectorService {
  private readonly logger = new Logger(ModelTypeDetectorService.name);

  /**
   * Detect model type from model data shape
   * Extracted from ModellingService.detectModelType()
   */
  detectModelType(model: any): ModelType {
    this.logger.debug("Detecting model type from model data");

    if (!model || typeof model !== "object") {
      throw new Error("Invalid model data: expected object");
    }

    // Check for explicit modelType field (Phase 3 simple models)
    if ("modelType" in model) {
      const simpleTypes = [
        ModelType.BINARY_FACT,
        ModelType.CLASSIFICATION,
        ModelType.DATE,
        ModelType.COLLECTION,
        ModelType.ASPECT,
        ModelType.ROLE,
      ];
      if (simpleTypes.includes(model.modelType as ModelType)) {
        this.logger.debug(`Detected simple model type: ${model.modelType}`);
        return model.modelType as ModelType;
      }
    }

    // Check for explicit type field (temporal entities)
    if ("type" in model) {
      if (model.type === "point-in-time" || model.type === "period-in-time") {
        this.logger.debug(`Detected temporal entity type: ${model.type}`);
        return ModelType.TEMPORAL_ENTITY;
      } else if (model.type === "information") {
        this.logger.debug(`Detected information entity`);
        return ModelType.INFORMATION;
      }
    }

    // Check for temporalType field from frontend forms (Phase 2 support)
    if ("temporalType" in model) {
      if (model.temporalType === "point" || model.temporalType === "period") {
        this.logger.debug(
          `Detected temporal entity from form field: ${model.temporalType}`,
        );
        return ModelType.TEMPORAL_ENTITY;
      }
    }

    // Check for physical object form structure (Phase 4)
    if (
      "name" in model &&
      "supertypes" in model &&
      ("intrinsicAspects" in model || "synonyms" in model || "codes" in model)
    ) {
      // This is likely a physical object definition form
      if (model.uid && typeof model.uid === "number" && model.uid > 1) {
        this.logger.debug(
          "Detected individual physical object from form structure",
        );
        return ModelType.INDIVIDUAL_PHYSICAL_OBJECT;
      } else {
        this.logger.debug(
          "Detected kind of physical object from form structure",
        );
        return ModelType.KIND_OF_PHYSICAL_OBJECT;
      }
    }

    // Check for relation form structure (Phase 4)
    if (
      "name" in model &&
      "supertypes" in model &&
      ("isRealized" in model ||
        "realizedRequiredRole1" in model ||
        "conceptualRequiredRole1" in model)
    ) {
      // This is likely a relation definition form
      if (model.uid && typeof model.uid === "number" && model.uid > 1) {
        this.logger.debug("Detected individual relation from form structure");
        return ModelType.INDIVIDUAL_RELATION;
      } else {
        this.logger.debug("Detected kind of relation from form structure");
        return ModelType.KIND_OF_RELATION;
      }
    }

    // Check for occurrence form structure (Phase 4)
    if (
      "name" in model &&
      "supertypes" in model &&
      "involvements" in model &&
      Array.isArray(model.involvements)
    ) {
      // This is likely an occurrence definition form
      if (model.uid && typeof model.uid === "number" && model.uid > 1) {
        this.logger.debug("Detected individual occurrence from form structure");
        return ModelType.INDIVIDUAL_OCCURRENCE;
      } else {
        this.logger.debug("Detected kind of occurrence from form structure");
        return ModelType.KIND_OF_OCCURRENCE;
      }
    }

    // Check nature/category combination
    if ("nature" in model && "category" in model) {
      const validNatures = ["kind", "individual"];
      if (!validNatures.includes(model.nature)) {
        throw new Error(`Invalid nature: ${model.nature}`);
      }

      const validCategories = [
        "anything",
        "physical-object",
        "aspect",
        "role",
        "information",
        "relation",
        "state",
        "occurrence",
      ];
      if (!validCategories.includes(model.category)) {
        throw new Error(`Invalid category: ${model.category}`);
      }

      // Construct model type from nature and category
      this.logger.debug(`Detected model nature: ${model.nature}`);
      this.logger.debug(`Detected model category: ${model.category}`);

      const modelTypePrefix =
        model.nature === "kind" ? "kind-of" : "individual";
      const modelTypeString = `${modelTypePrefix}-${model.category}`;

      this.logger.debug(
        `Detected model type from nature-category: ${modelTypeString}`,
      );

      // Map string to enum
      const modelTypeMap: Record<string, ModelType> = {
        "kind-of-physical-object": ModelType.KIND_OF_PHYSICAL_OBJECT,
        "kind-of-aspect": ModelType.KIND_OF_ASPECT,
        "kind-of-role": ModelType.KIND_OF_ROLE,
        "kind-of-relation": ModelType.KIND_OF_RELATION,
        "kind-of-occurrence": ModelType.KIND_OF_OCCURRENCE,
        "individual-physical-object": ModelType.INDIVIDUAL_PHYSICAL_OBJECT,
        "individual-aspect": ModelType.INDIVIDUAL_ASPECT,
        "individual-relation": ModelType.INDIVIDUAL_RELATION,
        "individual-occurrence": ModelType.INDIVIDUAL_OCCURRENCE,
        "individual-anything": ModelType.INDIVIDUAL_ANYTHING,
      };

      return modelTypeMap[modelTypeString] || ModelType.INDIVIDUAL_ANYTHING;
    }

    throw new Error("Unable to detect model type from provided data");
  }

  /**
   * Detect temporal entity type specifically
   * Extracted from ModellingService.determineTemporalType()
   */
  detectTemporalType(model: any): TemporalType | null {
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

  /**
   * Detect nature and category combination
   * New method to centralize nature/category detection
   */
  detectNatureCategory(model: any): NatureCategoryType | null {
    if (!("nature" in model) || !("category" in model)) {
      return null;
    }

    const validNatures: Array<"kind" | "individual"> = ["kind", "individual"];
    const validCategories: Array<
      | "anything"
      | "physical-object"
      | "aspect"
      | "role"
      | "information"
      | "relation"
      | "state"
      | "occurrence"
    > = [
      "anything",
      "physical-object",
      "aspect",
      "role",
      "information",
      "relation",
      "state",
      "occurrence",
    ];

    if (
      !validNatures.includes(model.nature) ||
      !validCategories.includes(model.category)
    ) {
      return null;
    }

    return {
      nature: model.nature,
      category: model.category,
    };
  }
}

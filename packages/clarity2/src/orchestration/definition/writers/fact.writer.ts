import { Injectable, Logger, Optional } from "@nestjs/common";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { ModelValidator } from "../validation/model.validator";
import { TypeDetector } from "../validation/type.detector";
import { FactGenerator } from "./fact-generator.interface";

// Domain writers
import { BinaryFactWriter } from "../../../foundation/primitives/relational/binary-fact/binary-fact.writer";
import { ClassificationWriter } from "../../../foundation/primitives/relational/classification/classification.writer";
import { DateWriter } from "../../../foundation/primitives/instancing/date/date.writer";
import { CollectionWriter } from "../../../foundation/primitives/instancing/collection/collection.writer";
import { InformationWriter } from "../../../foundation/primitives/instancing/information/information.writer";
import { AspectWriter } from "../../../domains/aspect/definition/aspect.writer";
import { RoleWriter } from "../../../domains/role/definition/role.writer";
import { PhysicalObjectWriter } from "../../../domains/physical-object/definition/physical-object.writer";
import { RelationWriter } from "../../../domains/relation/definition/relation.writer";
import { OccurrenceWriter } from "../../../domains/occurrence/definition/occurrence.writer";

import {
  ModelType,
  ModelPreview,
  ModelCreationResult,
  CreateOptions,
  FactGenerationOptions,
  Fact,
} from "../../../types/fact-generation.types";

/**
 * FactWriter - Orchestrates write operations across domain writers
 *
 * This service routes fact generation requests to the appropriate domain writer
 * based on model type detection. It replaces the former FactOrchestrationService
 * with a cleaner orchestration pattern.
 *
 * Key responsibilities:
 * - Model validation and type detection
 * - Routing to appropriate domain writers
 * - Cross-domain write coordination
 * - Error handling and transaction management
 */
@Injectable()
export class FactWriter {
  private readonly logger = new Logger(FactWriter.name);
  private readonly generators: FactGenerator[];

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly typeDetector: TypeDetector,
    private readonly validator: ModelValidator,
    @Optional()
    private readonly binaryFactWriter?: BinaryFactWriter,
    @Optional()
    private readonly classificationWriter?: ClassificationWriter,
    @Optional() private readonly dateWriter?: DateWriter,
    @Optional()
    private readonly collectionWriter?: CollectionWriter,
    @Optional()
    private readonly informationWriter?: InformationWriter,
    @Optional()
    private readonly aspectWriter?: AspectWriter,
    @Optional() private readonly roleWriter?: RoleWriter,
    @Optional()
    private readonly physicalObjectWriter?: PhysicalObjectWriter,
    @Optional()
    private readonly relationWriter?: RelationWriter,
    @Optional()
    private readonly occurrenceWriter?: OccurrenceWriter,
  ) {
    // Initialize generators array with available generators
    this.generators = [];

    // Add simple model generators if available (Phase 3)
    if (this.binaryFactWriter) {
      this.generators.push(this.binaryFactWriter);
    }
    if (this.classificationWriter) {
      this.generators.push(this.classificationWriter);
    }
    if (this.dateWriter) {
      this.generators.push(this.dateWriter);
    }
    if (this.collectionWriter) {
      this.generators.push(this.collectionWriter);
    }
    if (this.informationWriter) {
      this.generators.push(this.informationWriter);
    }
    if (this.aspectWriter) {
      this.generators.push(this.aspectWriter);
    }
    if (this.roleWriter) {
      this.generators.push(this.roleWriter);
    }

    // Add complex model generators if available (Phase 4)
    if (this.physicalObjectWriter) {
      this.generators.push(this.physicalObjectWriter);
    }
    if (this.relationWriter) {
      this.generators.push(this.relationWriter);
    }
    if (this.occurrenceWriter) {
      this.generators.push(this.occurrenceWriter);
    }
  }

  /**
   * Preview model - generate fact previews without persistence
   * Refactored to use strategy pattern with generators
   */
  async previewFacts(model: any): Promise<ModelPreview> {
    this.logger.debug("Generating fact preview");

    // Detect model type
    const modelType = this.typeDetector.detectModelType(model);

    // Find appropriate generator
    const generator = this.findGenerator(modelType);

    if (generator) {
      // Use specialized generator
      const validation = generator.validateModel?.(model, {
        allowPartial: true,
      }) || { valid: true, errors: [], warnings: [] };
      const facts = await generator.generateFacts(model, {
        preview: true,
        allowPartial: true,
        collection: model.collection,
      });

      return {
        modelType: modelType,
        facts,
        validation,
      };
    } else {
      // Fallback to stub facts for unsupported types
      const validation = this.validator.validateModel(model, {
        allowPartial: true,
      });
      const facts = await this.generateFactStubs(modelType, model);

      return {
        modelType: modelType,
        facts,
        validation,
      };
    }
  }

  /**
   * Write facts - validate and persist facts
   * Refactored to use strategy pattern with generators
   */
  async writeFacts(
    model: any,
    options: CreateOptions = {},
  ): Promise<ModelCreationResult> {
    this.logger.debug("Writing facts with persistence", { options });

    // Detect model type
    const modelType = this.typeDetector.detectModelType(model);

    // Validate unless explicitly skipped
    if (!options.skipValidation) {
      const generator = this.findGenerator(modelType);

      if (generator && generator.validateModel) {
        // Use specialized validation
        const validation = generator.validateModel(model, {
          allowPartial: false,
        });
        if (!validation.valid) {
          throw new Error(
            `Model validation failed: ${validation.errors.join(", ")}`,
          );
        }
      } else {
        // Use general validation
        const validation = this.validator.validateModel(model, {
          allowPartial: false,
        });
        if (!validation.valid) {
          throw new Error(
            `Model validation failed: ${validation.errors.join(", ")}`,
          );
        }
      }
    }

    // Route to appropriate fact generator
    const result = await this.routeToFactGenerator(modelType, model, options);

    this.logger.debug(`Facts written successfully`, {
      modelType,
      factCount: result.factIds.length,
      modelId: result.modelId,
    });

    return {
      modelType: modelType,
      factIds: result.factIds,
      modelId: result.modelId,
      collection: options.collection || result.collection,
    };
  }

  /**
   * Find appropriate generator for model type
   */
  private findGenerator(modelType: ModelType): FactGenerator | null {
    return (
      this.generators.find((generator) => generator.canHandle(modelType)) ||
      null
    );
  }

  /**
   * Generate stub facts for unsupported model types
   * Maintains compatibility with existing implementation
   */
  private async generateFactStubs(
    modelType: ModelType,
    model: any,
  ): Promise<Fact[]> {
    const baseStub = {
      lh_object_uid: null,
      rel_type_uid: null,
      rel_type_name: "",
      rh_object_uid: null,
      fact_uid: null,
      collection_uid: null,
      collection_name: "Generated Models",
      partial_definition: `Generated fact for ${modelType} model`,
    };

    switch (modelType) {
      case ModelType.KIND_OF_PHYSICAL_OBJECT:
        return [
          {
            ...baseStub,
            partial_definition: `Physical object classification fact`,
          },
          {
            ...baseStub,
            partial_definition: `Physical object properties fact`,
          },
        ];

      case ModelType.KIND_OF_ASPECT:
        return [
          {
            ...baseStub,
            partial_definition: `Aspect classification fact`,
          },
          {
            ...baseStub,
            partial_definition: `Aspect properties fact`,
          },
        ];

      case ModelType.KIND_OF_ROLE:
        return [
          {
            ...baseStub,
            partial_definition: `Role classification fact`,
          },
          {
            ...baseStub,
            partial_definition: `Role properties fact`,
          },
        ];

      case ModelType.KIND_OF_RELATION:
        return [
          {
            ...baseStub,
            partial_definition: `Relation classification fact`,
          },
          {
            ...baseStub,
            partial_definition: `Relation properties fact`,
          },
        ];

      case ModelType.KIND_OF_OCCURRENCE:
        return [
          { ...baseStub, partial_definition: `Occurrence classification fact` },
          { ...baseStub, partial_definition: `Occurrence timing fact` },
        ];

      default:
        return [
          {
            ...baseStub,
            partial_definition: `Generic model fact for type: ${modelType}`,
          },
        ];
    }
  }

  /**
   * Route to appropriate fact generator
   * TODO: Replace stub implementation with actual fact generation logic
   */
  private async routeToFactGenerator(
    modelType: ModelType,
    model: any,
    options: any,
  ): Promise<{ factIds: number[]; modelId?: number; collection?: string }> {
    this.logger.debug(`Routing to fact generator for model type: ${modelType}`);

    const generator = this.findGenerator(modelType);

    if (generator) {
      try {
        // Generate facts using the appropriate domain writer
        const facts = await generator.generateFacts(model, {
          preview: false,
          allowPartial: options.allowPartial || false,
          collection: options.collection,
        });

        // TODO: Persist facts via Archivist and get real fact IDs
        // For now, return stub implementation
        const stubFactIds = facts.map(
          () => Math.floor(Math.random() * 1000000) + 500000,
        );
        const stubModelId = Math.floor(Math.random() * 1000000) + 100000;

        return {
          factIds: stubFactIds,
          modelId: stubModelId,
          collection: options.collection || "Generated Models",
        };
      } catch (error) {
        this.logger.error(`Failed to generate facts for ${modelType}`, error);
        throw error;
      }
    }

    // Fallback for unsupported types
    const stubFactIds = [
      Math.floor(Math.random() * 1000000) + 500000,
      Math.floor(Math.random() * 1000000) + 500000,
    ];

    const stubModelId = Math.floor(Math.random() * 1000000) + 100000;

    this.logger.debug(`Generated stub facts for ${modelType}`, {
      factIds: stubFactIds,
      modelId: stubModelId,
    });

    return {
      factIds: stubFactIds,
      modelId: stubModelId,
      collection: options.collection || "Generated Models",
    };
  }
}

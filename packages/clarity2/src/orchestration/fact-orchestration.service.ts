import { Injectable, Logger, Optional } from "@nestjs/common";
import type { DeleteScope } from "@relica/websocket-contracts";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { ModelTypeDetectorService } from "../validation/model-type-detector.service";
import { ModelValidationService } from "../validation/model-validation.service";
import { FactGenerator } from "../types/interfaces/fact-generator.interface";
import { TemporalCompatibilityService } from "./temporal-compatibility.service";
import { BinaryFactWriter } from "../foundation/primitives/relational/binary-fact/binary-fact.writer";
import { ClassificationWriter } from "../foundation/primitives/relational/classification/classification.writer";
import { DateWriter } from "../foundation/primitives/instancing/date/date.writer";
import { CollectionWriter } from "../foundation/primitives/instancing/collection/collection.writer";
import { InformationWriter } from "../foundation/primitives/instancing/information/information.writer";
import { AspectWriter } from "../domains/aspect/definition/aspect.writer";
import { RoleWriter } from "../domains/role/definition/role.writer";
import { PhysicalObjectWriter } from "../domains/physical-object/definition/physical-object.writer";
import { RelationWriter } from "../domains/relation/definition/relation.writer";
import { OccurrenceWriter } from "../domains/occurrence/definition/occurrence.writer";
import { OccurrenceIndividualWriter } from "../domains/occurrence/individual/occurrence-individual.writer";

import {
  ModelPreview,
  ModelCreationResult,
  CreateOptions,
  ModelType,
  FactGenerationOptions,
} from "../types/fact-generation.types";

/**
 * Fact Orchestration Service
 * Handles fact creation from models (write operations)
 * Orchestrates the fact generation process using strategy pattern
 */
@Injectable()
export class FactOrchestrationService {
  private readonly logger = new Logger(FactOrchestrationService.name);
  private readonly generators: FactGenerator[];

  constructor(
    private readonly archivistService: ArchivistService,
    private readonly typeDetector: ModelTypeDetectorService,
    private readonly validator: ModelValidationService,
    private readonly temporalCompatibilityService: TemporalCompatibilityService,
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
    @Optional()
    private readonly occurrenceIndividualWriter?: OccurrenceIndividualWriter,
  ) {
    // Initialize generators array with available generators
    // Initialize generators array - temporal now handled via compatibility service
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
    if (this.occurrenceIndividualWriter) {
      this.generators.push(this.occurrenceIndividualWriter);
    }
    this.generators.push(this.temporalCompatibilityService);
  }

  /**
   * Preview model - generate fact previews without persistence
   * Refactored to use strategy pattern with generators
   */
  async previewModel(
    model: any,
    visibleCollections: number[],
  ): Promise<ModelPreview> {
    this.logger.debug("Generating model preview");

    // Detect model type
    const modelType = this.typeDetector.detectModelType(model);

    // Find appropriate generator
    const generator = this.findGenerator(modelType);

    if (generator) {
      // Use specialized generator
      const validation = generator.validateModel(model, { allowPartial: true });
      const facts = await generator.generateFacts(model, {
        preview: true,
        allowPartial: true,
        collection: model.collection,
        visibleCollections,
      });

      return this.withFactCheck({
        modelType: modelType,
        facts,
        validation,
      });
    } else {
      // Fallback to stub facts for unsupported types
      const validation = this.validator.validateModel(model, {
        allowPartial: true,
      });
      const facts = await this.generateFactStubs(modelType, model);

      console.warn(
        `No generator found for model type ${modelType}. Using stub facts.`,
      );
      if (!validation.valid) {
        console.warn(
          `Model validation failed: ${validation.errors.join(", ")}`,
        );
      }
      console.log(facts);

      return this.withFactCheck({
        modelType: modelType,
        facts,
        validation,
      });
    }
  }

  /**
   * Ask Archivist what a submit of these facts would be told, without writing
   * them (#1105). Clarity2 copies none of Archivist's checks; the preview
   * carries both its own validation and Archivist's verdict.
   */
  private async withFactCheck(preview: ModelPreview): Promise<ModelPreview> {
    if (!preview.facts?.length) return preview;
    return {
      ...preview,
      factCheck: await this.archivistService.checkFacts(preview.facts),
    };
  }

  /**
   * Create model - validate and persist facts
   * Refactored to use strategy pattern with generators
   * @deprecated Use persistFacts() instead for direct fact persistence without regeneration
   * This method regenerates facts unnecessarily - kept for backward compatibility
   */
  async createModel(
    model: any,
    options: CreateOptions = {},
  ): Promise<ModelCreationResult> {
    this.logger.debug("Creating model with persistence", { options });

    // Detect model type
    const modelType = this.typeDetector.detectModelType(model);

    // Validate unless explicitly skipped
    if (!options.skipValidation) {
      const generator = this.findGenerator(modelType);

      if (generator) {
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

    this.logger.debug(`Model created successfully`, {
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
   * Persist pre-generated facts directly to Neo4j without regeneration
   * @param facts Array of facts to persist (already validated during preview)
   * @param options Persistence options
   * @returns Persisted facts with real Neo4j fact_uids
   */
  async persistFacts(
    facts: Array<{
      lh_object_uid: number;
      rel_type_uid: number;
      rh_object_uid: number;
      partial_definition?: string;
      collection_uid?: number;
      collection_name?: string;
      [key: string]: any;
    }>,
    options: { collection?: string; returnFullFacts?: boolean } = {},
    callerScope: DeleteScope,
  ): Promise<{
    facts: any[];
    factIds: number[];
    collection?: string;
  }> {
    this.logger.log(`Persisting ${facts.length} pre-generated facts`);

    try {
      // Use batch persistence for better performance
      const response = await this.archivistService.createFactBatch(
        facts,
        callerScope,
      );

      if (!response || !response.facts) {
        throw new Error("Failed to persist facts: No response from Archivist");
      }

      // Extract fact IDs for convenience
      const factIds = response.facts.map((f: any) => f.fact_uid);

      this.logger.log(`Successfully persisted ${factIds.length} facts`);

      return {
        facts: options.returnFullFacts
          ? response.facts
          : response.facts.map((f: any) => ({
              fact_uid: f.fact_uid,
              lh_object_uid: f.lh_object_uid,
              rel_type_uid: f.rel_type_uid,
              rh_object_uid: f.rh_object_uid,
              collection_uid: f.collection_uid,
              collection_name: f.collection_name,
            })),
        factIds,
        collection: options.collection || response.facts[0]?.collection_name,
      };
    } catch (error) {
      this.logger.error(
        `Failed to persist facts: ${error.message}`,
        error.stack,
      );
      // Rethrown as is: the message is Archivist's reason for each rejected
      // fact, and the form shows it verbatim (#1101)
      throw error;
    }
  }

  /**
   * Generate temporal entity facts (backward compatibility)
   * Delegates to TemporalEntityGenerator
   */
  async generateTemporalEntityFacts(
    model: any,
    options: FactGenerationOptions,
  ): Promise<any[]> {
    return await this.temporalCompatibilityService.generateFacts(
      model,
      options,
    );
  }

  /**
   * Validate temporal entity (backward compatibility)
   * Delegates to temporal compatibility service
   */
  validateIndividualTemporalEntity(
    model: any,
    options: { allowPartial: boolean },
  ) {
    return this.temporalCompatibilityService.validateModel(model, options);
  }

  /**
   * Detect model type (backward compatibility)
   * Delegates to ModelTypeDetectorService
   */
  detectModelType(model: any): string {
    return this.typeDetector.detectModelType(model);
  }

  /**
   * Validate model (backward compatibility)
   * Delegates to ModelValidationService
   */
  validateModel(model: any) {
    return this.validator.validateModel(model, { allowPartial: false });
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
  ): Promise<any[]> {
    const baseStub = {
      lh_object_uid: null,
      rel_type_uid: null,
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
   * Route to appropriate fact generator (stub implementation)
   * Future: Replace with actual fact generation logic
   */
  private async routeToFactGenerator(
    modelType: ModelType,
    model: any,
    options: any,
  ): Promise<{ factIds: number[]; modelId?: number; collection?: string }> {
    this.logger.debug(`Routing to fact generator for model type: ${modelType}`);

    // Return stub implementation for now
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

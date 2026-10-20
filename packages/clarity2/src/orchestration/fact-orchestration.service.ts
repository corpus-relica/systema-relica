import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  CREATE_DENIED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  SUBMIT_UNCERTAIN_MESSAGE,
  UPDATE_DENIED_MESSAGE,
  type DeleteScope,
  type SubmitModelResult,
} from "@relica/websocket-contracts";
import { ArchivistService } from "../foundation/core/archivist/archivist.service";
import { ModelTypeDetectorService } from "../validation/model-type-detector.service";
import { ModelValidationService } from "../validation/model-validation.service";
import { FactGenerator } from "../types/interfaces/fact-generator.interface";
import { BinaryFactWriter } from "../foundation/primitives/relational/binary-fact/binary-fact.writer";
import { NameWriter } from "../foundation/primitives/relational/name/name.writer";
import { DateWriter } from "../foundation/primitives/instancing/date/date.writer";
import { CollectionWriter } from "../foundation/primitives/instancing/collection/collection.writer";
import { AspectWriter } from "../domains/aspect/definition/aspect.writer";
import { RoleWriter } from "../domains/role/definition/role.writer";
import { PhysicalObjectWriter } from "../domains/physical-object/definition/physical-object.writer";
import { RelationWriter } from "../domains/relation/definition/relation.writer";
import { OccurrenceWriter } from "../domains/occurrence/definition/occurrence.writer";
import { StateWriter } from "../domains/state/definition/state.writer";
import { KindOfInformationWriter } from "../domains/information/definition/kind-of-information.writer";
import { QualifyAspectWriter } from "../domains/aspect/definition/qualify-aspect.writer";
import { QualifyInformationWriter } from "../domains/information/definition/qualify-information.writer";
import { PieceOfInformationWriter } from "../domains/information/definition/piece-of-information.writer";
import { TemporalEntityWriter } from "../domains/temporal-entity/temporal-entity.writer";

import {
  ModelPreview,
  ModelType,
  FactGenerationOptions,
} from "../types/fact-generation.types";
import { factsKey, refusalOf, refused } from "./submit-gate";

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
    @Optional()
    private readonly binaryFactWriter?: BinaryFactWriter,
    @Optional() private readonly dateWriter?: DateWriter,
    @Optional()
    private readonly collectionWriter?: CollectionWriter,
    @Optional()
    private readonly aspectWriter?: AspectWriter,
    @Optional() private readonly roleWriter?: RoleWriter,
    @Optional()
    private readonly physicalObjectWriter?: PhysicalObjectWriter,
    @Optional()
    private readonly relationWriter?: RelationWriter,
    @Optional()
    private readonly occurrenceWriter?: OccurrenceWriter,
    @Optional() private readonly stateWriter?: StateWriter,
    @Optional()
    private readonly kindOfInformationWriter?: KindOfInformationWriter,
    @Optional()
    private readonly qualifyAspectWriter?: QualifyAspectWriter,
    @Optional()
    private readonly qualifyInformationWriter?: QualifyInformationWriter,
    @Optional()
    private readonly pieceOfInformationWriter?: PieceOfInformationWriter,
    @Optional()
    private readonly temporalEntityWriter?: TemporalEntityWriter,
    @Optional() private readonly nameWriter?: NameWriter,
  ) {
    // Initialize generators array with available generators
    this.generators = [];

    // Add simple model generators if available (Phase 3)
    if (this.binaryFactWriter) {
      this.generators.push(this.binaryFactWriter);
    }
    if (this.dateWriter) {
      this.generators.push(this.dateWriter);
    }
    if (this.nameWriter) {
      this.generators.push(this.nameWriter);
    }
    if (this.collectionWriter) {
      this.generators.push(this.collectionWriter);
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
    if (this.stateWriter) {
      this.generators.push(this.stateWriter);
    }
    if (this.kindOfInformationWriter) {
      this.generators.push(this.kindOfInformationWriter);
    }
    if (this.qualifyAspectWriter) {
      this.generators.push(this.qualifyAspectWriter);
    }
    if (this.qualifyInformationWriter) {
      this.generators.push(this.qualifyInformationWriter);
    }
    if (this.pieceOfInformationWriter) {
      this.generators.push(this.pieceOfInformationWriter);
    }
    if (this.temporalEntityWriter) {
      this.generators.push(this.temporalEntityWriter);
    }
  }

  /**
   * Preview model - generate fact previews without persistence
   * Refactored to use strategy pattern with generators
   */
  async previewModel(
    model: any,
    visibleCollections: number[],
  ): Promise<ModelPreview> {
    const preview = await this.previewFacts(model, visibleCollections);
    // What a submit with this key would write (#1261).
    return { ...preview, key: factsKey(preview.facts) };
  }

  private async previewFacts(
    model: any,
    visibleCollections: number[],
  ): Promise<ModelPreview> {
    this.logger.debug("Generating model preview");

    // Detect model type
    const modelType = this.typeDetector.detectModelType(model);

    // Find appropriate generator
    const generator = this.findGenerator(modelType);

    if (generator) {
      return this.withFactCheck(
        await this.writeModel(model, visibleCollections),
        visibleCollections,
      );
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

      return this.withFactCheck(
        {
          modelType: modelType,
          facts,
          validation,
        },
        visibleCollections,
      );
    }
  }

  /**
   * Submit one payload (#1261): preview it again here, refuse on the same
   * gate as session commit (`refusalOf`), or on a key that no longer matches
   * the preview the caller reviewed, and otherwise write the facts as one
   * batch, each stamped with the session's username. Every outcome is data;
   * only Archivist's denial of the caller's access is thrown, for Portal to
   * answer 403. The handler has already run the shape and model checks.
   */
  async submitModel(
    model: any,
    caller: {
      visibleCollections: number[];
      callerScope: DeleteScope;
      author: string;
      previewKey?: string;
    },
  ): Promise<SubmitModelResult> {
    const modelType = this.typeDetector.detectModelType(model);
    if (!this.findGenerator(modelType)) {
      return refused([`No form writes a ${modelType} model`]);
    }
    // Requests to a disconnected Archivist wait, untimed, and go out on
    // reconnect: a submit must not write after Portal stopped waiting.
    if (!this.archivistService.isConnected()) return refused([NOT_CONNECTED]);
    const preview = await this.previewModel(model, caller.visibleCollections);
    if (caller.previewKey && caller.previewKey !== preview.key) {
      return refused(
        [
          "What this would write changed since you reviewed it: preview it again",
        ],
        preview,
      );
    }
    const refusal = refusalOf({
      errors:
        preview.validation?.valid === false
          ? preview.validation.errors?.length
            ? preview.validation.errors
            : ["The model isn't valid"]
          : [],
      facts: preview.facts,
      factCheck: preview.factCheck,
    });
    if (refusal) return refused(refusal.reasons, preview);

    if (!this.archivistService.isConnected()) {
      return refused([NOT_CONNECTED], preview);
    }
    let written: any[];
    try {
      const response = await this.archivistService.createFactBatch(
        preview.facts.map((fact) => ({
          ...fact,
          author: caller.author,
          // A fact with no collection would be global; the payload's
          // collection is on every fact, and the default fills a gap, as
          // Portal does for a direct create (#1102).
          collection_uid:
            fact.collection_uid ?? caller.callerScope.defaultCollectionId,
        })),
        caller.callerScope,
      );
      written = response?.facts ?? [];
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (DENIALS.includes(reason)) throw error;
      // A timeout may come after Archivist wrote the batch: a retry would
      // make the new things twice (as session commit, #1163).
      if (/timed? ?out/i.test(reason)) {
        return {
          success: false,
          outcome: "uncertain",
          message: SUBMIT_UNCERTAIN_MESSAGE,
        };
      }
      return refused(reason.split("\n"), preview);
    }
    this.logger.log(`Submitted ${written.length} ${modelType} facts`);
    return {
      success: true,
      outcome: "written",
      preview,
      facts: written,
      // Archivist's rows carry bigints as text; the contract's are numbers.
      factIds: written.map((f: any) => Number(f.fact_uid)),
    };
  }

  /**
   * A model's checks and facts through its writer, without asking Archivist
   * for its verdict: the form preview adds that, and a modelling session
   * asks once for all its payloads together (#1162). Throws when no writer
   * handles the model.
   */
  async writeModel(
    model: any,
    visibleCollections: number[],
  ): Promise<ModelPreview> {
    const modelType = this.typeDetector.detectModelType(model);
    const generator = this.findGenerator(modelType);
    if (!generator) {
      throw new Error(`No writer handles a ${modelType} model`);
    }
    const validation = generator.checkModel
      ? await generator.checkModel(model, { visibleCollections })
      : generator.validateModel(model, { allowPartial: true });
    const facts = await generator.generateFacts(model, {
      preview: true,
      allowPartial: true,
      collection: model.collection,
      visibleCollections,
    });
    return { modelType, facts, validation };
  }

  /**
   * Ask Archivist what a submit of these facts would be told, without writing
   * them (#1105). Clarity2 copies none of Archivist's checks; the preview
   * carries both its own validation and Archivist's verdict.
   */
  private async withFactCheck(
    preview: ModelPreview,
    visibleCollections: number[],
  ): Promise<ModelPreview> {
    if (!preview.facts?.length) return preview;
    return {
      ...preview,
      factCheck: await this.archivistService.checkFacts(
        preview.facts,
        visibleCollections,
      ),
    };
  }

  /**
   * Persist pre-generated facts through Archivist without regeneration
   * @param facts Array of facts to persist (already validated during preview)
   * @param options Persistence options
   * @returns Persisted facts with their stored fact_uids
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
}

const NOT_CONNECTED = "Archivist isn't connected. Try again.";

/** Archivist's denials of the caller's access, passed on as errors. */
const DENIALS: readonly string[] = [
  CREATE_DENIED_MESSAGE,
  DELETE_DENIED_MESSAGE,
  UPDATE_DENIED_MESSAGE,
];

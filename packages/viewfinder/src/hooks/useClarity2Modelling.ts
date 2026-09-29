import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { portalWs } from "../socket";
import { ClarityActions } from "@relica/websocket-contracts";
import type {
  KindOfPhysicalObject,
  KindOfRole,
  KindOfRelation,
  KindOfOccurrence,
  ModellingModelType,
} from "@relica/types";
import {
  PREVIEW_DEBOUNCE_MS,
  StagedPreview,
  SubmitGate,
  modelKey,
  rejectionsOf,
  submitGate,
} from "./modellingPreview";
import type { FormValuesOf } from "../pages/Modelling/payloads";
import { hasFormPayload, toFormPayload } from "../pages/Modelling/payloads";

/**
 * Reusable hook for Clarity2 modelling operations
 * Now quintessential schema aware - maps directly to @relica/types schemas
 *
 * Previews are debounced and sequenced (#1105): only the latest request's
 * answer is staged, with the model it was made from, and Submit writes the
 * staged facts only while they are the preview of what is on screen and
 * Archivist doesn't reject them.
 *
 * @param modelType - The type of model being created/previewed
 * @returns Object with preview state and operations
 */
const useModelling = (modelType: string) => {
  const [preview, setPreview] = useState<any>(null);
  const [staged, setStagedState] = useState<StagedPreview | null>(null);
  // A preview is scheduled or in flight.
  const [pending, setPendingState] = useState(false);
  // The latest preview request is in flight.
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Refs mirror what submitModel and late responses must see right now,
  // not as of the last render.
  const latestSeq = useRef(0);
  const stagedRef = useRef<StagedPreview | null>(null);
  const pendingRef = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Resolves the caller of the latest generatePreview; a superseded caller
  // gets [].
  const settle = useRef<((facts: any[]) => void) | null>(null);

  const setStaged = (next: StagedPreview | null) => {
    stagedRef.current = next;
    setStagedState(next);
  };
  const setPending = (next: boolean) => {
    pendingRef.current = next;
    setPendingState(next);
  };
  const supersede = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    settle.current?.([]);
    settle.current = null;
  };

  const keyOf = useCallback(
    (formValues: any): string | null => {
      try {
        return modelKey(mapFormToModel(formValues, modelType));
      } catch {
        return null;
      }
    },
    [modelType]
  );

  useEffect(
    () => () => {
      latestSeq.current++;
      supersede();
    },
    []
  );

  /**
   * Generate preview of facts without persistence. Resolves to the facts of
   * this request's preview, or [] if a later request superseded it.
   */
  const generatePreview = useCallback(
    (formValues: any): Promise<any[]> => {
      const seq = ++latestSeq.current;
      supersede();
      setPreviewError(null);

      let model: any;
      try {
        model = mapFormToModel(formValues, modelType);
      } catch {
        // Not previewable yet (e.g. a required pick is still empty): there
        // is nothing to stage, and nothing has failed.
        setStaged(null);
        setPending(false);
        setIsPreviewLoading(false);
        return Promise.resolve([]);
      }
      const key = modelKey(model);

      // Already staged for exactly these values: nothing to ask.
      if (stagedRef.current?.key === key) {
        setPending(false);
        setIsPreviewLoading(false);
        return Promise.resolve(stagedRef.current.facts);
      }

      setPending(true);
      return new Promise<any[]>((resolve) => {
        settle.current = resolve;
        timer.current = setTimeout(async () => {
          timer.current = null;
          if (seq !== latestSeq.current) return;
          setIsPreviewLoading(true);
          try {
            const result = await portalWs.sendRequest(
              ClarityActions.PREVIEW_MODEL,
              {
                model,
              }
            );
            if (seq !== latestSeq.current) return; // a later request owns the preview

            // Handle both wrapped (result.data.preview) and direct (result.preview) formats
            const next = result.data?.preview || result.preview || null;
            const facts = next?.facts || [];
            setPreview(next);
            setStaged({ seq, key, facts, factCheck: next?.factCheck });
            resolve(facts);
          } catch (error) {
            if (seq !== latestSeq.current) return;
            const errorMessage =
              error instanceof Error
                ? error.message
                : "Preview generation failed";
            // A failed preview leaves nothing to submit.
            setStaged(null);
            setPreviewError(errorMessage);
            console.error("Preview generation error:", error);
            resolve([]);
          } finally {
            if (seq === latestSeq.current) {
              settle.current = null;
              setPending(false);
              setIsPreviewLoading(false);
            }
          }
        }, PREVIEW_DEBOUNCE_MS);
      });
    },
    [modelType]
  );

  /**
   * Whether Submit would write exactly what is on screen, and if not, why.
   */
  const canSubmit = useCallback(
    (formValues: any) =>
      submitGate({
        currentKey: keyOf(formValues),
        pending,
        staged,
        isSubmitting,
      }),
    [keyOf, pending, staged, isSubmitting]
  );

  /**
   * Persist the staged preview's facts, only while they are the preview of
   * `formValues` and Archivist doesn't reject them.
   */
  const submitModel = useCallback(
    async (formValues: any) => {
      const gate = submitGate({
        currentKey: keyOf(formValues),
        pending: pendingRef.current,
        staged: stagedRef.current,
      });
      if (!gate.ok) {
        setSubmitError(gate.reason ?? "Nothing to submit");
        throw new Error(gate.reason ?? "Nothing to submit");
      }
      const previewFacts = stagedRef.current!.facts;

      setIsSubmitting(true);
      setSubmitError(null);

      try {
        const result = await portalWs.sendRequest(
          ClarityActions.PERSIST_FACTS,
          {
            facts: previewFacts,
            options: {
              collection: formValues.collection?.name || "Generated Models",
              returnFullFacts: false,
            },
          }
        );

        // Handle response from PERSIST_FACTS action
        if (result.success && result.data) {
          // Standard wrapped format with facts
          // Clear preview after successful persistence
          setStaged(null);
          return result.data;
        } else if (result.facts && result.factIds) {
          // Direct format from Clarity service (unwrapped)
          setStaged(null);
          return result;
        } else {
          const error = result.error || "Failed to persist facts";
          setSubmitError(error);
          throw new Error(error);
        }
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : "Model creation failed";
        setSubmitError(errorMessage);
        console.error("Model submission error:", error);
        throw error;
      } finally {
        setIsSubmitting(false);
      }
    },
    [keyOf]
  );

  /**
   * Clear preview state
   */
  const clearPreview = useCallback(() => {
    latestSeq.current++;
    supersede();
    setPreview(null);
    setStaged(null);
    setPending(false);
    setIsPreviewLoading(false);
    setPreviewError(null);
  }, []);

  /**
   * Clear all errors
   */
  const clearErrors = useCallback(() => {
    setPreviewError(null);
    setSubmitError(null);
  }, []);

  const previewFacts = useMemo(() => staged?.facts ?? [], [staged]);
  const rejections = useMemo(() => rejectionsOf(staged?.factCheck), [staged]);

  return {
    // Preview state
    preview,
    previewFacts, // The staged facts: what Submit would write
    isPreviewLoading,
    isPreviewPending: pending,
    previewError,
    factCheck: staged?.factCheck,
    rejections, // Archivist's rejections, by index into previewFacts

    // Submit state
    isSubmitting,
    submitError,

    // Operations
    generatePreview,
    canSubmit,
    submitModel,
    clearPreview,
    clearErrors,
  };
};

type ModellingHook<Values> = Omit<
  ReturnType<typeof useModelling>,
  "generatePreview" | "canSubmit" | "submitModel"
> & {
  generatePreview: (values: Values) => Promise<any[]>;
  canSubmit: (values: Values) => SubmitGate;
  submitModel: (values: Values) => Promise<any>;
};

/**
 * A form that sends a shared payload (#1106) gets its values typed; the
 * others keep `any` until they adopt one.
 */
export function useClarity2Modelling<K extends ModellingModelType>(
  modelType: K
): ModellingHook<FormValuesOf<K>>;
export function useClarity2Modelling(modelType: string): ModellingHook<any>;
export function useClarity2Modelling(modelType: string) {
  return useModelling(modelType);
}

/**
 * Map form values to quintessential semantic model structure
 * Direct mapping to @relica/types schema structures
 */
export const mapFormToModel = (values: any, type: string) =>
  hasFormPayload(type)
    ? toFormPayload(type, values)
    : legacyFormToModel(values, type);

/**
 * The forms that don't send a shared payload yet. Each form's issue in #1100
 * moves its case to `pages/Modelling/payloads` (#1106).
 */
const legacyFormToModel = (values: any, type: string) => {
  switch (type) {
    case "binary-fact":
      return {
        modelType: "binary-fact",
        lh_object: values.lh_object,
        rel_type: values.rel_type,
        rh_object: values.rh_object,
        collection: values.collection,
      };

    case "classification":
      return {
        modelType: "classification",
        name: values.name,
        definition: values.definition,
        kindUid: values.kind.lh_object_uid,
        kindName: values.kind.lh_object_name,
        collection: values.collection,
      };

    case "date":
      return {
        modelType: "date",
        dateValue: values.date,
        collection: values.collection,
      };

    case "collection":
      return {
        modelType: "collection",
        name: values.name,
        description: values.description,
        collection: values.collection,
      };

    case "aspect":
      // Map to KindOfAspect schema structure
      return {
        modelType: "aspect",
        uid: values.uid || 1,
        name: values.name,
        nature: "kind" as const,
        category: "aspect" as const,
        definitions: values.definition ? [values.definition] : [],
        supertypes: values.supertype?.lh_object_uid
          ? [values.supertype.lh_object_uid]
          : [],
        // Additional form fields for processing
        possessors: values.possessors || [],
        qualifications: values.qualifications || [],
        collection: values.collection,
      };

    case "role":
      // Map to KindOfRole schema structure
      return {
        modelType: "role",
        uid: values.uid || 1,
        name: values.name,
        nature: "kind" as const,
        category: "role" as const,
        definitions: values.definition ? [values.definition] : [],
        supertypes: values.supertype?.lh_object_uid
          ? [values.supertype.lh_object_uid]
          : [],
        // Additional form fields for processing
        definitiveRolePlayers: values.definitiveRolePlayers || [],
        possibleRolePlayers: values.possibleRolePlayers || [],
        requiringRelations: values.requiringRelations || [],
        collection: values.collection,
      };

    case "qualitative-aspect":
      // Map to QualitativeAspect schema structure (a KIND, not individual)
      // Creates a kind of qualitative aspect that qualifies a conceptual aspect
      return {
        modelType: "qualitative-aspect",
        uid: values.uid || 1, // Temp UID for this KIND
        name: values.name,
        nature: "kind" as const, // This is a KIND, not an individual
        category: "aspect" as const,
        type: "qualitative",
        supertypes: [values.aspectType?.lh_object_uid],
        conceptual_aspect: values.aspectType?.lh_object_uid || null,
        // conceptual_aspect_name: values.aspectType?.lh_object_name,
        definitions: values.content ? [values.content] : [],
        value: values.content, // The actual information content
        defined_possessors: values.applicableTo?.lh_object_uid
          ? [values.applicableTo.lh_object_uid]
          : undefined,
        // defined_possessors_names: values.applicableTo?.lh_object_name
        //   ? [values.applicableTo.lh_object_name]
        //   : undefined,
        meta: {
          collection: values.collection.uid,
        },
      };

    case "kind-of-physical-object":
      // Full KindOfPhysicalObject schema mapping with new structure
      const physicalObjectModel: Partial<KindOfPhysicalObject> & {
        modelType: string;
        collection: any;
      } = {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "kind" as const,
        category: "physical-object" as const,
        definitions: values.definitions || [],
        supertypes: values.supertypes || [],
        supertypeNames: values.supertypeNames || [],

        // DEFINING characteristics (essential to this kind)
        defining_qualitative_aspects: values.defining_qualitative_aspects || [],
        defining_qualitative_aspects_names: values.defining_qualitative_aspects_names || [],
        defining_components: values.defining_components || [],
        defining_components_names: values.defining_components_names || [],
        defining_involvements: values.defining_involvements || [],
        defining_involvements_names: values.defining_involvements_names || [],
        defining_roles: values.defining_roles || [],
        defining_roles_names: values.defining_roles_names || [],

        // POSSIBLE characteristics (can be associated)
        possible_aspects: values.possible_aspects || [],
        possible_aspects_names: values.possible_aspects_names || [],
        possible_components: values.possible_components || [],
        possible_components_names: values.possible_components_names || [],
        possible_connections: values.possible_connections || [],
        possible_connections_names: values.possible_connections_names || [],
        possible_involvements: values.possible_involvements || [],
        possible_involvements_names: values.possible_involvements_names || [],
        possible_roles: values.possible_roles || [],
        possible_roles_names: values.possible_roles_names || [],

        // Note: possible_compositions and possible_connected are in schema
        // but not included in form (object-centric focus)

        // Alternative names from EntityBaseSchema
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },

        // Collection for fact scoping
        collection: values.collection,

        meta: {
          collection: values.collection,
        },
      };

      // Legacy support: Map intrinsic aspects to defining_qualitative_aspects if present
      // if (values.intrinsicAspects && values.intrinsicAspects.length > 0) {
      //   physicalObjectModel.defining_qualitative_aspects =
      //     values.intrinsicAspects.map((aspect: any) => ({
      //       uid: aspect.uid || Math.floor(Math.random() * 1000000),
      //       name: aspect.name || "",
      //       nature: "kind" as const,
      //       category: "aspect" as const,
      //       definitions: aspect.definition ? [aspect.definition] : [],
      //       supertypes: aspect.supertypeIntrinsicAspect?.lh_object_uid
      //         ? [aspect.supertypeIntrinsicAspect.lh_object_uid]
      //         : [790229], // Default to aspect
      //     }));
      // }

      return physicalObjectModel;

    case "individual-physical-object":
      // Individual Physical Object mapping
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "individual" as const,
        category: "physical-object" as const,
        classifiers: values.classifiers || [],
        classifierNames: values.classifierNames || [],

        // Individual-specific properties
        aspects: values.aspects || [],
        aspectNames: values.aspectNames || [],
        involvements: values.involvements || [],
        involvementNames: values.involvementNames || [],
        roles: values.roles || [],
        roleNames: values.roleNames || [],

        // composition

        // connection

        // Alternative names from EntityBaseSchema
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },

        collection: values.collection,
        meta: {
          collection: values.collection,
        },
      };

    case "individual-aspect":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "individual" as const,
        category: "aspect" as const,
        classifiers: values.classifiers || [],
        classifierNames: values.classifierNames || [],
        possessed_by: values.possessed_by || [],
        possessed_by_names: values.possessed_by_names || [],
        qualification_value: values.qualification_value || null,
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },
        meta: { collection: values.collection },
      };

    case "kind-of-role":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "kind" as const,
        category: "role" as const,
        definitions: values.definitions || [],
        supertypes: values.supertypes || [],
        supertypeNames: values.supertypeNames || [],
        requiring_relations: values.requiring_relations || [],
        requiring_relations_names: values.requiring_relations_names || [],
        requiring_relations_positions: values.requiring_relations_positions || [],
        defined_role_players: values.defined_role_players || [],
        defined_role_players_names: values.defined_role_players_names || [],
        possible_role_players: values.possible_role_players || [],
        possible_role_players_names: values.possible_role_players_names || [],
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },
        collection: values.collection,
        meta: { collection: values.collection },
      };

    case "kind-of-occurrence":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "kind" as const,
        category: "occurrence" as const,
        definitions: values.definitions || [],
        supertypes: values.supertypes || [],
        supertypeNames: values.supertypeNames || [],
        defining_qualitative_aspects: values.defining_qualitative_aspects || [],
        defining_qualitative_aspects_names: values.defining_qualitative_aspects_names || [],
        defining_components: values.defining_components || [],
        defining_components_names: values.defining_components_names || [],
        defining_involvements: values.defining_involvements || [],
        possible_involvements: values.possible_involvements || [],
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },
        collection: values.collection,
        meta: { collection: values.collection },
      };

    case "individual-occurrence":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "individual" as const,
        category: "occurrence" as const,
        classifiers: values.classifiers || [],
        classifierNames: values.classifierNames || [],
        components: values.components || [],
        composed: values.composed || [],
        previous_occurrences: values.previous_occurrences || [],
        next_occurrences: values.next_occurrences || [],
        involved: values.involved || [],
        period_of_occurrence: values.period_of_occurrence || null,
        period_of_occurrence_name: values.period_of_occurrence_name || null,
        place_of_occurrence: values.place_of_occurrence || null,
        place_of_occurrence_name: values.place_of_occurrence_name || null,
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },
        meta: { collection: values.collection?.uid || values.collection },
      };

    case "individual-role":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "individual" as const,
        category: "role" as const,
        classifiers: values.classifiers || [],
        classifierNames: values.classifierNames || [],
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },
        meta: { collection: values.collection },
      };

    case "individual-relation":
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "individual" as const,
        category: "relation" as const,
        classifiers: values.classifiers || [],
        classifierNames: values.classifierNames || [],
        lh_object: values.lh_object || null,
        role1: values.role1 || null,
        rel_type: values.rel_type || null,
        rh_object: values.rh_object || null,
        role2: values.role2 || null,

        // Alternative names
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },

        meta: {
          collection: values.collection,
        },
      };

    case "physical-object":
      // Handle legacy physical object format for backward compatibility
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: type.includes("individual")
          ? ("individual" as const)
          : ("kind" as const),
        category: "physical-object" as const,
        definitions: values.definition ? [values.definition] : [],
        supertypes: values.supertype?.lh_object_uid
          ? [values.supertype.lh_object_uid]
          : [],
        // Legacy fields maintained for processing
        languageUid: values.languageUid,
        language: values.language,
        languageCommunityUid: values.languageCommunityUid,
        languageCommunity: values.languageCommunity,
        synonyms: values.synonyms || [],
        abbreviations: values.abbreviations || [],
        codes: values.codes || [],
        intrinsicAspects: values.intrinsicAspects || [],
        func: values.func,
        part: values.part,
        collection: values.collection,
      };

    case "kind-of-relation":
      // Map to KindOfRelation schema structure with new fields
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: "kind" as const,
        category: "relation" as const,
        definitions: values.definitions || [],
        supertypes: values.supertypes || [],
        supertypeNames: values.supertypeNames || [],
        required_role1: values.required_role1 || null,
        required_role1_name: values.required_role1_name || null,
        required_role2: values.required_role2 || null,
        required_role2_name: values.required_role2_name || null,
        alt_names: {
          synonyms: values.synonyms || [],
          abbrevs: values.abbreviations || [],
          codes: values.codes || [],
          inverses: values.inverses || [],
        },

        meta: {
          collection: values.collection,
        },

        // Legacy fields for backward compatibility if needed
        isRealized: values.isRealized || false,
        realizedRequiredRole1: values.realizedRequiredRole1,
        realizedRequiredRole1Name: values.realizedRequiredRole1Name,
        realizedRequiredRole1Definition: values.realizedRequiredRole1Definition,
        realizedRequiredRole1Supertype: values.realizedRequiredRole1Supertype,
        realizedRequiredRole1RolePlayer: values.realizedRequiredRole1RolePlayer,
        realizedRequiredRole2: values.realizedRequiredRole2,
        realizedRequiredRole2Name: values.realizedRequiredRole2Name,
        realizedRequiredRole2Definition: values.realizedRequiredRole2Definition,
        realizedRequiredRole2Supertype: values.realizedRequiredRole2Supertype,
        realizedRequiredRole2RolePlayer: values.realizedRequiredRole2RolePlayer,
        conceptualRequiredRole1: values.conceptualRequiredRole1,
        conceptualRequiredRole1Name: values.conceptualRequiredRole1Name,
        conceptualRequiredRole1Definition:
          values.conceptualRequiredRole1Definition,
        conceptualRequiredRole1Supertype:
          values.conceptualRequiredRole1Supertype,
        conceptualRequiredRole1RolePlayer:
          values.conceptualRequiredRole1RolePlayer,
        conceptualRequiredRole2: values.conceptualRequiredRole2,
        conceptualRequiredRole2Name: values.conceptualRequiredRole2Name,
        conceptualRequiredRole2Definition:
          values.conceptualRequiredRole2Definition,
        conceptualRequiredRole2Supertype:
          values.conceptualRequiredRole2Supertype,
        conceptualRequiredRole2RolePlayer:
          values.conceptualRequiredRole2RolePlayer,
        conceptualRelation: values.conceptualRelation,
        collection: values.collection,
      };

    case "relation":
      // Generic relation - determine nature from context
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: values.nature || ("kind" as const),
        category: "relation" as const,
        definitions: values.definition ? [values.definition] : [],
        supertypes: values.supertype?.lh_object_uid
          ? [values.supertype.lh_object_uid]
          : [],
        collection: values.collection,
      };

    case "occurrence":
      // Generic occurrence - determine nature from context
      return {
        modelType: type,
        uid: values.uid,
        name: values.name,
        nature: values.nature || ("kind" as const),
        category: "occurrence" as const,
        definitions: values.definition ? [values.definition] : [],
        supertypes: values.supertype?.lh_object_uid
          ? [values.supertype.lh_object_uid]
          : [],
        involvements: values.involvements || [],
        temporalContext: values.temporalContext,
        locationContext: values.locationContext,
        collection: values.collection,
      };

    default:
      // Fallback for unknown types - pass through as-is
      return {
        modelType: type,
        ...values,
      };
  }
};

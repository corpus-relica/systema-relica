import { MethodDefinition, MethodContext, MethodResult } from '../method-runtime.types';

/** Relation type UIDs */
const IS_CLASSIFIED_AS = 1225;
const IS_QUALIFICATION_OF = 1726;
const HAS_AS_ASPECT = 1727;
const IS_QUALIFIED_AS = 5020;
const HAS_ON_SCALE_AS_VALUE = 5025;

/** Default scalar kind: rational number with two decimals */
const DEFAULT_SCALAR_KIND = 928234;

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/**
 * addAspect — first runtime method proving the dispatch pattern.
 *
 * Creates an aspect entity on a physical object, handling both
 * quantified (value + UOM) and qualified (qualification) paths.
 *
 * Produces identical fact structure to the SDK's
 * `physicalObjectOps.addAspect(entityUid, aspectKindUid, data)`.
 *
 * Fact chain (quantified):
 *   1. Classification: new aspect → 1225 → aspectKindUid
 *   2. Value qualification: new value → 1726 → scalarKind
 *   3. Has value: aspect → 5025 → value (with uom_uid/uom_name)
 *   4. Has as aspect: entity → 1727 → aspect
 *
 * Fact chain (qualified):
 *   1. Classification: new aspect → 1225 → aspectKindUid
 *   2. Is qualified as: aspect → 5020 → qualification
 *   3. Has as aspect: entity → 1727 → aspect
 */
export const addAspectMethod: MethodDefinition = {
  name: 'addAspect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'aspectKindUid', type: 'number', required: true, description: 'Kind UID of the aspect to attach' },
    { name: 'value', type: 'any', required: false, description: 'Quantified value (number or string)' },
    { name: 'scalarKind', type: 'number', required: false, description: 'Scalar kind UID (default: rational number)' },
    { name: 'unit', type: 'number', required: false, description: 'Unit of measure UID' },
    { name: 'unitName', type: 'string', required: false, description: 'Unit of measure name' },
    { name: 'qualification', type: 'number', required: false, description: 'Qualification entity UID (for qualified aspects)' },
    { name: 'name', type: 'string', required: false, description: 'Override name for the aspect entity' },
  ],
  description: 'Attach an aspect (property) to a physical object, creating classification and value/qualification facts',

  execute: async (ctx: MethodContext): Promise<MethodResult> => {
    const {
      aspectKindUid,
      value,
      scalarKind,
      unit,
      unitName,
      qualification,
      name,
    } = ctx.params as {
      aspectKindUid: number;
      value?: unknown;
      scalarKind?: number;
      unit?: number;
      unitName?: string;
      qualification?: number;
      name?: string;
    };

    if (!aspectKindUid) {
      throw new Error('addAspect requires aspectKindUid parameter');
    }

    const collectionUid = ctx.visibleCollections[0] ?? null;
    const createdFacts: number[] = [];

    // Resolve names for the aspect entity: {individual-name}-{aspect-kind-name}
    const aspectName = name ?? await resolveAspectName(ctx, aspectKindUid);

    // Step 1: Classification fact — create the aspect entity
    const classificationFact = await ctx.factService.submitBinaryFact({
      lh_object_uid: 1, // temp UID — service allocates real UID
      lh_object_name: aspectName,
      rel_type_uid: IS_CLASSIFIED_AS,
      rh_object_uid: aspectKindUid,
      collection_uid: collectionUid,
    });
    const aspectUid = classificationFact.lh_object_uid;
    createdFacts.push(classificationFact.fact_uid);

    if (value !== undefined) {
      // --- Quantified path ---
      const resolvedScalarKind = scalarKind ?? DEFAULT_SCALAR_KIND;

      // Step 2: Value qualification — create the value entity
      const valueFact = await ctx.factService.submitBinaryFact({
        lh_object_uid: 1, // temp UID
        lh_object_name: String(value),
        rel_type_uid: IS_QUALIFICATION_OF,
        rh_object_uid: resolvedScalarKind,
        collection_uid: collectionUid,
      });
      const valueUid = valueFact.lh_object_uid;
      createdFacts.push(valueFact.fact_uid);

      // Step 3: Has on scale as value — link aspect to value (with UOM)
      const scaleFact = await ctx.factService.submitBinaryFact({
        lh_object_uid: aspectUid,
        rel_type_uid: HAS_ON_SCALE_AS_VALUE,
        rh_object_uid: valueUid,
        uom_uid: unit ?? null,
        uom_name: unitName ?? '',
        collection_uid: collectionUid,
      });
      createdFacts.push(scaleFact.fact_uid);
    } else if (qualification !== undefined) {
      // --- Qualified path ---

      // Step 2: Is qualified as — link aspect to qualification
      const qualFact = await ctx.factService.submitBinaryFact({
        lh_object_uid: aspectUid,
        rel_type_uid: IS_QUALIFIED_AS,
        rh_object_uid: qualification,
        collection_uid: collectionUid,
      });
      createdFacts.push(qualFact.fact_uid);
    }

    // Final step: Has as aspect — link entity to aspect
    const relationFact = await ctx.factService.submitBinaryFact({
      lh_object_uid: ctx.entityUid,
      rel_type_uid: HAS_AS_ASPECT,
      rh_object_uid: aspectUid,
      collection_uid: collectionUid,
    });
    createdFacts.push(relationFact.fact_uid);

    return {
      createdFacts,
      entityUid: aspectUid,
    };
  },
};

/**
 * Build a default aspect name: "{individual-name}-{aspect-kind-name}".
 * Falls back to UID-based name if lookups return empty.
 */
async function resolveAspectName(
  ctx: MethodContext,
  aspectKindUid: number,
): Promise<string> {
  const [entityNames, kindNames] = await Promise.all([
    ctx.gellishBaseService.getNames(ctx.entityUid),
    ctx.gellishBaseService.getNames(aspectKindUid),
  ]);

  const entityName = entityNames?.[0] ?? String(ctx.entityUid);
  const kindName = kindNames?.[0] ?? String(aspectKindUid);

  return `${entityName}-${kindName}`;
}

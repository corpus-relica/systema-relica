import { MethodDefinition } from '../method-runtime.types';

/** PHYSICAL_OBJECT kind UID */
const PHYSICAL_OBJECT_UID = 730044;

/** Default scalar kind: rational number with two decimals */
const DEFAULT_SCALAR_KIND = 928234;

/**
 * addQuantitativeAspect — attach a quantitative aspect to a physical object.
 *
 * Creates:
 *   1. Classification fact: new aspect entity → 1225 → aspectKindUid
 *   2. Value qualification fact: new value entity → 1726 → scalarKind
 *   3. Scale-value fact: aspect → 5025 → value (with uom_uid/uom_name)
 *   4. Relation fact: entity → 1727 → aspect
 *
 * Note: scalarKind defaults to 928234 (rational number, 2 decimals) if not provided.
 */
export const addQuantitativeAspectMethod: MethodDefinition = {
  name: 'addQuantitativeAspect',
  kindUid: PHYSICAL_OBJECT_UID,
  params: [
    { name: 'aspectKindUid', type: 'number', required: true, description: 'Kind UID of the aspect to attach' },
    { name: 'valueStr', type: 'string', required: true, description: 'String representation of the value' },
    { name: 'scalarKind', type: 'number', required: false, description: `Scalar kind UID (default: ${DEFAULT_SCALAR_KIND})` },
    { name: 'unit', type: 'number', required: false, description: 'Unit of measure UID' },
    { name: 'unitName', type: 'string', required: false, description: 'Unit of measure name' },
  ],
  description: 'Attach a quantitative aspect (e.g., width=120cm) to a physical object',
  returns: [{ key: 'aspect', description: 'The created aspect entity' }],
  definition: `
let $aspect = new($entityName-$aspectKindName)
let $value = findOrNew($valueStr, 1726, $scalarKind)
let $entityRef = $entityUid.$entityName
let $aspectKindRef = $aspectKindUid.$aspectKindName
let $scalarKindRef = $scalarKind.$scalarKindName
let $uomRef = $unit.$unitName?
$aspect > 1225 > $aspectKindRef
$value > 1726 > $scalarKindRef
$aspect > 5025 > $value [uom=$uomRef]
$entityRef > 1727 > $aspect
return $aspect
`.trim(),
};

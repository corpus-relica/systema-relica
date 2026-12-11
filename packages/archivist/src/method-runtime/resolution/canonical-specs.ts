/**
 * Canonical Pull specs for the 12 quintessential type × nature combinations,
 * and one for a piece of information stored as a value (#1360).
 *
 * Each spec defines the graph traversal shape that Pull uses to hydrate
 * an entity into a rich semantic model. Adapted from SDK specs at:
 *   ~/Relica/dev/systema-relica-sdk/packages/backend/src/specs/
 *
 * Relation UIDs reference:
 *   1146 = is a specialization of
 *   1190 = is part of
 *   1225 = is classified as individual thing
 *   1273 = is described by information (and its cone: 5046, 5870)
 *   1281 = terminates at
 *   1384 = begins at
 *   1487 = is connected to
 *   1726 = is a qualification of
 *   1727 = has as aspect
 *   2850 = relation (root)
 *   4692 = is contained in
 *   4872 = occurrence during period
 *   4996 = is presenter of (carrier first)
 *   5020 = is qualified as
 *   5025 = has on scale as value
 *   5138 = is located in
 *   5448 = is in state
 *   5644 = has as participant
 */

import { PullSpec } from "../../pull/pull.types";
import { QuintessentialType, EntityNature } from "./resolution.types";

// =====================================================
// INDIVIDUAL SPECS
// =====================================================

/**
 * Individual Physical Object — connections, parts, whole, container, location, aspects, states.
 */
export const INDIVIDUAL_PHYSICAL_OBJECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "partial_definition" },
  connections: {
    _via: "1487",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
  connected: {
    _via: "1487",
    _array: true,
    _reverse: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
  },
  parts: {
    _via: "1190",
    _array: true,
    _reverse: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
  },
  whole: {
    _via: "1190",
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
  contained: {
    _via: "4692",
    _array: true,
    _reverse: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
  },
  containers: {
    _via: "4692",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
  location: {
    _via: "5138",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
  located: {
    _via: "5138",
    _array: true,
    _reverse: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
  },
  aspects: {
    _via: "1727",
    _array: true,
    uid: { _field: "rh_object_uid" },
    aspectKind: { _field: "rh_object_name" },
    value: {
      _via: "5025",
      _field: "rh_object_name",
    },
    uom: {
      _via: "5025",
      _field: "uom_name",
    },
  },
  states: {
    _via: "5448",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
};

/**
 * Individual Aspect — kind, value, UOM, qualification.
 */
export const INDIVIDUAL_ASPECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  value: {
    _via: "5025",
    name: { _field: "rh_object_name" },
    uom_name: { _field: "uom_name" },
    uom_uid: { _field: "uom_uid" },
    qualification: {
      _via: "1726",
      name: { _field: "rh_object_name" },
    },
  },
  qualification: {
    _via: "5020",
    name: { _field: "rh_object_name" },
  },
};

/**
 * Individual Occurrence — period, participants, information.
 */
export const INDIVIDUAL_OCCURRENCE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
  period: {
    _via: "4872",
    _type: ["1225", "2064"],
    name: { _field: "rh_object_name" },
    start_point: {
      _via: "1384",
      _type: ["1225", "550023"],
      name: { _field: "rh_object_name" },
      value: {
        _via: "5025",
        _field: "rh_object_name",
        // a value of a representation of time (Relica's "time in milliseconds" is one;
        // its own UID is seed-allocated, so the pull matches by lineage)
        _type: ["1726", "4690"],
      },
    },
    end_point: {
      _via: "1281",
      _type: ["1225", "550023"],
      name: { _field: "rh_object_name" },
      value: {
        _via: "5025",
        _field: "rh_object_name",
        // a value of a representation of time (Relica's "time in milliseconds" is one;
        // its own UID is seed-allocated, so the pull matches by lineage)
        _type: ["1726", "4690"],
      },
    },
  },
  participants: {
    _via: "5644",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
};

/**
 * Individual Role — context, player.
 */
export const INDIVIDUAL_ROLE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Individual Relation — direction, connected entities.
 */
export const INDIVIDUAL_RELATION_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Individual State — aspects, transitions, owner.
 */
export const INDIVIDUAL_STATE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
  aspects: {
    _via: "1727",
    _array: true,
    name: { _field: "rh_object_name" },
  },
  succession: {
    _via: "1199",
    name: { _field: "rh_object_name" },
  },
};

// =====================================================
// VALUE SPECS
// =====================================================

/**
 * A piece of information, stored as a value (#1121, #1186): its text, the
 * information kinds it is a value of, what it is about and what presents it
 * (#1360). Picked by the resolver for a value that dispatches as information,
 * not by category and nature. The root fields read its 1726 fact, which
 * holds the text (partial = the text). Subjects and carriers are read as
 * stored: subject first (`subject > 1273 cone > info`), carrier first
 * (`carrier > 4996 > info`), as every Relica writer stores them.
 */
export const INFORMATION_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  text: { _field: "partial_definition" },
  kinds: {
    _via: "1726",
    _array: true,
    uid: { _field: "rh_object_uid" },
    name: { _field: "rh_object_name" },
  },
  subjects: {
    _via: "1273",
    _cone: true,
    _reverse: true,
    _array: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
    relationUid: { _field: "rel_type_uid" },
    relation: { _field: "rel_type_name" },
  },
  carriers: {
    _via: "4996",
    _reverse: true,
    _array: true,
    uid: { _field: "lh_object_uid" },
    name: { _field: "lh_object_name" },
  },
};

// =====================================================
// KIND SPECS
// =====================================================

/**
 * Kind of Physical Object — subtypes, supertypes, instances, definition.
 */
export const KIND_PHYSICAL_OBJECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Kind of Aspect.
 */
export const KIND_ASPECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Kind of Occurrence.
 */
export const KIND_OCCURRENCE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Kind of Role.
 */
export const KIND_ROLE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Kind of Relation.
 */
export const KIND_RELATION_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

/**
 * Kind of State.
 */
export const KIND_STATE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

// =====================================================
// SPEC REGISTRY
// =====================================================

/**
 * Lookup table: (quintessentialType, nature) → Pull spec.
 */
const SPEC_MAP: Record<EntityNature, Record<QuintessentialType, PullSpec>> = {
  [EntityNature.INDIVIDUAL]: {
    [QuintessentialType.PHYSICAL_OBJECT]: INDIVIDUAL_PHYSICAL_OBJECT_SPEC,
    [QuintessentialType.ASPECT]: INDIVIDUAL_ASPECT_SPEC,
    [QuintessentialType.OCCURRENCE]: INDIVIDUAL_OCCURRENCE_SPEC,
    [QuintessentialType.ROLE]: INDIVIDUAL_ROLE_SPEC,
    [QuintessentialType.RELATION]: INDIVIDUAL_RELATION_SPEC,
    [QuintessentialType.STATE]: INDIVIDUAL_STATE_SPEC,
  },
  [EntityNature.KIND]: {
    [QuintessentialType.PHYSICAL_OBJECT]: KIND_PHYSICAL_OBJECT_SPEC,
    [QuintessentialType.ASPECT]: KIND_ASPECT_SPEC,
    [QuintessentialType.OCCURRENCE]: KIND_OCCURRENCE_SPEC,
    [QuintessentialType.ROLE]: KIND_ROLE_SPEC,
    [QuintessentialType.RELATION]: KIND_RELATION_SPEC,
    [QuintessentialType.STATE]: KIND_STATE_SPEC,
  },
};

/**
 * Get the canonical Pull spec for a given type and nature.
 */
export function getCanonicalSpec(
  quintType: QuintessentialType,
  nature: EntityNature,
): PullSpec {
  return SPEC_MAP[nature][quintType];
}

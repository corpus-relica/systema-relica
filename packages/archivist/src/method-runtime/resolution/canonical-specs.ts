import { PullSpec } from "../../pull/pull.types";
import { QuintessentialType, EntityNature } from "./resolution.types";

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

export const INDIVIDUAL_ROLE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const INDIVIDUAL_RELATION_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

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

export const KIND_PHYSICAL_OBJECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const KIND_ASPECT_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const KIND_OCCURRENCE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const KIND_ROLE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const KIND_RELATION_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

export const KIND_STATE_SPEC: PullSpec = {
  name: { _field: "lh_object_name" },
  description: { _field: "full_definition" },
};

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

export function getCanonicalSpec(
  quintType: QuintessentialType,
  nature: EntityNature,
): PullSpec {
  return SPEC_MAP[nature][quintType];
}

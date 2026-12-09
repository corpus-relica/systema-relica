import {
  getCanonicalSpec,
  INDIVIDUAL_PHYSICAL_OBJECT_SPEC,
  INDIVIDUAL_ASPECT_SPEC,
  INDIVIDUAL_OCCURRENCE_SPEC,
  INDIVIDUAL_ROLE_SPEC,
  INDIVIDUAL_RELATION_SPEC,
  INDIVIDUAL_STATE_SPEC,
  INFORMATION_SPEC,
  KIND_PHYSICAL_OBJECT_SPEC,
  KIND_ASPECT_SPEC,
  KIND_OCCURRENCE_SPEC,
  KIND_ROLE_SPEC,
  KIND_RELATION_SPEC,
  KIND_STATE_SPEC,
} from "../canonical-specs";
import { QuintessentialType, EntityNature } from "../resolution.types";

describe("canonical specs", () => {
  describe("getCanonicalSpec lookup", () => {
    const allTypes = Object.values(QuintessentialType);
    const allNatures = Object.values(EntityNature);

    it("should return a spec for every type × nature combination (12 total)", () => {
      for (const nature of allNatures) {
        for (const quintType of allTypes) {
          const spec = getCanonicalSpec(quintType, nature);
          expect(spec).toBeDefined();
          expect(typeof spec).toBe("object");
        }
      }
    });
  });

  describe("individual specs", () => {
    it("Physical Object: has connections, parts, whole, aspects, states", () => {
      const spec = INDIVIDUAL_PHYSICAL_OBJECT_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.connections).toBeDefined();
      expect((spec.connections as any)._via).toBe("1487");
      expect((spec.connections as any)._array).toBe(true);
      expect(spec.parts).toBeDefined();
      expect((spec.parts as any)._via).toBe("1190");
      expect(spec.whole).toBeDefined();
      expect(spec.aspects).toBeDefined();
      expect((spec.aspects as any)._via).toBe("1727");
      expect(spec.states).toBeDefined();
    });

    it("Aspect: has value (5025) and qualification (5020)", () => {
      const spec = INDIVIDUAL_ASPECT_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.value).toBeDefined();
      expect((spec.value as any)._via).toBe("5025");
      expect(spec.qualification).toBeDefined();
      expect((spec.qualification as any)._via).toBe("5020");
    });

    it("Occurrence: has period (4872) with start/end points, participants (5644)", () => {
      const spec = INDIVIDUAL_OCCURRENCE_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.period).toBeDefined();
      expect((spec.period as any)._via).toBe("4872");
      expect((spec.period as any).start_point).toBeDefined();
      expect((spec.period as any).start_point._via).toBe("1384");
      expect((spec.period as any).end_point).toBeDefined();
      expect((spec.period as any).end_point._via).toBe("1281");
      expect(spec.participants).toBeDefined();
      expect((spec.participants as any)._via).toBe("5644");
      expect((spec.participants as any)._array).toBe(true);
    });

    it("Role: has name and description", () => {
      const spec = INDIVIDUAL_ROLE_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.description).toEqual({ _field: "full_definition" });
    });

    it("Relation: has name and description", () => {
      const spec = INDIVIDUAL_RELATION_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.description).toEqual({ _field: "full_definition" });
    });

    it("State: has aspects (1727) and succession (1199)", () => {
      const spec = INDIVIDUAL_STATE_SPEC;
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.aspects).toBeDefined();
      expect((spec.aspects as any)._via).toBe("1727");
      expect(spec.succession).toBeDefined();
      expect((spec.succession as any)._via).toBe("1199");
    });
  });

  describe("kind specs", () => {
    const kindSpecs = [
      { name: "Physical Object", spec: KIND_PHYSICAL_OBJECT_SPEC },
      { name: "Aspect", spec: KIND_ASPECT_SPEC },
      { name: "Occurrence", spec: KIND_OCCURRENCE_SPEC },
      { name: "Role", spec: KIND_ROLE_SPEC },
      { name: "Relation", spec: KIND_RELATION_SPEC },
      { name: "State", spec: KIND_STATE_SPEC },
    ];

    it.each(kindSpecs)("$name: has name and description fields", ({ spec }) => {
      expect(spec.name).toEqual({ _field: "lh_object_name" });
      expect(spec.description).toEqual({ _field: "full_definition" });
    });
  });

  describe("piece of information spec (#1360)", () => {
    it("answers its name and its text, from its 1726 fact", () => {
      expect(INFORMATION_SPEC.name).toEqual({ _field: "lh_object_name" });
      expect(INFORMATION_SPEC.text).toEqual({ _field: "partial_definition" });
    });

    it("answers each kind it is a value of", () => {
      expect(INFORMATION_SPEC.kinds).toEqual({
        _via: "1726",
        _array: true,
        uid: { _field: "rh_object_uid" },
        name: { _field: "rh_object_name" },
      });
    });

    it("answers what it is about, subject first, along the 1273 cone, with each relation", () => {
      expect(INFORMATION_SPEC.subjects).toEqual({
        _via: "1273",
        _cone: true,
        _reverse: true,
        _array: true,
        uid: { _field: "lh_object_uid" },
        name: { _field: "lh_object_name" },
        relationUid: { _field: "rel_type_uid" },
        relation: { _field: "rel_type_name" },
      });
    });

    it("answers what presents it, carrier first (4996)", () => {
      expect(INFORMATION_SPEC.carriers).toEqual({
        _via: "4996",
        _reverse: true,
        _array: true,
        uid: { _field: "lh_object_uid" },
        name: { _field: "lh_object_name" },
      });
    });
  });
});

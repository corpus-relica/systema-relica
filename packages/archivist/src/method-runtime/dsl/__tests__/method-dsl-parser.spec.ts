import { parseMethodDSL } from "../method-dsl-parser";
import {
  DSLCallStep,
  DSLFactStep,
  DSLForEachStep,
  DSLGelQueryBinding,
  DSLGuardStep,
  DSLIfStep,
  DSLQueryBinding,
} from "../../method-runtime.types";

describe("parseMethodDSL", () => {
  describe("let bindings", () => {
    it("should parse a ref binding ($uid.$name)", () => {
      const result = parseMethodDSL(`
        let $entityRef = $entityUid.$entityName
        $entityRef > 1225 > $entityRef
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe("ref");
      if (binding.type === "ref") {
        expect(binding.name).toBe("$entityRef");
        expect(binding.uidVar).toBe("$entityUid");
        expect(binding.nameVar).toBe("$entityName");
      }
    });

    it("should parse a new() binding", () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$kindName)
        $aspect > 1225 > $aspect
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe("new");
      if (binding.type === "new") {
        expect(binding.name).toBe("$aspect");
        expect(binding.nameExpr).toBe("$entityName-$kindName");
        expect(binding.tempUid).toBe("1");
      }
    });

    it("should increment temp UIDs for multiple new() bindings", () => {
      const result = parseMethodDSL(`
        let $aspect = new($name1)
        let $value = new($name2)
        $aspect > 1225 > $value
      `);

      expect(result.bindings).toHaveLength(2);
      expect(
        result.bindings[0].type === "new" && result.bindings[0].tempUid,
      ).toBe("1");
      expect(
        result.bindings[1].type === "new" && result.bindings[1].tempUid,
      ).toBe("2");
    });

    it("allows 99 new things in one body and refuses a 100th (#1263)", () => {
      const lets = (n: number) =>
        Array.from({ length: n }, (_, i) => `let $t${i} = new($n${i})`).join(
          "\n",
        );
      const body = (n: number) => `${lets(n)}\n$t0 > 1225 > $t1`;

      const ok = parseMethodDSL(body(99));
      expect(ok.bindings[98].type === "new" && ok.bindings[98].tempUid).toBe(
        "99",
      );
      expect(() => parseMethodDSL(body(100))).toThrow(
        "A method body can make at most 99 new things",
      );
    });

    it("should not increment temp UIDs for ref bindings", () => {
      const result = parseMethodDSL(`
        let $ref1 = $uid1.$name1
        let $newOne = new($name)
        let $ref2 = $uid2.$name2
        let $newTwo = new($name)
        $ref1 > 1225 > $ref2
      `);

      const newBindings = result.bindings.filter((b) => b.type === "new");
      expect(newBindings[0].type === "new" && newBindings[0].tempUid).toBe("1");
      expect(newBindings[1].type === "new" && newBindings[1].tempUid).toBe("2");
    });

    it("should parse a str() binding with multi-var name expression (#699)", () => {
      const result = parseMethodDSL(`
        let $periodName = str($entityName - period in time)
        $periodName > 1225 > $periodName
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0];
      expect(binding.type).toBe("str");
      if (binding.type === "str") {
        expect(binding.name).toBe("$periodName");
        expect(binding.nameExpr).toBe("$entityName - period in time");
      }
    });

    it("should parse a str() binding with a single var (#699)", () => {
      const result = parseMethodDSL(`
        let $copy = str($entityName)
        $copy > 1225 > $copy
      `);

      const binding = result.bindings[0];
      expect(binding.type).toBe("str");
      if (binding.type === "str") {
        expect(binding.nameExpr).toBe("$entityName");
      }
    });

    it("should parse a str() binding with literal-only expression (#699)", () => {
      const result = parseMethodDSL(`
        let $literal = str(hello world)
        $literal > 1225 > $literal
      `);

      const binding = result.bindings[0];
      expect(binding.type).toBe("str");
      if (binding.type === "str") {
        expect(binding.nameExpr).toBe("hello world");
      }
    });

    it("should not increment temp UIDs for str() bindings (#699)", () => {
      const result = parseMethodDSL(`
        let $first = new($name)
        let $middle = str($name - tag)
        let $last = new($name)
        $first > 1225 > $last
      `);

      const newBindings = result.bindings.filter((b) => b.type === "new");
      expect(newBindings).toHaveLength(2);
      expect(newBindings[0].type === "new" && newBindings[0].tempUid).toBe("1");
      // If str() incorrectly incremented tempUid, this would be 3
      expect(newBindings[1].type === "new" && newBindings[1].tempUid).toBe("2");

      const strBindings = result.bindings.filter((b) => b.type === "str");
      expect(strBindings).toHaveLength(1);
    });
  });

  describe("first() bindings (#738)", () => {
    it("should parse let $head = first($queryRef)", () => {
      const result = parseMethodDSL(`
        let $q = query: $entityUid > 1260 > *
        let $head = first($q)
        $head > 1225 > $head
      `);

      expect(result.bindings).toHaveLength(2);
      const binding = result.bindings[1];
      expect(binding.type).toBe("firstElement");
      if (binding.type === "firstElement") {
        expect(binding.name).toBe("$head");
        expect(binding.sourceRef).toBe("$q");
      }
    });

    it("should parse first() on a destructured entity array", () => {
      const result = parseMethodDSL(`
        let [$f, $entities] = query: $entityUid > 5448 > *
        let $occupant = first($entities)
        $occupant > 1225 > $occupant
      `);

      expect(result.bindings).toHaveLength(2);
      const binding = result.bindings[1];
      expect(binding.type).toBe("firstElement");
      if (binding.type === "firstElement") {
        expect(binding.name).toBe("$occupant");
        expect(binding.sourceRef).toBe("$entities");
      }
    });

    it("should not increment temp UIDs for first() bindings", () => {
      const result = parseMethodDSL(`
        let $a = new($name)
        let $head = first($q)
        let $b = new($name)
        $a > 1225 > $b
      `);

      const newBindings = result.bindings.filter((b) => b.type === "new");
      expect(newBindings).toHaveLength(2);
      expect(newBindings[0].type === "new" && newBindings[0].tempUid).toBe("1");
      expect(newBindings[1].type === "new" && newBindings[1].tempUid).toBe("2");
    });

    it("should not confuse first() binding with fact-capture", () => {
      const dsl = `
let $head = first($q)
$head > 1225 > $head
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe("firstElement");
      expect(parsed.steps).toHaveLength(1);
      expect(parsed.steps[0].type).toBe("fact");
    });

    it("should throw on first() with empty parens", () => {
      expect(() =>
        parseMethodDSL(`
          let $head = first()
          $head > 1225 > $head
        `),
      ).toThrow("Invalid let expression");
    });

    it("should throw on first() with non-$ argument", () => {
      expect(() =>
        parseMethodDSL(`
          let $head = first(notARef)
          $head > 1225 > $head
        `),
      ).toThrow("Invalid let expression");
    });
  });

  describe("last() bindings (#759)", () => {
    it("should parse let $tail = last($queryRef)", () => {
      const result = parseMethodDSL(`
        let $q = query: $entityUid > 1260 > *
        let $tail = last($q)
        $tail > 1225 > $tail
      `);

      expect(result.bindings).toHaveLength(2);
      const binding = result.bindings[1];
      expect(binding.type).toBe("lastElement");
      if (binding.type === "lastElement") {
        expect(binding.name).toBe("$tail");
        expect(binding.sourceRef).toBe("$q");
      }
    });

    it("should parse last() on a destructured entity array", () => {
      const result = parseMethodDSL(`
        let [$f, $entities] = query: $entityUid > 5448 > *
        let $latest = last($entities)
        $latest > 1225 > $latest
      `);

      expect(result.bindings).toHaveLength(2);
      const binding = result.bindings[1];
      expect(binding.type).toBe("lastElement");
      if (binding.type === "lastElement") {
        expect(binding.name).toBe("$latest");
        expect(binding.sourceRef).toBe("$entities");
      }
    });

    it("should not increment temp UIDs for last() bindings", () => {
      const result = parseMethodDSL(`
        let $a = new($name)
        let $tail = last($q)
        let $b = new($name)
        $a > 1225 > $b
      `);

      const newBindings = result.bindings.filter((b) => b.type === "new");
      expect(newBindings).toHaveLength(2);
      expect(newBindings[0].type === "new" && newBindings[0].tempUid).toBe("1");
      expect(newBindings[1].type === "new" && newBindings[1].tempUid).toBe("2");
    });

    it("should not confuse last() binding with fact-capture", () => {
      const dsl = `
let $tail = last($q)
$tail > 1225 > $tail
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe("lastElement");
      expect(parsed.steps).toHaveLength(1);
      expect(parsed.steps[0].type).toBe("fact");
    });

    it("should throw on last() with empty parens", () => {
      expect(() =>
        parseMethodDSL(`
          let $tail = last()
          $tail > 1225 > $tail
        `),
      ).toThrow("Invalid let expression");
    });

    it("should throw on last() with non-$ argument", () => {
      expect(() =>
        parseMethodDSL(`
          let $tail = last(notARef)
          $tail > 1225 > $tail
        `),
      ).toThrow("Invalid let expression");
    });
  });

  describe("fact steps", () => {
    it('should parse a basic fact step with type "fact"', () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        $lh > 1225 > $lh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "fact",
        lhRef: "$lh",
        relUid: "1225",
        rhRef: "$lh",
        metadata: {},
      });
    });

    it("should parse bracket metadata", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 5025 > $rh [uom=$uomRef]
      `);

      const step = result.steps[0];
      expect(step.type).toBe("fact");
      if (step.type === "fact") {
        expect(step.metadata).toEqual({ uom: "$uomRef" });
      }
    });

    it("should parse multiple bracket metadata keys", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 5025 > $rh [uom=$uomRef, lhRole=$roleRef]
      `);

      const step = result.steps[0];
      expect(step.type).toBe("fact");
      if (step.type === "fact") {
        expect(step.metadata).toEqual({
          uom: "$uomRef",
          lhRole: "$roleRef",
        });
      }
    });
  });

  describe("full method definitions", () => {
    it("should parse addQualifiedAspect definition", () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$aspectKindName)
        let $entityRef = $entityUid.$entityName
        let $aspectKindRef = $aspectKindUid.$aspectKindName
        let $qualificationRef = $qualificationUid.$qualificationName
        $aspect > 1225 > $aspectKindRef
        $aspect > 5020 > $qualificationRef
        $entityRef > 1727 > $aspect
      `);

      expect(result.bindings).toHaveLength(4);
      expect(result.steps).toHaveLength(3);
      expect(result.steps.every((s) => s.type === "fact")).toBe(true);
      const factSteps = result.steps.filter(
        (s): s is DSLFactStep => s.type === "fact",
      );
      expect(factSteps[0].relUid).toBe("1225");
      expect(factSteps[1].relUid).toBe("5020");
      expect(factSteps[2].relUid).toBe("1727");
    });

    it("should parse addQuantitativeAspect definition", () => {
      const result = parseMethodDSL(`
        let $aspect = new($entityName-$aspectKindName)
        let $value = new($valueStr)
        let $entityRef = $entityUid.$entityName
        let $aspectKindRef = $aspectKindUid.$aspectKindName
        let $scalarKindRef = $scalarKind.$scalarKindName
        let $uomRef = $unit.$unitName
        $aspect > 1225 > $aspectKindRef
        $value > 1726 > $scalarKindRef
        $aspect > 5025 > $value [uom=$uomRef]
        $entityRef > 1727 > $aspect
      `);

      expect(result.bindings).toHaveLength(6);
      expect(result.steps).toHaveLength(4);
      const factSteps = result.steps.filter(
        (s): s is DSLFactStep => s.type === "fact",
      );
      expect(factSteps[2].metadata).toEqual({ uom: "$uomRef" });
    });
  });

  describe("deprecate steps", () => {
    it("should parse a deprecate step", () => {
      const result = parseMethodDSL(`
        deprecate: $factUid
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "deprecate",
        factRef: "$factUid",
      });
    });

    it("should parse multiple deprecate steps", () => {
      const result = parseMethodDSL(`
        deprecate: $fact1
        deprecate: $fact2
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0]).toEqual({ type: "deprecate", factRef: "$fact1" });
      expect(result.steps[1]).toEqual({ type: "deprecate", factRef: "$fact2" });
    });

    it("should parse mixed fact and deprecate steps in definition order", () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        $ref > 1727 > $ref
      `);

      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe("fact");
      expect(result.steps[1].type).toBe("deprecate");
      expect(result.steps[2].type).toBe("fact");
    });

    it("should preserve definition order: fact, deprecate, fact", () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        $ref > 5020 > $ref
      `);

      expect(result.steps).toHaveLength(3);
      // Verify exact order and types
      const step0 = result.steps[0];
      expect(step0.type).toBe("fact");
      if (step0.type === "fact") expect(step0.relUid).toBe("1225");

      expect(result.steps[1]).toEqual({
        type: "deprecate",
        factRef: "$oldFact",
      });

      const step2 = result.steps[2];
      expect(step2.type).toBe("fact");
      if (step2.type === "fact") expect(step2.relUid).toBe("5020");
    });

    it("should parse deprecate-only method (no fact steps)", () => {
      const result = parseMethodDSL(`
        deprecate: $factUid
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe("deprecate");
    });

    it("should throw on deprecate without $ref", () => {
      expect(() => parseMethodDSL("deprecate:")).toThrow(
        "requires a $reference",
      );
    });

    it("should throw on deprecate with non-$ref", () => {
      expect(() => parseMethodDSL("deprecate: 12345")).toThrow(
        "must start with $",
      );
    });
  });

  describe("delete steps", () => {
    it("should parse a delete step", () => {
      const result = parseMethodDSL(`
        delete: $entityUid
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "delete",
        entityRef: "$entityUid",
      });
    });

    it("should parse multiple delete steps", () => {
      const result = parseMethodDSL(`
        delete: $entity1
        delete: $entity2
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0]).toEqual({
        type: "delete",
        entityRef: "$entity1",
      });
      expect(result.steps[1]).toEqual({
        type: "delete",
        entityRef: "$entity2",
      });
    });

    it("should parse mixed fact, deprecate, and delete steps in definition order", () => {
      const result = parseMethodDSL(`
        let $ref = $uid.$name
        $ref > 1225 > $ref
        deprecate: $oldFact
        delete: $obsoleteEntity
        $ref > 1727 > $ref
      `);

      expect(result.steps).toHaveLength(4);
      expect(result.steps[0].type).toBe("fact");
      expect(result.steps[1].type).toBe("deprecate");
      expect(result.steps[2].type).toBe("delete");
      expect(result.steps[3].type).toBe("fact");
    });

    it("should parse delete-only method (no other steps)", () => {
      const result = parseMethodDSL(`
        delete: $entityUid
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe("delete");
    });

    it("should throw on delete without $ref", () => {
      expect(() => parseMethodDSL("delete:")).toThrow("requires a $reference");
    });

    it("should throw on delete with non-$ref", () => {
      expect(() => parseMethodDSL("delete: 12345")).toThrow(
        "must start with $",
      );
    });
  });

  describe("error handling", () => {
    it("should throw on empty definition (no steps)", () => {
      expect(() => parseMethodDSL("let $x = $y.$z")).toThrow(
        "at least one step",
      );
    });

    it("should throw on invalid let expression", () => {
      expect(() => parseMethodDSL("let $x = invalid\n$x > 1 > $x")).toThrow(
        "Invalid let expression",
      );
    });

    it("should throw on missing = in let", () => {
      expect(() => parseMethodDSL("let $x $y.$z\n$x > 1 > $x")).toThrow(
        "missing =",
      );
    });

    it("should throw on non-numeric relation UID", () => {
      expect(() => parseMethodDSL("let $x = $y.$z\n$x > abc > $x")).toThrow(
        "numeric UID",
      );
    });

    it("should throw on fact step without 3 parts", () => {
      expect(() => parseMethodDSL("let $x = $y.$z\n$x > 1225")).toThrow(
        "exactly 3 parts",
      );
    });

    it("should skip comment lines", () => {
      const result = parseMethodDSL(`
        # This is a comment
        let $ref = $uid.$name
        # Another comment
        $ref > 1225 > $ref
      `);

      expect(result.bindings).toHaveLength(1);
      expect(result.steps).toHaveLength(1);
    });
  });

  describe("query bindings", () => {
    it("should parse a query binding with wildcard on rh", () => {
      const result = parseMethodDSL(`
        let $connections = query: $entity > 1487 > *
        deprecate: $connections
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.name).toBe("$connections");
      expect(binding.pattern.lh).toBe("$entity");
      expect(binding.pattern.relUid).toBe("1487");
      expect(binding.pattern.rh).toBe("*");
    });

    it("should parse a query binding with wildcard on lh", () => {
      const result = parseMethodDSL(`
        let $classifiedEntities = query: * > 1225 > $kind
        deprecate: $classifiedEntities
      `);

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.name).toBe("$classifiedEntities");
      expect(binding.pattern.lh).toBe("*");
      expect(binding.pattern.relUid).toBe("1225");
      expect(binding.pattern.rh).toBe("$kind");
    });

    it("should parse query binding mixed with ref bindings and fact steps", () => {
      const result = parseMethodDSL(`
        let $entityRef = $entityUid.$entityName
        let $parts = query: $entityRef > 1260 > *
        $entityRef > 1225 > $entityRef
      `);

      expect(result.bindings).toHaveLength(2);
      expect(result.bindings[0].type).toBe("ref");
      expect(result.bindings[1].type).toBe("query");
      expect(result.steps).toHaveLength(1);
    });

    it("should error when both sides are wildcards", () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: * > 1225 > *
          deprecate: $x
        `),
      ).toThrow("wildcards on both sides");
    });

    it("should parse a trailing [lhName=$param] filter (#892)", () => {
      const result = parseMethodDSL(`
        let $existing = query: $self > 1981 > $self [lhName=$phrase]
        deprecate: $existing
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.pattern.lh).toBe("$self");
      expect(binding.pattern.relUid).toBe("1981");
      expect(binding.pattern.rh).toBe("$self");
      expect(binding.lhNameFilter).toBe("$phrase");
    });

    it("should leave lhNameFilter unset when no bracket filter is present", () => {
      const result = parseMethodDSL(`
        let $x = query: $a > 1225 > *
        deprecate: $x
      `);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.lhNameFilter).toBeUndefined();
    });

    it("should parse the exact-match relation modifier =UID (#899)", () => {
      const result = parseMethodDSL(`
        let $periods = query: $entityRef > =4872 > *
        deprecate: $periods
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.pattern.lh).toBe("$entityRef");
      expect(binding.pattern.relUid).toBe("4872"); // '=' stripped before parse
      expect(binding.pattern.relExact).toBe(true);
      expect(binding.pattern.rh).toBe("*");
    });

    it("should parse =$paramName in the relation slot (#899)", () => {
      const result = parseMethodDSL(`
        let $x = query: $a > =$relUid > *
        deprecate: $x
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.pattern.relUid).toBe("$relUid");
      expect(binding.pattern.relExact).toBe(true);
    });

    it("should leave relExact unset for a bare relation UID", () => {
      const result = parseMethodDSL(`
        let $x = query: $a > 1225 > *
        deprecate: $x
      `);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.pattern.relExact).toBeUndefined();
    });

    it("should parse query when both sides are refs", () => {
      const result = parseMethodDSL(`
        let $x = query: $a > 1225 > $b
        deprecate: $dummyFact
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.pattern).toEqual({ lh: "$a", relUid: "1225", rh: "$b" });
    });

    it("should error when rel_type is not numeric", () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: $a > foo > *
          deprecate: $x
        `),
      ).toThrow("numeric UID");
    });

    it("should error when non-wildcard lh side is not a $ref", () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: 12345 > 1225 > *
          deprecate: $x
        `),
      ).toThrow("$reference");
    });

    it("should error when non-wildcard rh side is not a $ref", () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: * > 1225 > 12345
          deprecate: $x
        `),
      ).toThrow("$reference");
    });

    it("should error when both fixed sides are not $refs", () => {
      expect(() =>
        parseMethodDSL(`
          let $x = query: 12345 > 1225 > 67890
          deprecate: $x
        `),
      ).toThrow("$reference");
    });

    it("should parse query with context variable ($entityUid)", () => {
      const result = parseMethodDSL(`
        let $aspects = query: $entityUid > 1727 > *
        deprecate: $aspects
      `);

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.pattern.lh).toBe("$entityUid");
    });
  });

  describe("guard steps", () => {
    it("should parse guard: $ref exists", () => {
      const result = parseMethodDSL(
        "guard: $oldState exists\ndeprecate: $factUid",
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("exists");
      expect(guard.condition.ref).toBe("$oldState");
    });

    it("should parse guard with query result ref", () => {
      const result = parseMethodDSL(
        "let $connections = query: $entity > 1487 > *\nguard: $connections exists\ndeprecate: $factUid",
      );
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.ref).toBe("$connections");
    });

    it("should throw on empty guard condition", () => {
      expect(() => parseMethodDSL("guard:\n$a > 1 > $b")).toThrow(
        "Guard step requires a condition",
      );
    });

    it("should throw on missing exists keyword", () => {
      expect(() => parseMethodDSL("guard: $ref\n$a > 1 > $b")).toThrow(
        "missing 'exists', 'not_exists', 'numeric', 'not_numeric' or 'gte' keyword",
      );
    });

    it("should throw on missing $reference before exists", () => {
      expect(() => parseMethodDSL("guard: exists\n$a > 1 > $b")).toThrow(
        "missing $reference before keyword",
      );
    });

    it("should throw when ref does not start with $", () => {
      expect(() => parseMethodDSL("guard: badRef exists\n$a > 1 > $b")).toThrow(
        "Guard reference must start with $",
      );
    });

    it("should parse guard among mixed bindings and steps", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "let $old = query: $entityRef > 1487 > *",
          "guard: $old exists",
          "deprecate: $factUid",
          "$entityRef > 1260 > $partRef",
        ].join("\n"),
      );
      expect(result.bindings).toHaveLength(2);
      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe("guard");
      expect(result.steps[1].type).toBe("deprecate");
      expect(result.steps[2].type).toBe("fact");
    });

    it("should allow guard as the only step", () => {
      const result = parseMethodDSL("guard: $ref exists");
      expect(result.steps).toHaveLength(1);
      expect(result.steps[0].type).toBe("guard");
    });

    it("should parse guard: $ref not_exists", () => {
      const result = parseMethodDSL(
        "guard: $hasEnd not_exists\ndeprecate: $factUid",
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("not_exists");
      expect(guard.condition.ref).toBe("$hasEnd");
    });

    it("should parse guard not_exists with query result ref", () => {
      const result = parseMethodDSL(
        "let $connections = query: $entity > 1487 > *\nguard: $connections not_exists\ndeprecate: $factUid",
      );
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("not_exists");
      expect(guard.condition.ref).toBe("$connections");
    });

    it("should throw on missing $reference before not_exists", () => {
      expect(() => parseMethodDSL("guard: not_exists\n$a > 1 > $b")).toThrow(
        "missing $reference before keyword",
      );
    });

    it("should parse guard: $ref numeric", () => {
      const result = parseMethodDSL(
        "guard: $valueStr numeric\ndeprecate: $factUid",
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("numeric");
      expect(guard.condition.ref).toBe("$valueStr");
    });

    it("should parse guard: $ref not_numeric", () => {
      const result = parseMethodDSL(
        "guard: $valueStr not_numeric\ndeprecate: $factUid",
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("not_numeric");
      expect(guard.condition.ref).toBe("$valueStr");
    });

    it("should throw on missing $reference before numeric", () => {
      expect(() => parseMethodDSL("guard: numeric\n$a > 1 > $b")).toThrow(
        "missing $reference before keyword",
      );
    });

    it("should parse guard: $a gte $b (#1015 two-value ordering)", () => {
      const result = parseMethodDSL(
        "guard: $dueMs gte $fromMs\ndeprecate: $factUid",
      );
      expect(result.steps).toHaveLength(2);
      const guard = result.steps[0] as DSLGuardStep;
      expect(guard.type).toBe("guard");
      expect(guard.condition.kind).toBe("gte");
      expect((guard.condition as any).ref).toBe("$dueMs");
      expect((guard.condition as any).compareRef).toBe("$fromMs");
    });

    it("should throw on missing $reference before gte", () => {
      expect(() => parseMethodDSL("guard: gte\n$a > 1 > $b")).toThrow(
        "missing $reference before keyword",
      );
    });

    it("should throw on gte with a non-$ right-hand side", () => {
      expect(() =>
        parseMethodDSL("guard: $dueMs gte 100\n$a > 1 > $b"),
      ).toThrow("Invalid guard condition");
    });
  });

  describe("destructured query bindings", () => {
    it("should parse let [$f, $e] = query: ... form", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "deprecate: $dummy",
        ].join("\n"),
      );

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.destructuredNames).toEqual(["$fuid", "$entity"]);
      expect(binding.pattern.lh).toBe("$entityUid");
      expect(binding.pattern.relUid).toBe("1260");
      expect(binding.pattern.rh).toBe("*");
    });

    it("should parse destructured query with lh wildcard", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: * > 1225 > $kindUid",
          "deprecate: $dummy",
        ].join("\n"),
      );

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.destructuredNames).toEqual(["$fuid", "$entity"]);
      expect(binding.pattern.lh).toBe("*");
      expect(binding.pattern.rh).toBe("$kindUid");
    });

    it("should preserve non-destructured query form (backward compat)", () => {
      const result = parseMethodDSL(
        [
          "let $connections = query: $entityUid > 1487 > *",
          "deprecate: $dummy",
        ].join("\n"),
      );

      const binding = result.bindings[0] as DSLQueryBinding;
      expect(binding.type).toBe("query");
      expect(binding.name).toBe("$connections");
      expect(binding.destructuredNames).toBeUndefined();
    });

    it("should error on destructured let with non-query expression", () => {
      expect(() =>
        parseMethodDSL(
          ["let [$a, $b] = $uid.$name", "deprecate: $dummy"].join("\n"),
        ),
      ).toThrow("only supports query");
    });

    it("should coexist with non-destructured bindings", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "let [$fuid, $entity] = query: $entityRef > 1260 > *",
          "deprecate: $dummy",
        ].join("\n"),
      );

      expect(result.bindings).toHaveLength(2);
      expect(result.bindings[0].type).toBe("ref");
      expect(result.bindings[1].type).toBe("query");
      expect((result.bindings[1] as DSLQueryBinding).destructuredNames).toEqual(
        ["$fuid", "$entity"],
      );
    });
  });

  describe("for_each steps", () => {
    it("should parse basic for_each with two collections", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "for_each $f, $e in $fuid, $entity:",
          "  deprecate: $f",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLForEachStep;
      expect(step.type).toBe("for_each");
      expect(step.loopVars).toEqual(["$f", "$e"]);
      expect(step.collections).toEqual(["$fuid", "$entity"]);
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe("deprecate");
    });

    it("should parse for_each with single collection", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "for_each $f in $fuid:",
          "  deprecate: $f",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.loopVars).toEqual(["$f"]);
      expect(step.collections).toEqual(["$fuid"]);
    });

    it("should parse for_each with three collections", () => {
      const result = parseMethodDSL(
        [
          "let [$fuidA, $entityA] = query: $entityUid > 1260 > *",
          "let [$fuidB, $entityB] = query: $entityUid > 1487 > *",
          "for_each $fa, $ea, $fb in $fuidA, $entityA, $fuidB:",
          "  deprecate: $fa",
          "  deprecate: $fb",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.loopVars).toEqual(["$fa", "$ea", "$fb"]);
      expect(step.collections).toEqual(["$fuidA", "$entityA", "$fuidB"]);
      expect(step.body).toHaveLength(2);
    });

    it("should parse for_each with multiple body steps", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "let $kindRef = $kindUid.$kindName",
          "for_each $f, $e in $fuid, $entity:",
          "  deprecate: $f",
          "  $e > 1225 > $kindRef",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe("deprecate");
      expect(step.body[1].type).toBe("fact");
    });

    it("should parse for_each with guard in body", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "for_each $f, $e in $fuid, $entity:",
          "  guard: $e exists",
          "  deprecate: $f",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe("guard");
      expect(step.body[1].type).toBe("deprecate");
    });

    it("should parse for_each mixed with other top-level steps", () => {
      const result = parseMethodDSL(
        [
          "let $ref = $uid.$name",
          "let [$fuid, $entity] = query: $ref > 1260 > *",
          "$ref > 1225 > $ref",
          "for_each $f, $e in $fuid, $entity:",
          "  deprecate: $f",
          "deprecate: $otherFact",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(3);
      expect(result.steps[0].type).toBe("fact");
      expect(result.steps[1].type).toBe("for_each");
      expect(result.steps[2].type).toBe("deprecate");
    });

    it("should error when loop var count does not match collection count", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f in $fuid, $entity:",
            "  deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow("loop variable count (1) must match collection count (2)");
    });

    it("should error on missing in keyword", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f, $e $fuid, $entity:",
            "  deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow("Invalid for_each syntax");
    });

    it("should error on missing colon", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f, $e in $fuid, $entity",
            "  deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow("Invalid for_each syntax");
    });

    it("should error on empty body", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f, $e in $fuid, $entity:",
            "deprecate: $otherFact",
          ].join("\n"),
        ),
      ).toThrow("body must contain at least one step");
    });

    it("should error on non-$ loop variable", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each f, $e in $fuid, $entity:",
            "  deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow("loop variable must start with $");
    });

    it("should error on non-$ collection reference", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f, $e in fuid, $entity:",
            "  deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow("collection reference must start with $");
    });

    it("should error on nested for_each", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$fuid, $entity] = query: $entityUid > 1260 > *",
            "for_each $f, $e in $fuid, $entity:",
            "  for_each $x in $fuid:",
            "    deprecate: $x",
          ].join("\n"),
        ),
      ).toThrow("Nested for_each is not supported");
    });

    it("should parse for_each with tab-indented body", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "for_each $f, $e in $fuid, $entity:",
          "\tdeprecate: $f",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(1);
    });

    it("should parse for_each with delete step in body", () => {
      const result = parseMethodDSL(
        [
          "let [$fuid, $entity] = query: $entityUid > 1260 > *",
          "for_each $f, $e in $fuid, $entity:",
          "  delete: $e",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLForEachStep;
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe("delete");
    });
  });

  describe("fact-capture step", () => {
    it("should parse let $f = $a > 1487 > $b as factCapture step", () => {
      const dsl = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $f = $a > 1487 > $b
return $f
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(2); // only ref bindings
      expect(parsed.steps).toHaveLength(2); // factCapture + return
      const step = parsed.steps[0];
      expect(step.type).toBe("factCapture");
      expect((step as any).varName).toBe("$f");
      expect((step as any).lhRef).toBe("$a");
      expect((step as any).relUid).toBe("1487");
      expect((step as any).rhRef).toBe("$b");
      expect((step as any).metadata).toEqual({});
    });

    it("should parse fact-capture with bracket metadata", () => {
      const dsl = `
let $a = $aUid.$aName
let $b = $bUid.$bName
let $uom = $uomUid.$uomName
let $f = $a > 5025 > $b [uom=$uom]
`.trim();
      const parsed = parseMethodDSL(dsl);
      const step = parsed.steps[0];
      expect(step.type).toBe("factCapture");
      expect((step as any).metadata).toEqual({ uom: "$uom" });
    });

    it("should not confuse ref binding with fact-capture", () => {
      const dsl = `
let $ref = $uid.$name
$ref > 1225 > $ref
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe("ref");
      expect(parsed.steps).toHaveLength(1);
      expect(parsed.steps[0].type).toBe("fact");
    });

    it("should not confuse new() binding with fact-capture", () => {
      const dsl = `
let $e = new(TestEntity)
$e > 1225 > $e
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe("new");
    });

    it("should not confuse query binding with fact-capture", () => {
      const dsl = `
let $q = query: $a > 1225 > *
$a > 1487 > $a
`.trim();
      const parsed = parseMethodDSL(dsl);
      expect(parsed.bindings).toHaveLength(1);
      expect(parsed.bindings[0].type).toBe("query");
    });
  });

  describe("return statement", () => {
    it("should parse single return ref with auto-key from variable name", () => {
      const dsl = `
let $entity = new(test)
$entity > 1225 > $entity
return $entity
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe("return");
      expect((returnStep as any).entries).toEqual([
        { key: "entity", ref: "$entity" },
      ]);
    });

    it("should parse multiple return refs with auto-keys", () => {
      const dsl = `
let $a = new(a)
let $b = new(b)
$a > 1225 > $b
return $a, $b
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe("return");
      expect((returnStep as any).entries).toEqual([
        { key: "a", ref: "$a" },
        { key: "b", ref: "$b" },
      ]);
    });

    it("should parse block-form return with explicit keys", () => {
      const dsl = `
let $a = new(a)
let $b = new(b)
$a > 1225 > $b
return:
  toState: $a
  viaOccurrence: $b
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe("return");
      expect((returnStep as any).entries).toEqual([
        { key: "toState", ref: "$a" },
        { key: "viaOccurrence", ref: "$b" },
      ]);
    });

    it("should parse block-form return with single key", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return:
  state: $a
`.trim();
      const parsed = parseMethodDSL(dsl);
      const returnStep = parsed.steps[parsed.steps.length - 1];
      expect(returnStep.type).toBe("return");
      expect((returnStep as any).entries).toEqual([
        { key: "state", ref: "$a" },
      ]);
    });

    it("should reject return without $ref", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return notARef
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow(
        "Return reference must start with $",
      );
    });

    it("should reject block-form entry without $ref value", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return:
  state: notARef
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow(
        "Return block value must start with $",
      );
    });

    it("should reject block-form entry without colon separator", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return:
  $a
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow(
        'Return block entry must be "key: $ref"',
      );
    });

    it("should reject empty block-form return", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return:
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow(
        "Return block must contain at least one key",
      );
    });

    it("should reject empty return", () => {
      const dsl = `
let $a = new(a)
$a > 1225 > $a
return
`.trim();
      expect(() => parseMethodDSL(dsl)).toThrow();
    });
  });

  describe("invoke steps", () => {
    it("should parse a top-level invoke with no extra args", () => {
      const result = parseMethodDSL(`
        invoke: create($kindRef)
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "call",
        targetRef: "$kindRef",
        methodName: "create",
        args: {},
      } as DSLCallStep);
    });

    it("should parse a top-level invoke with one keyword arg", () => {
      const result = parseMethodDSL(`
        invoke: create($kindRef, name=$nameRef)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.type).toBe("call");
      expect(step.methodName).toBe("create");
      expect(step.targetRef).toBe("$kindRef");
      expect(step.args).toEqual({ name: "$nameRef" });
      expect(step.varName).toBeUndefined();
    });

    it("should parse a top-level invoke with multiple keyword args", () => {
      const result = parseMethodDSL(`
        invoke: addAspect($entityRef, aspectKindUid=$kindRef, name=$nameRef)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.args).toEqual({
        aspectKindUid: "$kindRef",
        name: "$nameRef",
      });
    });

    it("should parse a let-capture invoke with no extra args", () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($periodKindRef)
      `);

      expect(result.bindings).toHaveLength(0);
      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLCallStep;
      expect(step).toEqual({
        type: "call",
        varName: "$period",
        targetRef: "$periodKindRef",
        methodName: "create",
        args: {},
      });
    });

    it("should parse a let-capture invoke with args", () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($periodKindRef, name=$periodName)
      `);

      const step = result.steps[0] as DSLCallStep;
      expect(step.varName).toBe("$period");
      expect(step.methodName).toBe("create");
      expect(step.targetRef).toBe("$periodKindRef");
      expect(step.args).toEqual({ name: "$periodName" });
    });

    it("should preserve ordering when invoke is followed by a fact step", () => {
      const result = parseMethodDSL(`
        let $period = invoke: create($kindRef)
        $period > 1225 > $kindRef
      `);

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe("call");
      expect(result.steps[1].type).toBe("fact");
    });

    it("should parse an invoke step inside a for_each body", () => {
      const result = parseMethodDSL(`
        let $entities = query: $root > 1225 > *
        for_each $entity in $entities:
          invoke: finalize($entity)
      `);

      expect(result.steps).toHaveLength(1);
      const forStep = result.steps[0] as DSLForEachStep;
      expect(forStep.type).toBe("for_each");
      expect(forStep.body).toHaveLength(1);
      expect(forStep.body[0]).toEqual({
        type: "call",
        targetRef: "$entity",
        methodName: "finalize",
        args: {},
      } as DSLCallStep);
    });

    it("should parse a let-capture invoke inside a for_each body", () => {
      const result = parseMethodDSL(`
        let $kinds = query: $root > 1225 > *
        for_each $kind in $kinds:
          let $instance = invoke: create($kind)
      `);

      const forStep = result.steps[0] as DSLForEachStep;
      const bodyStep = forStep.body[0] as DSLCallStep;
      expect(bodyStep.type).toBe("call");
      expect(bodyStep.varName).toBe("$instance");
      expect(bodyStep.targetRef).toBe("$kind");
      expect(bodyStep.methodName).toBe("create");
    });

    it("should reject a non-$ target ref", () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create(kindRef, name=$nameRef)
        `),
      ).toThrow(/Invalid invoke step/);
    });

    it("should reject a non-$ arg value", () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create($kindRef, name=nameRef)
        `),
      ).toThrow(/Invalid invoke arg/);
    });

    it("should accept a bare numeric UID literal arg (resolved @{N} seed token — #790/#821)", () => {
      const result = parseMethodDSL(`
        invoke: addInvolvement($occ, objectUid=$personUid, involvementRelUid=1000001154)
      `);
      const step = result.steps[0] as DSLCallStep;
      expect(step.args).toEqual({
        objectUid: "$personUid",
        involvementRelUid: "1000001154",
      });
    });

    it("should reject malformed invoke missing parentheses", () => {
      expect(() =>
        parseMethodDSL(`
          invoke: create $kindRef
        `),
      ).toThrow(/Invalid invoke step/);
    });

    it("should reject an unknown let-form inside a for_each body", () => {
      // Only invoke-capture lets are allowed in for_each bodies
      expect(() =>
        parseMethodDSL(`
          let $entities = query: $root > 1225 > *
          for_each $entity in $entities:
            let $x = $y.$z
        `),
      ).toThrow(/Only "let \$var = invoke: \.\.\." let-forms/);
    });

    it("should parse optional invoke args with ? suffix", () => {
      const result = parseMethodDSL(`
        invoke: changeInto($state, toKind=$kindRef, viaOccUid=$occUid?)
      `);
      const callStep = result.steps[0] as any;
      expect(callStep.type).toBe("call");
      expect(callStep.args).toEqual({
        toKind: "$kindRef",
        viaOccUid: "$occUid",
      });
      expect(callStep.optionalArgs).toEqual(["viaOccUid"]);
    });

    it("should parse multiple optional invoke args", () => {
      const result = parseMethodDSL(`
        let $x = invoke: method($target, a=$foo?, b=$bar, c=$baz?)
      `);
      const callStep = result.steps[0] as any;
      expect(callStep.args).toEqual({
        a: "$foo",
        b: "$bar",
        c: "$baz",
      });
      expect(callStep.optionalArgs).toEqual(["a", "c"]);
    });

    it("should omit optionalArgs when none are optional", () => {
      const result = parseMethodDSL(`
        invoke: method($target, a=$foo, b=$bar)
      `);
      const callStep = result.steps[0] as any;
      expect(callStep.optionalArgs).toBeUndefined();
    });

    it("should parse destructured invoke capture", () => {
      const result = parseMethodDSL(`
        let { toState: $new, viaOcc: $via } = invoke: changeInto($target, arg=$val)
      `);
      const step = result.steps[0] as any;
      expect(step.type).toBe("call");
      expect(step.varName).toBeUndefined();
      expect(step.methodName).toBe("changeInto");
      expect(step.targetRef).toBe("$target");
      expect(step.args).toEqual({ arg: "$val" });
      expect(step.destructuredCaptures).toEqual([
        { key: "toState", varName: "$new" },
        { key: "viaOcc", varName: "$via" },
      ]);
    });

    it("should parse destructured invoke with three captures", () => {
      const result = parseMethodDSL(`
        let { a: $x, b: $y, c: $z } = invoke: method($t)
      `);
      const step = result.steps[0] as any;
      expect(step.destructuredCaptures).toHaveLength(3);
      expect(step.destructuredCaptures[2]).toEqual({ key: "c", varName: "$z" });
    });

    it("should parse destructured invoke with optional args", () => {
      const result = parseMethodDSL(`
        let { toState: $new } = invoke: method($t, foo=$bar?)
      `);
      const step = result.steps[0] as any;
      expect(step.destructuredCaptures).toEqual([
        { key: "toState", varName: "$new" },
      ]);
      expect(step.optionalArgs).toEqual(["foo"]);
    });

    it("should reject empty destructured capture", () => {
      expect(() =>
        parseMethodDSL(`
          let { } = invoke: method($t)
        `),
      ).toThrow(/Empty destructured capture/);
    });

    it("should reject malformed destructured capture pair", () => {
      expect(() =>
        parseMethodDSL(`
          let { toState: notARef } = invoke: method($t)
        `),
      ).toThrow(/Invalid destructured capture/);
    });
  });

  describe("text values as invoke args (#1270)", () => {
    const callOf = (dsl: string, at: (steps: any[]) => any = (s) => s[0]) =>
      at(parseMethodDSL(dsl).steps) as DSLCallStep;

    it("puts a text value in literalArgs, refs and UIDs stay in args", () => {
      const step = callOf(`
        invoke: create($kindRef, name="Trinity", kindUid=$k, uom=1000000023)
      `);
      expect(step.literalArgs).toEqual({ name: "Trinity" });
      expect(step.args).toEqual({ kindUid: "$k", uom: "1000000023" });
    });

    it("keeps commas, parentheses, =, $, #, > and spaces inside the text", () => {
      const step = callOf(`
        invoke: say($line, text="Wake up, Neo (now) = $x # a > b ", n=$n)
      `);
      expect(step.literalArgs).toEqual({
        text: "Wake up, Neo (now) = $x # a > b ",
      });
      expect(step.args).toEqual({ n: "$n" });
    });

    it("decodes the text as a JSON string", () => {
      const step = callOf(String.raw`
        invoke: say($line, a="Neo said \"hi\"", b="back\\slash", c="two\nlines\ttab", d="Zo\u00eb")
      `);
      expect(step.literalArgs).toEqual({
        a: 'Neo said "hi"',
        b: "back\\slash",
        c: "two\nlines\ttab",
        d: "Zoë",
      });
    });

    it("keeps digits in quotes as text, and passes an empty text", () => {
      const step = callOf(`
        invoke: setValue($aspect, value="3.40", note="")
      `);
      expect(step.literalArgs).toEqual({ value: "3.40", note: "" });
    });

    it("works in the capture forms", () => {
      const plain = callOf(`
        let $who = invoke: create($kindRef, name="Trinity")
      `);
      expect(plain.varName).toBe("$who");
      expect(plain.literalArgs).toEqual({ name: "Trinity" });

      const destructured = callOf(`
        let { toState: $s } = invoke: transitionTo($t, label="a, b")
      `);
      expect(destructured.destructuredCaptures).toEqual([
        { key: "toState", varName: "$s" },
      ]);
      expect(destructured.literalArgs).toEqual({ label: "a, b" });
    });

    it("works inside if: and for_each bodies", () => {
      const ifStep = parseMethodDSL(`
        if: $x exists
          invoke: say($x, text="in if, yes")
          let $y = invoke: create($k, name="captured")
      `).steps[0] as DSLIfStep;
      const loop = parseMethodDSL(`
        for_each $v in $vs:
          invoke: say($v, text="in loop, yes")
      `).steps[0] as DSLForEachStep;
      expect((ifStep.body[0] as DSLCallStep).literalArgs).toEqual({
        text: "in if, yes",
      });
      expect((ifStep.body[1] as DSLCallStep).literalArgs).toEqual({
        name: "captured",
      });
      expect((loop.body[0] as DSLCallStep).literalArgs).toEqual({
        text: "in loop, yes",
      });
    });

    it("leaves bodies without text values as they were (no literalArgs key)", () => {
      const step = callOf(`
        invoke: method($target, optionalParam=$ref?)
      `);
      expect(step).toEqual({
        type: "call",
        targetRef: "$target",
        methodName: "method",
        args: { optionalParam: "$ref" },
        optionalArgs: ["optionalParam"],
      });
    });

    it.each([
      ['name="Trinity', /Unclosed text value/],
      ['name="a\\qb"', /Invalid text value for name/],
      ['name="a"b', /Invalid text value for name/],
      ['name="a"?', /can't be optional/],
      ["name=Trinity", /Invalid invoke arg "name=Trinity"/],
      ['name="a", name=$b', /"name" is given twice/],
    ])("refuses %s", (arg, message) => {
      expect(() => parseMethodDSL(`invoke: create($k, ${arg})`)).toThrow(
        message,
      );
    });
  });

  describe("parameterized relation UIDs (DSLv2b)", () => {
    it("parses a fact step with a $paramName relation", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > $relUid > $rh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "fact",
        lhRef: "$lh",
        relUid: "$relUid",
        rhRef: "$rh",
        metadata: {},
      });
    });

    it("parses a fact-capture step with a $paramName relation", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        let $f = $lh > $relUid > $rh
      `);

      expect(result.steps).toHaveLength(1);
      expect(result.steps[0]).toEqual({
        type: "factCapture",
        varName: "$f",
        lhRef: "$lh",
        relUid: "$relUid",
        rhRef: "$rh",
        metadata: {},
      });
    });

    it("parses a query binding with a $paramName relation", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $results = query: $lh > $relUid > *
        deprecate: $dummy
      `);

      expect(result.bindings).toHaveLength(2);
      const queryBinding = result.bindings[1];
      expect(queryBinding.type).toBe("query");
      if (queryBinding.type === "query") {
        expect(queryBinding.pattern).toEqual({
          lh: "$lh",
          relUid: "$relUid",
          rh: "*",
        });
      }
    });

    it("parses a destructured query binding with a $paramName relation", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let [$facts, $entities] = query: $lh > $relUid > *
        deprecate: $dummy
      `);

      const binding = result.bindings.find((b) => b.type === "query");
      expect(binding).toBeDefined();
      if (binding && binding.type === "query") {
        expect(binding.pattern.relUid).toBe("$relUid");
        expect(binding.destructuredNames).toEqual(["$facts", "$entities"]);
      }
    });

    it("preserves numeric-literal relations unchanged (regression)", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $rh = $rhUid.$rhName
        $lh > 1225 > $rh
      `);

      expect(result.steps[0]).toMatchObject({
        type: "fact",
        relUid: "1225", // the UID as written (text), not a $param
      });
      expect(typeof (result.steps[0] as any).relUid).toBe("string");
    });

    it("preserves numeric-literal fact-capture relations (regression)", () => {
      const result = parseMethodDSL(`
        let $a = $aUid.$aName
        let $b = $bUid.$bName
        let $f = $a > 1487 > $b
      `);

      expect(result.steps[0]).toMatchObject({
        type: "factCapture",
        relUid: "1487",
      });
      expect(typeof (result.steps[0] as any).relUid).toBe("string");
    });

    it("preserves numeric-literal query-binding relations (regression)", () => {
      const result = parseMethodDSL(`
        let $lh = $lhUid.$lhName
        let $results = query: $lh > 1225 > *
        deprecate: $dummy
      `);

      const queryBinding = result.bindings[1];
      if (queryBinding.type === "query") {
        expect(queryBinding.pattern.relUid).toBe("1225");
        expect(typeof queryBinding.pattern.relUid).toBe("string");
      }
    });

    it("rejects a fact step with an invalid $rel slot token", () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $rh = $rhUid.$rhName
          $lh > $bad-name > $rh
        `),
      ).toThrow(/Invalid parameter reference in relation slot/);
    });

    it("rejects a query binding with an invalid $rel slot token", () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $results = query: $lh > $bad-name > *
        `),
      ).toThrow(/Invalid parameter reference in relation slot/);
    });

    it("rejects a non-numeric non-$ rel slot in a fact step", () => {
      expect(() =>
        parseMethodDSL(`
          let $lh = $lhUid.$lhName
          let $rh = $rhUid.$rhName
          $lh > abcdef > $rh
        `),
      ).toThrow(/Relation must be a numeric UID or \$paramName reference/);
    });

    it("parses a for_each body containing a fact step with a parameterized rel", () => {
      const result = parseMethodDSL(`
        let $root = $rootUid.$rootName
        let [$facts, $targets] = query: $root > 1225 > *
        for_each $f, $t in $facts, $targets:
          $t > $relUid > $root
      `);

      const forEach = result.steps.find((s) => s.type === "for_each");
      expect(forEach).toBeDefined();
      if (forEach && forEach.type === "for_each") {
        expect(forEach.body).toHaveLength(1);
        expect(forEach.body[0]).toMatchObject({
          type: "fact",
          relUid: "$relUid",
        });
      }
    });
  });

  describe("if steps (v2d — block-scoped conditional)", () => {
    it("parses a basic if block with a single-step body", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLIfStep;
      expect(step.type).toBe("if");
      expect(step.condition).toEqual({ kind: "exists", ref: "$atMs" });
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe("call");
    });

    it("parses an if block with multiple body steps", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
          "  invoke: setOccurrenceBegin($entityRef, atMs=$atMs)",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe("call");
      expect(step.body[1].type).toBe("call");
    });

    it("parses two sequential top-level if blocks independently", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "let $viaRef = $viaOccurrenceUid.$viaOccurrenceName?",
          "if: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
          "if: $viaOccurrenceUid exists",
          "  $viaRef > 4672 > $entityRef",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(2);

      const first = result.steps[0] as DSLIfStep;
      expect(first.type).toBe("if");
      expect(first.condition.ref).toBe("$atMs");
      expect(first.body).toHaveLength(1);

      const second = result.steps[1] as DSLIfStep;
      expect(second.type).toBe("if");
      expect(second.condition.ref).toBe("$viaOccurrenceUid");
      expect(second.body).toHaveLength(1);
      expect(second.body[0].type).toBe("fact");
    });

    it("allows an if block to be followed by a top-level fact step after dedent", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
          "$entityRef > 1225 > $entityRef",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe("if");
      expect(result.steps[1].type).toBe("fact");
    });

    it("allows a return step after an if block", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
          "return $entityRef",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(2);
      expect(result.steps[0].type).toBe("if");
      expect(result.steps[1].type).toBe("return");
    });

    it("allows fact-capture let-forms inside an if body", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "let $otherRef = $otherUid.$otherName",
          "if: $otherUid exists",
          "  let $f = $otherRef > 4672 > $entityRef",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe("factCapture");
    });

    it("accepts a guard inside an if body (guard still terminates the whole method)", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $atMs exists",
          "  guard: $atMs exists",
          "  invoke: setOccurrenceEnd($entityRef, atMs=$atMs)",
        ].join("\n"),
      );

      const step = result.steps[0] as DSLIfStep;
      expect(step.body).toHaveLength(2);
      expect(step.body[0].type).toBe("guard");
      expect(step.body[1].type).toBe("call");
    });

    it("rejects a nested if block", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let $entityRef = $entityUid.$entityName",
            "if: $a exists",
            "  if: $b exists",
            "    invoke: foo($entityRef)",
          ].join("\n"),
        ),
      ).toThrow(/Nested if is not supported/);
    });

    it("rejects a for_each inside an if body", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let $entityRef = $entityUid.$entityName",
            "let [$fuid, $e] = query: $entityRef > 1260 > *",
            "if: $a exists",
            "  for_each $f in $fuid:",
            "    deprecate: $f",
          ].join("\n"),
        ),
      ).toThrow(/for_each inside if body is not supported/);
    });

    it("rejects an empty if body", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let $entityRef = $entityUid.$entityName",
            "if: $a exists",
            "$entityRef > 1225 > $entityRef",
          ].join("\n"),
        ),
      ).toThrow(/If body must contain at least one step/);
    });

    it("rejects if: without a condition", () => {
      expect(() =>
        parseMethodDSL(["if:", "  deprecate: $x"].join("\n")),
      ).toThrow(/If step requires a condition/);
    });

    it("rejects if with missing $reference before exists", () => {
      expect(() =>
        parseMethodDSL(["if: exists", "  deprecate: $x"].join("\n")),
      ).toThrow(/missing \$reference before keyword/);
    });

    it("rejects if with missing exists keyword", () => {
      expect(() =>
        parseMethodDSL(["if: $a", "  deprecate: $a"].join("\n")),
      ).toThrow(/missing 'exists' or 'not_exists' keyword/);
    });

    it("rejects if where reference does not start with $", () => {
      expect(() =>
        parseMethodDSL(["if: foo exists", "  deprecate: $x"].join("\n")),
      ).toThrow(/If reference must start with \$/);
    });

    it("parses if: $ref not_exists with a body", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "if: $hasEnd not_exists",
          "  invoke: closePeriod($entityRef, atMs=$atMs)",
        ].join("\n"),
      );

      expect(result.steps).toHaveLength(1);
      const step = result.steps[0] as DSLIfStep;
      expect(step.type).toBe("if");
      expect(step.condition).toEqual({ kind: "not_exists", ref: "$hasEnd" });
      expect(step.body).toHaveLength(1);
      expect(step.body[0].type).toBe("call");
    });

    it("rejects if with missing $reference before not_exists", () => {
      expect(() =>
        parseMethodDSL(["if: not_exists", "  deprecate: $x"].join("\n")),
      ).toThrow(/missing \$reference before keyword/);
    });
  });

  describe("gelQuery block bindings (#762)", () => {
    it("should parse a single-line block form", () => {
      const result = parseMethodDSL(
        [
          "let $q = query:",
          "  $entityRef > 1260 > *",
          "$entityRef > 1225 > $entityRef",
        ].join("\n"),
      );

      expect(result.bindings).toHaveLength(1);
      const binding = result.bindings[0] as DSLGelQueryBinding;
      expect(binding.type).toBe("gelQuery");
      expect(binding.name).toBe("$q");
      expect(binding.lines).toEqual(["$entityRef > 1260 > *"]);
    });

    it("should parse a multi-line block (conjunctive)", () => {
      const result = parseMethodDSL(
        [
          "let $q = query:",
          "  $entityRef > 5448 > ?1",
          "  ?1 > 1146 > $kindRef",
          "$entityRef > 1225 > $entityRef",
        ].join("\n"),
      );

      const binding = result.bindings[0] as DSLGelQueryBinding;
      expect(binding.type).toBe("gelQuery");
      expect(binding.lines).toEqual([
        "$entityRef > 5448 > ?1",
        "?1 > 1146 > $kindRef",
      ]);
    });

    it("should parse negated lines with ! prefix", () => {
      const result = parseMethodDSL(
        [
          "let $terminalStates = query:",
          "  $poRef > 5448 > ?1",
          "  !?1 > 1199 > ?",
          "$poRef > 1225 > $poRef",
        ].join("\n"),
      );

      const binding = result.bindings[0] as DSLGelQueryBinding;
      expect(binding.type).toBe("gelQuery");
      expect(binding.lines).toEqual(["$poRef > 5448 > ?1", "!?1 > 1199 > ?"]);
    });

    it("should parse destructured block form", () => {
      const result = parseMethodDSL(
        [
          "let [$facts, $entities] = query:",
          "  $entityRef > 1260 > *",
          "$entityRef > 1225 > $entityRef",
        ].join("\n"),
      );

      const binding = result.bindings[0] as DSLGelQueryBinding;
      expect(binding.type).toBe("gelQuery");
      expect(binding.destructuredNames).toEqual(["$facts", "$entities"]);
      expect(binding.lines).toEqual(["$entityRef > 1260 > *"]);
    });

    it("should throw on block with zero body lines", () => {
      expect(() =>
        parseMethodDSL(
          ["let $q = query:", "$entityRef > 1225 > $entityRef"].join("\n"),
        ),
      ).toThrow("at least one GEL line");
    });

    it('should still parse single-line query: as type "query"', () => {
      const result = parseMethodDSL(
        [
          "let $connections = query: $entity > 1487 > *",
          "deprecate: $connections",
        ].join("\n"),
      );

      expect(result.bindings[0].type).toBe("query");
    });

    it("should coexist with ref bindings and single-line queries", () => {
      const result = parseMethodDSL(
        [
          "let $entityRef = $entityUid.$entityName",
          "let $parts = query: $entityRef > 1260 > *",
          "let $filtered = query:",
          "  $entityRef > 5448 > ?1",
          "  !?1 > 1199 > ?",
          "$entityRef > 1225 > $entityRef",
        ].join("\n"),
      );

      expect(result.bindings).toHaveLength(3);
      expect(result.bindings[0].type).toBe("ref");
      expect(result.bindings[1].type).toBe("query");
      expect(result.bindings[2].type).toBe("gelQuery");
      expect(result.steps).toHaveLength(1);
    });
  });

  describe("assert steps (#868/#892)", () => {
    it("should parse a top-level assert step", () => {
      const result = parseMethodDSL(
        [
          "let $self = $entityUid.$entityName",
          "assert: reclassificationValid($self, $newKind)",
          "deprecate: $dummy",
        ].join("\n"),
      );

      const step = result.steps[0] as any;
      expect(step.type).toBe("assert");
      expect(step.validator).toBe("reclassificationValid");
      expect(step.args).toEqual(["$self", "$newKind"]);
    });

    it("should reject assert inside an if body with a clear error (#892)", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let $x = query: $self > 1225 > *",
            "if: $x exists",
            "  assert: reclassificationValid($self, $newKind)",
          ].join("\n"),
        ),
      ).toThrow(/assert: is only supported at the top level \(not inside if\)/);
    });

    it("should reject assert inside a for_each body with a clear error (#892)", () => {
      expect(() =>
        parseMethodDSL(
          [
            "let [$facts, $entities] = query: $self > 1225 > *",
            "for_each $f, $e in $facts, $entities:",
            "  assert: reclassificationValid($e, $newKind)",
          ].join("\n"),
        ),
      ).toThrow(
        /assert: is only supported at the top level \(not inside for_each\)/,
      );
    });
  });

  describe("binding functions (#1269)", () => {
    it("parses fn($ref, number) into a fn binding", () => {
      const result = parseMethodDSL(`
        let $date = dateOf($year, $month, 19)
        $date > 1225 > $date
      `);

      expect(result.bindings[0]).toEqual({
        type: "fn",
        name: "$date",
        fn: "dateOf",
        args: ["$year", "$month", "19"],
      });
      expect(result.steps[0].type).toBe("fact");
    });

    it("refuses a function that isn't in the registry", () => {
      expect(() =>
        parseMethodDSL(`
        let $x = shout($text)
        $x > 1225 > $x
      `),
      ).toThrow(/Unknown binding function shout\(\)/);
    });

    it("refuses an argument that is neither a $ref nor a number", () => {
      expect(() =>
        parseMethodDSL(`
        let $x = firstWords(hello, 3)
        $x > 1225 > $x
      `),
      ).toThrow(/must be a \$ref, an optional \$ref\?, a number or "text"/);
    });

    it("keeps an optional $ref? argument as written (#1262)", () => {
      const result = parseMethodDSL(`
        let $clause = definitionOr($definition?, $self, $from)
        $self > 1146 > $to [definedAs=$clause]
      `);
      expect(result.bindings[0]).toEqual({
        type: "fn",
        name: "$clause",
        fn: "definitionOr",
        args: ["$definition?", "$self", "$from"],
      });
    });

    it('takes "text" arguments, decoded, beside $refs and numbers (#1270)', () => {
      const result = parseMethodDSL(`
        let $o = firstWords("The Matrix, (it) has you", 3)
        let $p = definitionOr($definition?, "say \\"hi\\"", $from)
        $o > 1225 > $p
      `);
      expect(result.bindings[0]).toEqual({
        type: "fn",
        name: "$o",
        fn: "firstWords",
        args: [{ text: "The Matrix, (it) has you" }, "3"],
      });
      expect(result.bindings[1]).toMatchObject({
        args: ["$definition?", { text: 'say "hi"' }, "$from"],
      });
    });

    it("keeps a text argument that looks like a $ref as text (#1270)", () => {
      const result = parseMethodDSL(`
        let $o = firstWords("$name", 1)
        $o > 1225 > $o
      `);
      expect(result.bindings[0]).toMatchObject({
        args: [{ text: "$name" }, "1"],
      });
    });

    it("refuses an unclosed or invalid text argument (#1270)", () => {
      expect(() =>
        parseMethodDSL(`
        let $o = firstWords("The Matrix, 3)
        $o > 1225 > $o
      `),
      ).toThrow(/Unclosed text value/);
      expect(() =>
        parseMethodDSL(`
        let $o = firstWords("a\\qb", 3)
        $o > 1225 > $o
      `),
      ).toThrow(/Invalid text value for 1 of firstWords\(\)/);
    });

    it("keeps new(), str(), first() and last() as they were", () => {
      const result = parseMethodDSL(`
        let $a = new($name)
        let $b = str($name - x)
        $a > 1225 > $b
      `);
      expect(result.bindings.map((b) => b.type)).toEqual(["new", "str"]);
    });
  });
});

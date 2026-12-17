import { GellishParser } from "./GellishParser2";
import { GELAtom, GELIRResult } from "./gel-ir";

describe("GEL Parser", () => {
  let parser: GellishParser;

  beforeEach(() => {
    parser = new GellishParser();
  });

  describe("Phase 1: Basic Facts", () => {
    describe("UID-only facts", () => {
      it("should parse simple UID-only fact", () => {
        const input = "101 > 1190 > 201";
        const result = parser.parse(input);

        expect(result.type).toBe("facts");
        const atoms = result.content as GELAtom[];
        expect(atoms).toHaveLength(1);

        expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
        expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
        expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
        expect(atoms[0].intention).toBe("assertion");
      });
    });

    describe("Facts with names", () => {
      it("should parse fact with entity names", () => {
        const input = "101.Pump A > 1190.has as part > 201.Impeller";
        const result = parser.parse(input);
        const atoms = result.content as GELAtom[];

        expect(atoms[0].lh).toEqual({
          kind: "entity",
          uid: "101",
          name: "Pump A",
        });
        expect(atoms[0].rel).toEqual({
          kind: "entity",
          uid: "1190",
          name: "has as part",
        });
        expect(atoms[0].rh).toEqual({
          kind: "entity",
          uid: "201",
          name: "Impeller",
        });
        expect(atoms[0].intention).toBe("assertion");
      });
    });

    describe("Mixed notation", () => {
      it("should parse mixed UID and name notation", () => {
        const input = "101.Pump A > 1190 > 201";
        const result = parser.parse(input);
        const atoms = result.content as GELAtom[];

        expect(atoms[0].lh).toEqual({
          kind: "entity",
          uid: "101",
          name: "Pump A",
        });
        expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
        expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
        expect(atoms[0].intention).toBe("assertion");
      });
    });
  });

  describe("Phase 2: Anonymous Queries", () => {
    it("should parse left-hand query", () => {
      const input = "? > 1190 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
      expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse right-hand query", () => {
      const input = "101 > 1190 > ?";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse relation query", () => {
      const input = "101 > ? > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
      expect(atoms[0].rel).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
      expect(atoms[0].intention).toBe("question");
    });

    it("should assign distinct IDs to multiple anonymous placeholders", () => {
      const input = "? > 1190 > ?";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: -2,
        anonymous: true,
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should keep anonymous IDs distinct from numbered placeholders", () => {
      const input = "? > 1190 > ?101";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 101,
        anonymous: false,
      });
    });
  });

  describe("Phase 3: Metadata", () => {
    it("should apply metadata to atom", () => {
      const input = '@INTENTION="statement"\n101 > 1190 > 201';
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
      expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
      expect(atoms[0].intention).toBe("statement");
    });

    it("should handle multiple metadata keys", () => {
      const input =
        '@INTENTION="statement"\n@AUTHOR="John Doe"\n101 > 1190 > 201';
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].intention).toBe("statement");
      expect((atoms[0] as any).author).toBe("John Doe");
    });

    it("should persist metadata across multiple atoms", () => {
      const input =
        '@INTENTION="statement"\n101 > 1190 > 201\n102 > 1190 > 202';
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(2);
      expect(atoms[0].intention).toBe("statement");
      expect(atoms[1].intention).toBe("statement");
    });
  });

  describe("Phase 4: Numbered Placeholders (?N syntax)", () => {
    it("should parse basic numbered placeholder", () => {
      const input = "101 > 1190 > ?1";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse chained numbered placeholders", () => {
      const input = "101 > 1190 > ?1\n?1 > 1190 > ?2";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(2);
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[1].lh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[1].rh).toEqual({
        kind: "variable",
        id: 2,
        anonymous: false,
      });
    });

    it("should parse high-numbered placeholder", () => {
      const input = "101 > 1190 > ?99";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 99,
        anonymous: false,
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse placeholder in relation position", () => {
      const input = "101 > ?1 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].rel).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[0].intention).toBe("question");
    });
  });

  describe("Phase 4b: Named Placeholders (?N.Label syntax)", () => {
    it("should parse named placeholder in LH position", () => {
      const input =
        "?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "Supertype Concept",
      });
      expect(atoms[0].rel).toEqual({
        kind: "entity",
        uid: "1146",
        name: "is a specialization of",
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "730044",
        name: "Physical Object",
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse named placeholder in RH position", () => {
      const input = "101.Pump A > 1190.has as part > ?1.Part";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        name: "Pump A",
      });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "Part",
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse named placeholder with quoted label", () => {
      const input = '101 > 1190 > ?1."High-efficiency Part"';
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "High-efficiency Part",
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should parse multi-statement query with named placeholders", () => {
      const input =
        "?1.Supertype Concept > 1146.is a specialization of > 730044.Physical Object\n?2.New Concept > 1146.is a specialization of > ?1.Supertype Concept";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(2);

      // First statement
      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "Supertype Concept",
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "730044",
        name: "Physical Object",
      });

      // Second statement
      expect(atoms[1].lh).toEqual({
        kind: "variable",
        id: 2,
        anonymous: false,
        label: "New Concept",
      });
      expect(atoms[1].rh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "Supertype Concept",
      });
    });

    it("should parse named placeholder in relation position", () => {
      const input = "101.Pump A > ?1.Relation > 201.Impeller";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].rel).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
        label: "Relation",
      });
      expect(atoms[0].intention).toBe("question");
    });
  });

  describe("Phase 4c: Old N.? syntax rejected", () => {
    it("should fail to parse old N.? syntax", () => {
      expect(() => parser.parse("101 > 1190 > 1.?")).toThrow();
    });

    it("should fail to parse old chained N.? syntax", () => {
      expect(() => parser.parse("1.? > 1190 > 2.?")).toThrow();
    });
  });

  describe("Phase 5: Roles", () => {
    it("should parse roles on entities", () => {
      const input = "101:whole > 1190 > 201:part";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        role: { uid: null, name: "whole" },
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "201",
        role: { uid: null, name: "part" },
      });
      expect(atoms[0].intention).toBe("assertion");
    });

    it("should parse single role on left entity", () => {
      const input = "101:container > 1190 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        role: { uid: null, name: "container" },
      });
      expect(atoms[0].intention).toBe("assertion");
    });

    it("should parse verbose syntax with names and roles", () => {
      const input = "101.Pump:whole > 1190.has as part > 201.Impeller:part";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        name: "Pump",
        role: { uid: null, name: "whole" },
      });
      expect(atoms[0].rel).toEqual({
        kind: "entity",
        uid: "1190",
        name: "has as part",
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "201",
        name: "Impeller",
        role: { uid: null, name: "part" },
      });
      expect(atoms[0].intention).toBe("assertion");
    });

    it("should parse complex verbose syntax with role UIDs", () => {
      const input = "101.Pump:1234.whole > 1190 > 201.Impeller:5678.part";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        name: "Pump",
        role: { uid: "1234", name: "whole" },
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "201",
        name: "Impeller",
        role: { uid: "5678", name: "part" },
      });
      expect(atoms[0].intention).toBe("assertion");
    });
  });

  describe("Phase 6: OR Operations", () => {
    describe("Single pipe OR (|)", () => {
      it("should parse simple statement-level OR", () => {
        const input = "101 > 1190 > 201 | 102 > 1190 > 202";
        const result = parser.parse(input);

        expect(result.type).toBe("or_statements");
        const groups = result.content as GELIRResult[];
        expect(groups).toHaveLength(2);

        const atoms1 = groups[0].content as GELAtom[];
        expect(atoms1[0].lh).toEqual({ kind: "entity", uid: "101" });
        expect(atoms1[0].rh).toEqual({ kind: "entity", uid: "201" });

        const atoms2 = groups[1].content as GELAtom[];
        expect(atoms2[0].lh).toEqual({ kind: "entity", uid: "102" });
        expect(atoms2[0].rh).toEqual({ kind: "entity", uid: "202" });
      });

      it("should parse multiple statement OR with names", () => {
        const input =
          '101.Pump A > 1731.color > "red" | 101.Pump A > 1731.color > "blue" | 101.Pump A > 1731.color > "green"';
        const result = parser.parse(input);

        expect(result.type).toBe("or_statements");
        const groups = result.content as GELIRResult[];
        expect(groups).toHaveLength(3);

        // String literals are now Literal kind, not entity uid:"1"
        const atoms1 = groups[0].content as GELAtom[];
        expect(atoms1[0].rh).toEqual({
          kind: "literal",
          value: "red",
          type: "string",
        });

        const atoms2 = groups[1].content as GELAtom[];
        expect(atoms2[0].rh).toEqual({
          kind: "literal",
          value: "blue",
          type: "string",
        });

        const atoms3 = groups[2].content as GELAtom[];
        expect(atoms3[0].rh).toEqual({
          kind: "literal",
          value: "green",
          type: "string",
        });
      });

      it("should parse single pipe OR with anonymous queries", () => {
        const input =
          "101.Pump A > ? > 201.Impeller | 201.Impeller > ? > 101.Pump A";
        const result = parser.parse(input);

        expect(result.type).toBe("or_statements");
        const groups = result.content as GELIRResult[];
        expect(groups).toHaveLength(2);

        const atoms1 = groups[0].content as GELAtom[];
        expect(atoms1[0].rel).toEqual({
          kind: "variable",
          id: -1,
          anonymous: true,
        });
        expect(atoms1[0].intention).toBe("question");

        const atoms2 = groups[1].content as GELAtom[];
        expect(atoms2[0].rel).toEqual({
          kind: "variable",
          id: -2,
          anonymous: true,
        });
        expect(atoms2[0].intention).toBe("question");
      });
    });

    describe("Double pipe OR (||)", () => {
      it("should parse simple block-level OR", () => {
        const input = `101 > 1190 > 201
||
102 > 1190 > 202`;
        const result = parser.parse(input);

        expect(result.type).toBe("or_blocks");
        const blocks = result.content as GELIRResult[];
        expect(blocks).toHaveLength(2);

        const atoms1 = blocks[0].content as GELAtom[];
        expect(atoms1[0].lh).toEqual({ kind: "entity", uid: "101" });
        expect(atoms1[0].rh).toEqual({ kind: "entity", uid: "201" });

        const atoms2 = blocks[1].content as GELAtom[];
        expect(atoms2[0].lh).toEqual({ kind: "entity", uid: "102" });
        expect(atoms2[0].rh).toEqual({ kind: "entity", uid: "202" });
      });

      it("should parse block OR with numbered placeholders", () => {
        const input = `101.Pump A > 1190.has as part > ?1
?1 > 5935.is classified as > 40043.bearing
||
101.Pump A > 1191.uses > ?1
?1 > 5935.is classified as > 40043.bearing`;
        const result = parser.parse(input);

        expect(result.type).toBe("or_blocks");
        const blocks = result.content as GELIRResult[];
        expect(blocks).toHaveLength(2);

        // First block
        const b1atoms = blocks[0].content as GELAtom[];
        expect(b1atoms).toHaveLength(2);
        expect(b1atoms[0].rh).toEqual({
          kind: "variable",
          id: 1,
          anonymous: false,
        });
        expect(b1atoms[1].lh).toEqual({
          kind: "variable",
          id: 1,
          anonymous: false,
        });
        expect(b1atoms[0].intention).toBe("question");

        // Second block
        const b2atoms = blocks[1].content as GELAtom[];
        expect(b2atoms).toHaveLength(2);
        expect(b2atoms[0].rel).toEqual({
          kind: "entity",
          uid: "1191",
          name: "uses",
        });
        expect(b2atoms[0].rh).toEqual({
          kind: "variable",
          id: 1,
          anonymous: false,
        });
      });
    });

    describe("Metadata with OR operations", () => {
      it("should handle metadata with single pipe OR", () => {
        const input = `@INTENTION="question"
101 > 1190 > ? | 102 > 1190 > ?`;
        const result = parser.parse(input);

        expect(result.type).toBe("or_statements");
        const groups = result.content as GELIRResult[];

        const atoms1 = groups[0].content as GELAtom[];
        expect(atoms1[0].rh).toEqual({
          kind: "variable",
          id: -1,
          anonymous: true,
        });
        expect(atoms1[0].intention).toBe("question");

        const atoms2 = groups[1].content as GELAtom[];
        expect(atoms2[0].rh).toEqual({
          kind: "variable",
          id: -2,
          anonymous: true,
        });
        expect(atoms2[0].intention).toBe("question");
      });

      it("should handle different metadata per block with double pipe OR", () => {
        const input = `@INTENTION="question"
101 > 1190 > ?
||
@INTENTION="assertion"
102 > 1190 > 202`;
        const result = parser.parse(input);

        expect(result.type).toBe("or_blocks");
        const blocks = result.content as GELIRResult[];

        const atoms1 = blocks[0].content as GELAtom[];
        expect(atoms1[0].rh).toEqual({
          kind: "variable",
          id: -1,
          anonymous: true,
        });
        expect(atoms1[0].intention).toBe("question");

        const atoms2 = blocks[1].content as GELAtom[];
        expect(atoms2[0].lh).toEqual({ kind: "entity", uid: "102" });
        expect(atoms2[0].rh).toEqual({ kind: "entity", uid: "202" });
        expect(atoms2[0].intention).toBe("assertion");
      });
    });

    describe("Complex nested OR operations", () => {
      it("should parse mixed single and double pipe OR with proper precedence", () => {
        const input = `101.Pump A > ? > 201.Impeller |
201.Impeller > ? > 101.Pump A
||
102.Pump B > ? > 201.Impeller |
201.Impeller > ? > 102.Pump B`;
        const result = parser.parse(input);

        expect(result.type).toBe("or_blocks");
        const blocks = result.content as GELIRResult[];
        expect(blocks).toHaveLength(2);

        // First block has two OR'd statement groups
        expect(blocks[0].type).toBe("or_statements");
        const block1Groups = blocks[0].content as GELIRResult[];
        const b1g1Atoms = block1Groups[0].content as GELAtom[];
        const b1g2Atoms = block1Groups[1].content as GELAtom[];

        expect(b1g1Atoms[0].lh).toEqual({
          kind: "entity",
          uid: "101",
          name: "Pump A",
        });
        expect(b1g1Atoms[0].rel).toEqual({
          kind: "variable",
          id: -1,
          anonymous: true,
        });
        expect(b1g1Atoms[0].intention).toBe("question");

        expect(b1g2Atoms[0].lh).toEqual({
          kind: "entity",
          uid: "201",
          name: "Impeller",
        });
        expect(b1g2Atoms[0].rel).toEqual({
          kind: "variable",
          id: -2,
          anonymous: true,
        });
        expect(b1g2Atoms[0].intention).toBe("question");

        // Second block
        expect(blocks[1].type).toBe("or_statements");
        const block2Groups = blocks[1].content as GELIRResult[];
        const b2g1Atoms = block2Groups[0].content as GELAtom[];
        const b2g2Atoms = block2Groups[1].content as GELAtom[];

        expect(b2g1Atoms[0].lh).toEqual({
          kind: "entity",
          uid: "102",
          name: "Pump B",
        });
        expect(b2g1Atoms[0].rel).toEqual({
          kind: "variable",
          id: -3,
          anonymous: true,
        });

        expect(b2g2Atoms[0].lh).toEqual({
          kind: "entity",
          uid: "201",
          name: "Impeller",
        });
        expect(b2g2Atoms[0].rel).toEqual({
          kind: "variable",
          id: -4,
          anonymous: true,
        });
      });
    });
  });

  describe("Phase 7: Negation (! prefix)", () => {
    it("should parse negated assertion", () => {
      const input = "!101 > 1190 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(1);
      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "1190" });
      expect(atoms[0].rh).toEqual({ kind: "entity", uid: "201" });
      expect(atoms[0].negate).toBe(true);
      expect(atoms[0].intention).toBe("assertion");
    });

    it("should parse negated statement with space after bang", () => {
      const input = "! 101 > 1190 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(1);
      expect(atoms[0].negate).toBe(true);
      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });
    });

    it("should parse negated question with placeholder", () => {
      const input = "!?1 > 1199 > ?";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(1);
      expect(atoms[0].negate).toBe(true);
      expect(atoms[0].lh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[0].rh).toEqual({
        kind: "variable",
        id: -1,
        anonymous: true,
      });
      expect(atoms[0].intention).toBe("question");
    });

    it("should not set negate on non-negated statement", () => {
      const input = "101 > 1190 > 201";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].negate).toBeUndefined();
    });

    it("should parse multi-statement with positive and negated lines", () => {
      const input = "101 > 5448 > ?1\n!?1 > 1199 > ?";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms).toHaveLength(2);
      expect(atoms[0].negate).toBeUndefined();
      expect(atoms[0].lh).toEqual({ kind: "entity", uid: "101" });

      expect(atoms[1].negate).toBe(true);
      expect(atoms[1].lh).toEqual({
        kind: "variable",
        id: 1,
        anonymous: false,
      });
      expect(atoms[1].rel).toEqual({ kind: "entity", uid: "1199" });
    });

    it("should parse negated statement with entity names", () => {
      const input = "!101.Pump > 1190.has as part > 201.Impeller";
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].negate).toBe(true);
      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        name: "Pump",
      });
    });
  });

  describe("String Literals", () => {
    it("should parse string literal as Literal kind, not entity", () => {
      const input = '101 > 1731 > "red"';
      const result = parser.parse(input);
      const atoms = result.content as GELAtom[];

      expect(atoms[0].rh).toEqual({
        kind: "literal",
        value: "red",
        type: "string",
      });
      // String literals do not make the statement a question
      expect(atoms[0].intention).toBe("assertion");
    });

    it("should not collide with ?1 placeholder", () => {
      // This is the core collision regression: "foo" used to get uid:"1",
      // same as ?1. Now they are distinct Position kinds.
      const input1 = '101 > 1731 > "foo"';
      const input2 = "101 > 1731 > ?1";

      const r1 = parser.parse(input1);
      const r2 = parser.parse(input2);

      const atoms1 = r1.content as GELAtom[];
      const atoms2 = r2.content as GELAtom[];

      expect(atoms1[0].rh.kind).toBe("literal");
      expect(atoms2[0].rh.kind).toBe("variable");

      // Structurally distinct
      expect(atoms1[0].rh).not.toEqual(atoms2[0].rh);
    });
  });

  describe("Exact-match modifier =UID (#891)", () => {
    it("parses =UID in the rel position with matchMode exact", () => {
      const result = parser.parse("101 > =4800 > ?");
      const atoms = result.content as GELAtom[];
      expect(atoms[0].rel).toEqual({
        kind: "entity",
        uid: "4800",
        matchMode: "exact",
      });
    });

    it("parses =UID.name in the rel position", () => {
      const result = parser.parse("101 > =4800.location in time > ?");
      const atoms = result.content as GELAtom[];
      expect(atoms[0].rel).toEqual({
        kind: "entity",
        uid: "4800",
        name: "location in time",
        matchMode: "exact",
      });
    });

    it("parses =UID on lh and rh positions", () => {
      const result = parser.parse("=101 > 1225 > =550023");
      const atoms = result.content as GELAtom[];
      expect(atoms[0].lh).toEqual({
        kind: "entity",
        uid: "101",
        matchMode: "exact",
      });
      expect(atoms[0].rh).toEqual({
        kind: "entity",
        uid: "550023",
        matchMode: "exact",
      });
    });

    it("leaves matchMode unset without the marker", () => {
      const result = parser.parse("101 > 4800 > ?");
      const atoms = result.content as GELAtom[];
      // exact equality: no matchMode key at all
      expect(atoms[0].rel).toEqual({ kind: "entity", uid: "4800" });
    });

    it("parses =UID in a multi-statement query", () => {
      const result = parser.parse(
        "?1 > 1225 > 550023\n1000000083 > =4800 > ?1",
      );
      const atoms = result.content as GELAtom[];
      expect(atoms).toHaveLength(2);
      expect(atoms[1].rel).toEqual({
        kind: "entity",
        uid: "4800",
        matchMode: "exact",
      });
      expect(atoms[0].rh).toEqual({ kind: "entity", uid: "550023" });
    });
  });

  describe("UIDs are text, # numbers included (#30)", () => {
    const one = (input: string): GELAtom =>
      (parser.parse(input).content as GELAtom[])[0];

    it("reads a digit UID as written, never as a number", () => {
      const atom = one("101 > 1190 > 201");
      expect(atom.lh).toEqual({ kind: "entity", uid: "101" });
      expect(typeof (atom.rel as { uid: unknown }).uid).toBe("string");
    });

    it("reads a # number in the left-hand slot", () => {
      const atom = one("#34E-1 > 1726 > 928233");
      expect(atom.lh).toEqual({ kind: "entity", uid: "#34E-1" });
      expect(atom.rh).toEqual({ kind: "entity", uid: "928233" });
    });

    it("reads a # number in the right-hand slot, with a placeholder beside it", () => {
      const atom = one("?1 > 5025 > #340E-2");
      expect(atom.lh).toEqual({ kind: "variable", id: 1, anonymous: false });
      expect(atom.rh).toEqual({ kind: "entity", uid: "#340E-2" });
      expect(atom.intention).toBe("question");
    });

    it("reads a # number between two wildcards' relation and with a name", () => {
      const atom = one("#12000.twelve thousand > ? > ?");
      expect(atom.lh).toEqual({
        kind: "entity",
        uid: "#12000",
        name: "twelve thousand",
      });
    });

    it("reads a whole, a negative and a zero # number", () => {
      expect(one("#12000 > 1726 > ?").lh).toEqual({
        kind: "entity",
        uid: "#12000",
      });
      expect(one("#-5 > 1726 > ?").lh).toEqual({ kind: "entity", uid: "#-5" });
      expect(one("#0 > 1726 > ?").lh).toEqual({ kind: "entity", uid: "#0" });
    });

    it("takes the = exact modifier on a # number", () => {
      const atom = one("? > =5025 > =#34E-1");
      expect(atom.rel).toEqual({
        kind: "entity",
        uid: "5025",
        matchMode: "exact",
      });
      expect(atom.rh).toEqual({
        kind: "entity",
        uid: "#34E-1",
        matchMode: "exact",
      });
    });

    it("keeps 3.4 and 3.40 apart", () => {
      expect(one("#34E-1 > 1726 > ?").lh).not.toEqual(
        one("#340E-2 > 1726 > ?").lh,
      );
    });

    it("refuses what is not a UID instead of tidying it", () => {
      for (const bad of ["007", "0", "#007", "#-0", "#1E+6", "#34E-0"]) {
        expect(() => parser.parse(`${bad} > 1726 > ?`)).toThrow(
          /Parsing failed/,
        );
      }
    });

    it("leaves a placeholder's number a number", () => {
      const atom = one("?12 > 1146 > 730000");
      expect(atom.lh).toEqual({ kind: "variable", id: 12, anonymous: false });
    });
  });
});

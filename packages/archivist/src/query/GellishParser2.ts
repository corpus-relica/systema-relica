import * as ohm from "ohm-js";
import { isUid, Uid } from "@relica/types";
import {
  GELAtom,
  GELIRResult,
  Position,
  EntityRef,
  VariableRef,
  Literal,
  isVariableRef,
} from "./gel-ir";

const myGrammar = ohm.grammar(String.raw`
Gellish {
  Document = Block ("||" Block)*

  Block = StatementGroup ("|" StatementGroup)*

  StatementGroup = (MetadataLine | Statement)+

  MetadataLine = "@" key "=" value

  Statement = "!"? Entity ">" Entity ">" Entity

  Entity = PlaceholderEntity | RegularEntity | StringEntity

  PlaceholderEntity = NamedPlaceholder | NumberedPlaceholder | AnonymousPlaceholder

  NamedPlaceholder = "?" number "." (identifier | stringLiteral) Role?
  NumberedPlaceholder = "?" number Role?
  AnonymousPlaceholder = "?" Role?

  RegularEntity = "="? uid ("." (identifier | stringLiteral))? Role?

  StringEntity = stringLiteral

  Role = ":" RoleSpec

  RoleSpec = ComplexRole | SimpleRole
  ComplexRole = uid "." identifier
  SimpleRole = identifier

  key = identifier
  value = stringLiteral
  // A UID is text (#30): digits ("730000"), or a number written as # and
  // its value ("#34E-1" is 3.4, "#-5", "#0"). The grammar reads the shape;
  // uidOf then refuses what isn't a UID (@relica/types isUid: a leading
  // zero, "#007", too many digits). A placeholder's number (?1) is a plain
  // number, never a UID.
  uid = numberUid | digitUid
  numberUid = "#" "-"? digit+ ("E-" digit+)?
  digitUid = digit+
  number = digit+
  identifier = alnum (alnum | "_" | " ")*
  stringLiteral = "\"" (~"\"" any)* "\""

  // Lexical rules
  space += comment
  comment = "//" (~"\n" any)* "\n"  -- singleLine
          | "/*" (~"*/" any)* "*/"  -- multiLine
}
`);

// Global context for tracking anonymous placeholders during parsing
const placeholderContext = {
  counter: 0,
  nextAnonymousId: () => -++placeholderContext.counter,
};

/** A parsed UID as written, refused unless it is one (length, bounds). */
function uidOf(source: string): Uid {
  if (!isUid(source)) {
    throw new Error(
      `Parsing failed: ${source} is not a UID (digits such as 730000, or # and a number such as #34E-1)`,
    );
  }
  return source;
}

const s = myGrammar.createSemantics();

s.addOperation("interpret", {
  Document(firstBlock, _pipe, restBlocks) {
    const blocks = [firstBlock.interpret(), ...restBlocks.interpret()];

    if (blocks.length === 1) {
      return blocks[0];
    } else {
      return {
        type: "or_blocks",
        content: blocks,
      };
    }
  },

  Block(firstGroup, _pipe, restGroups) {
    const groups = [firstGroup.interpret(), ...restGroups.interpret()];

    if (groups.length === 1) {
      return groups[0];
    } else {
      return {
        type: "or_statements",
        content: groups,
      };
    }
  },

  StatementGroup(items) {
    const processedItems = items.interpret();
    const atoms: GELAtom[] = [];
    const metadataState: Record<string, unknown> = {};

    for (const item of processedItems) {
      if (item._meta === "metadata") {
        metadataState[item.key.toLowerCase()] = item.value;
      } else {
        // Apply accumulated metadata to the atom
        const atom: GELAtom = { ...item, ...metadataState };
        atoms.push(atom);
      }
    }

    return {
      type: "facts",
      content: atoms,
    };
  },

  MetadataLine(_at, key, _eq, value) {
    return {
      _meta: "metadata",
      key: key.interpret(),
      value: value.interpret(),
    };
  },

  Statement(negBang, left, _gt1, relation, _gt2, right) {
    const lh: Position = left.interpret();
    const rel: Position = relation.interpret();
    const rh: Position = right.interpret();

    const hasVariable =
      isVariableRef(lh) || isVariableRef(rel) || isVariableRef(rh);

    const atom: GELAtom = {
      lh,
      rel,
      rh,
      intention: hasVariable ? "question" : "assertion",
    };

    if (negBang.children.length > 0) {
      atom.negate = true;
    }

    return atom;
  },

  Entity(e) {
    return e.interpret();
  },

  PlaceholderEntity(e) {
    return e.interpret();
  },

  NamedPlaceholder(_qmark, num, _dot, name, _optRole): VariableRef {
    return {
      kind: "variable",
      id: parseInt(num.sourceString, 10),
      anonymous: false,
      label: name.interpret().trim(),
    };
  },

  NumberedPlaceholder(_qmark, num, _optRole): VariableRef {
    return {
      kind: "variable",
      id: parseInt(num.sourceString, 10),
      anonymous: false,
    };
  },

  AnonymousPlaceholder(_qmark, _optRole): VariableRef {
    return {
      kind: "variable",
      // Anonymous placeholders are existential-only and must stay outside the
      // numbered placeholder space accepted by `?N`.
      id: placeholderContext.nextAnonymousId(),
      anonymous: true,
    };
  },

  RegularEntity(optEq, uid, _dot, optName, optRole): EntityRef {
    const entity: EntityRef = {
      kind: "entity",
      uid: uidOf(uid.sourceString),
    };

    // `=UID` — exact match, no descendant-cone expansion (#891)
    if (optEq.children.length > 0) {
      entity.matchMode = "exact";
    }

    if (optName.children.length > 0) {
      entity.name = optName.interpret()[0].trim();
    }

    if (optRole.children.length > 0) {
      const roleData = optRole.interpret()[0];
      entity.role = roleData;
    }

    return entity;
  },

  StringEntity(strLit): Literal {
    return {
      kind: "literal",
      value: strLit.interpret(),
      type: "string",
    };
  },

  Role(_colon, roleSpec) {
    return roleSpec.interpret();
  },

  RoleSpec(role) {
    return role.interpret();
  },

  ComplexRole(uid, _dot, ident) {
    return {
      uid: uidOf(uid.sourceString),
      name: ident.sourceString.trim(),
    };
  },

  SimpleRole(ident) {
    return {
      uid: null,
      name: ident.sourceString.trim(),
    };
  },

  key(ident) {
    return ident.sourceString;
  },

  value(strLit) {
    return strLit.interpret();
  },

  number(_digits) {
    return this.sourceString;
  },

  identifier(_first, _rest) {
    return this.sourceString;
  },

  stringLiteral(_open, chars, _close) {
    return chars.sourceString;
  },

  _terminal() {
    return this.sourceString;
  },

  _iter(...children) {
    return children.map((child) => child.interpret());
  },
});

// Helper function to parse and interpret Gellish input
function parseGellish(input: string): GELIRResult {
  // Reset placeholder counter for each parse
  placeholderContext.counter = 0;

  const matchResult = myGrammar.match(input);
  if (matchResult.succeeded()) {
    return s(matchResult).interpret();
  } else {
    throw new Error("Parsing failed: " + matchResult.message);
  }
}

export class GellishParser {
  constructor() {}

  parse(queryString: string): GELIRResult {
    return parseGellish(queryString);
  }
}

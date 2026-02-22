// import ohm from 'ohm-js';
import { Fact } from '@relica/types';
import * as ohm from 'ohm-js';

// New QueryResult interface for supporting OR operations
export interface QueryResult {
  type: 'facts' | 'or_blocks' | 'or_statements';
  content: Fact[] | QueryResult[];
}

interface RegularEntity {
  type: 'regular';
  uid: number;
  name?: string;
  role?: string;
}

const myGrammar = ohm.grammar(String.raw`
Gellish {
  Document = Block ("||" Block)*

  Block = StatementGroup ("|" StatementGroup)*

  StatementGroup = (MetadataLine | Statement)+

  MetadataLine = "@" key "=" value

  Statement = (Entity | EntityCone) ">" (Entity | EntityCone) ">" (Entity | EntityCone)

  EntityCone = "["Entity"]"

  Entity = PlaceholderEntity | RegularEntity | StringEntity

  PlaceholderEntity = SimplePlaceholder | NumberedPlaceholder
  
  SimplePlaceholder = "?" ("." (identifier | stringLiteral))? Role?
  NumberedPlaceholder = number "." "?" ("." (identifier | stringLiteral))? Role?

  RegularEntity = number ("." (identifier | stringLiteral))? Role?
  
  StringEntity = stringLiteral

  Role = ":" RoleSpec
  
  RoleSpec = ComplexRole | SimpleRole
  ComplexRole = number "." identifier
  SimpleRole = identifier

  key = identifier
  value = stringLiteral
  number = digit+
  identifier = alnum (alnum | "_" | space)*
  stringLiteral = "\"" (~"\"" any)* "\""

  // Lexical rules
  space += comment
  comment = "//" (~"\n" any)* "\n"  -- singleLine
          | "/*" (~"*/" any)* "*/"  -- multiLine
}
`);

// Global context for tracking placeholders during parsing
const placeholderContext = {
  counter: 0,
  nextId: () => ++placeholderContext.counter,
};

const s = myGrammar.createSemantics();

s.addOperation('interpret', {
  Document(firstBlock, _pipe, restBlocks) {
    const blocks = [firstBlock.interpret(), ...restBlocks.interpret()];

    if (blocks.length === 1) {
      // Single block - return its content directly
      return blocks[0];
    } else {
      // Multiple blocks - return OR_BLOCKS structure
      return {
        type: 'or_blocks',
        content: blocks,
      };
    }
  },

  Block(firstGroup, _pipe, restGroups) {
    const groups = [firstGroup.interpret(), ...restGroups.interpret()];

    if (groups.length === 1) {
      // Single group - return its content directly
      return groups[0];
    } else {
      // Multiple groups - return OR_STATEMENTS structure
      return {
        type: 'or_statements',
        content: groups,
      };
    }
  },

  StatementGroup(items) {
    const processedItems = items.interpret();
    const facts = [];
    const metadataState = {};

    // Process items sequentially to handle metadata accumulation
    for (const item of processedItems) {
      if (item.type === 'metadata') {
        metadataState[item.key.toLowerCase()] = item.value;
      } else {
        // This is a fact (Statement no longer has type field)
        // Apply accumulated metadata to the fact
        const fact = { ...item, ...metadataState };
        facts.push(fact);
      }
    }

    return {
      type: 'facts',
      content: facts,
    };
  },

  MetadataLine(_at, key, _eq, value) {
    return {
      type: 'metadata',
      key: key.interpret(),
      value: value.interpret(),
    };
  },

  Statement(left, _gt1, relation, _gt2, right) {
    const leftEntity = left.interpret();
    const relationEntity = relation.interpret();
    const rightEntity = right.interpret();

    // Build fact directly in statement
    const fact: Fact = {
      lh_object_uid: itemUID(leftEntity) || 0,
      rel_type_uid: itemUID(relationEntity) || 0,
      rh_object_uid: itemUID(rightEntity) || 0,
      fact_uid: Date.now() + Math.random(), // Temporary UID generation
      intention: 'assertion',
    };

    // Add names only if they exist
    const lhName = itemString(leftEntity);
    if (lhName && lhName.trim()) {
      fact.lh_object_name = lhName.trim();
    }

    const relName = itemString(relationEntity);
    if (relName && relName.trim()) {
      fact.rel_type_name = relName.trim();
    }

    const rhName = itemString(rightEntity);
    if (rhName && rhName.trim()) {
      fact.rh_object_name = rhName.trim();
    }

    // Add roles only if they exist
    const lhRole = itemRole(leftEntity);
    if (lhRole) {
      if (lhRole.name && lhRole.name.trim()) {
        fact.lh_role_name = lhRole.name.trim();
      }
      if (lhRole.uid !== null) {
        fact.lh_role_uid = lhRole.uid;
      }
    }

    const rhRole = itemRole(rightEntity);
    if (rhRole) {
      if (rhRole.name && rhRole.name.trim()) {
        fact.rh_role_name = rhRole.name.trim();
      }
      if (rhRole.uid !== null) {
        fact.rh_role_uid = rhRole.uid;
      }
    }

    // Check for query intention
    if (
      isQueryItem(leftEntity) ||
      isQueryItem(relationEntity) ||
      isQueryItem(rightEntity)
    ) {
      fact.intention = 'question';
    }

    return {
      ...fact, // Just return the fact without type: 'statement'
    };
  },

  // Query(_) {
  //   return true;
  // },

  Entity(e) {
    return e.interpret();
  },

  PlaceholderEntity(e) {
    return e.interpret();
  },

  SimplePlaceholder(_qmark, _dot, optName, _optRole) {
    const interpretedName = optName.interpret();
    return {
      type: 'placeholder',
      number: null,
      uniqueId: placeholderContext.nextId(), // Assign unique ID for each ?
      name: interpretedName.length > 0 ? interpretedName[0].trim() : null,
    };
  },

  NumberedPlaceholder(num, _dot1, _qmark, _dot2, optName, _optRole) {
    const interpretedName = optName.interpret();
    return {
      type: 'placeholder',
      number: parseInt(num.sourceString, 10),
      name: interpretedName.length > 0 ? interpretedName[0].trim() : null,
    };
  },

  RegularEntity(num, _dot, optName, optRole): RegularEntity {
    const entity: RegularEntity = {
      type: 'regular',
      uid: parseInt(num.sourceString, 10),
    };

    if (optName.children.length > 0) {
      entity.name = optName.interpret()[0].trim();
    }

    if (optRole.children.length > 0) {
      entity.role = optRole.interpret()[0];
    }

    return entity;
  },

  StringEntity(strLit) {
    return {
      type: 'regular',
      uid: 1, // String entities get UID 1 (like placeholders)
      name: strLit.interpret(),
    };
  },

  Role(_colon, roleSpec) {
    return roleSpec.interpret();
  },

  RoleSpec(role) {
    return role.interpret();
  },

  ComplexRole(num, _dot, ident) {
    return {
      uid: parseInt(num.sourceString, 10),
      name: ident.sourceString,
    };
  },

  SimpleRole(ident) {
    return {
      uid: null,
      name: ident.sourceString,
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
function parseGellish(input) {
  // Reset placeholder counter for each parse
  placeholderContext.counter = 0;

  const matchResult = myGrammar.match(input);
  if (matchResult.succeeded()) {
    return s(matchResult).interpret();
  } else {
    throw new Error('Parsing failed: ' + matchResult.message);
  }
}

function itemUID(item) {
  if (item.type === 'regular') {
    return item.uid;
  } else if (item.type === 'placeholder') {
    // For numbered placeholders (1.?), return the number
    // For simple queries (?), use the assigned unique ID
    return item.number || item.uniqueId || 1;
  }
}

function itemRole(item) {
  if (item.type === 'regular') {
    return item.role;
  } else {
    return null;
  }
}

function itemString(item) {
  if (item.type === 'regular') {
    return item.name;
  } else if (item.type === 'placeholder') {
    return item.name;
  }
}

function isQueryItem(item: any): boolean {
  return item.type === 'placeholder';
}

export class GellishParser {
  private factCounter = 0;

  constructor() {}

  parse(queryString: string): QueryResult {
    const result = parseGellish(queryString);
    return this.processWithFactUIDs(result);
  }

  private processWithFactUIDs(result: QueryResult): QueryResult {
    if (result.type === 'facts') {
      // Process facts to add proper UIDs
      const facts = (result.content as Fact[]).map((fact) => ({
        ...fact,
        fact_uid: this.generateFactUID(),
      }));
      return {
        type: 'facts',
        content: facts,
      };
    } else {
      // Recursively process nested QueryResults
      const processedContent = (result.content as QueryResult[]).map((item) =>
        this.processWithFactUIDs(item),
      );
      return {
        type: result.type,
        content: processedContent,
      };
    }
  }

  private generateFactUID(): number {
    return Date.now() + this.factCounter++;
  }
}

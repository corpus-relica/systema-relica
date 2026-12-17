/**
 * The names and phrases dev records for the relations the readers read
 * (#1248), in fact UID order: [relation, name, forward phrases, backward
 * phrases]. Dev's 2012 phrases, given as Gellish 2020 records them (#17):
 * the forward ones as 6066 base phrases; 5138's as 2020 tags them.
 * Reader specs plug `devReadings()` into their Archivist mock so their
 * facts read the way dev reads them. Regenerate from dev if a relation's
 * phrases change.
 */
import { type ReadingsBook, bookFrom } from "../readings-book";
import { relationReadings } from "../relation-readings";
import { BACKWARD_PHRASE, FORWARD_PHRASE, Uid } from "@relica/types";

export const DEV_PHRASES: [Uid, string, string[], string[]][] = [
  [
    "1190",
    "assembly relation of a part in a whole individual physical object",
    ["is a part of", "is part of"],
    ["is an assembly of", "is a whole of", "has as part"],
  ],
  ["1199", "change of a state", ["is changed into"], ["is changed from"]],
  ["1254", "composition of an occurrence", [], []],
  [
    "1273",
    "information about an individual thing",
    ["is described by information"],
    ["is information about"],
  ],
  [
    "1281",
    "end point of period in time",
    ["terminates at"],
    ["is termination time of"],
  ],
  [
    "1384",
    "start point of period in time",
    ["begins at"],
    ["is starting time of"],
  ],
  [
    "1388",
    "temporal sequence of an occurrence",
    ["occurs before", "is a predecessor in time of"],
    ["is a successor in time of", "occurs after"],
  ],
  [
    "1393",
    "version association between objects",
    ["is a next version of"],
    ["is a previous version of"],
  ],
  [
    "1487",
    "connection relation",
    ["is connected with", "connection between physical objects"],
    ["is connected to"],
  ],
  [
    "1727",
    "possession of an aspect by an individual thing",
    ["has aspect", "has as aspect"],
    ["is an aspect of"],
  ],
  [
    "1922",
    "cause of begin or end by occurrence",
    [
      "cause of creation or termination of existence",
      "is the cause of",
      "has as effect",
    ],
    ["is caused by", "has as cause"],
  ],
  [
    "2069",
    "conceptual possession of an aspect by an individual thing",
    ["can have as aspect a", "can have a", "conceptually has a"],
    ["can be an aspect of a"],
  ],
  [
    "2070",
    "by definition being a possessor of a qualitative aspect",
    [
      "is by definition qualified by",
      "has by definition as qualitative aspect a",
      "has by definition as qualitative aspect",
      "is by definition",
    ],
    ["is a qualifying aspect of a", "is a qualitative aspect of a"],
  ],
  [
    "4648",
    "conceptual involvement in an occurrence",
    ["can involve a"],
    ["can be involved in a", "can have a role in a"],
  ],
  [
    "4650",
    "conceptual involvement as performer",
    ["can have as performer a", "can be performed by a"],
    ["can be a performer of a"],
  ],
  [
    "4652",
    "conceptual involvement as tool",
    ["can involve as tool a"],
    ["can be a tool in a"],
  ],
  [
    "4671",
    "cause of begin of state",
    ["is the cause of begin of"],
    ["has as cause of begin"],
  ],
  [
    "4672",
    "cause of end of state",
    ["is the cause of end of"],
    ["is terminated by"],
  ],
  [
    "4714",
    "conceptual playing of a role by an individual thing",
    [
      "can have a role as a",
      "possible kind of role for a kind of thing",
      "can be used as a",
    ],
    ["can be a role of a", "can be a role for a", "can be a usage of a"],
  ],
  [
    "4731",
    "conceptual first required role for members of a subtype of relation",
    ["requires a role-1 as a", "requires as first role a"],
    ["is a first required role in a"],
  ],
  [
    "4733",
    "conceptual second required role for members of a subtype of relation",
    ["requires a role-2 as a", "requires as second role a"],
    ["is a second required role in a"],
  ],
  // Gellish 2020's required-role relations (#16). Their forward phrases
  // are 6066 rows there, which nothing reads until #17.
  [
    "5944",
    "by definition being a first role in a relation",
    [],
    ["is by definition a first role in a"],
  ],
  [
    "5945",
    "by definition being a second role in a relation",
    [],
    ["is by definition a second role in a"],
  ],
  [
    "4760",
    "involvement as concerned",
    ["concerns"],
    ["is concerning", "is undergoing", "is subjected to"],
  ],
  [
    "4761",
    "involvement as performer",
    ["is performed by", "is executed by", "has as performer"],
    ["is performer in", "is performer of"],
  ],
  [
    "4767",
    "involvement in an occurrence",
    ["is involving"],
    ["is involved in"],
  ],
  [
    "4783",
    "conceptual involvement as input",
    ["can have as input a"],
    ["can be an input for a"],
  ],
  [
    "4784",
    "conceptual involvement as output",
    ["can have as output a", "can have as result a"],
    ["can be an output of a", "can be a result of a"],
  ],
  [
    "4785",
    "involvement as input",
    ["has as input"],
    ["is input in", "is input of", "is an input in", "is an input of"],
  ],
  [
    "4786",
    "involvement as output",
    ["has as output", "has as result"],
    ["is output of", "is result of", "is an output of", "is a result of"],
  ],
  ["4800", "location in time", [], []],
  [
    "4866",
    "birth at a date",
    ["is born at", "has as birth date"],
    ["is birth date of"],
  ],
  [
    "4871",
    "occurrence within period",
    ["happens within", "occurs within", "is happening within"],
    ["is time frame of"],
  ],
  [
    "4872",
    "occurrence during period",
    ["occurs during", "happens during"],
    ["is occurrence period of"],
  ],
  [
    "4996",
    "presentation of information on physical object",
    ["is presenter of"],
    ["is presented on"],
  ],
  [
    "5019",
    "conceptual requirement for involvement as performer",
    ["shall be a performer of a"],
    ["shall have as performer a", "shall be performed by a"],
  ],
  [
    "5020",
    "equality of an aspect to a qualitative aspect",
    ["is qualified as", "is equally high as"],
    ["is a qualitative value that qualifies", "is qualifier of"],
  ],
  [
    "5025",
    "equality between magnitude of an aspect and number on scale",
    [
      "maps on scale to",
      "=",
      "has on scale a value equal to",
      "has on scale as value",
    ],
    ["is on a scale the value of"],
  ],
  [
    "5046",
    "inclusion of information about an individual thing",
    ["is described in"],
    ["includes information about"],
  ],
  [
    "5083",
    "involvement as place of occurrence",
    ["has as place of occurrence"],
    ["is place of occurrence of"],
  ],
  [
    "5091",
    "conceptual realization of a fact",
    ["can be a realization of a"],
    ["can be realized by a"],
  ],
  [
    "5138",
    "being located in a physical object",
    ["is a location that includes", "is the location of"],
    ["is located in", "is present in", "is situated in"],
  ],
  [
    "5283",
    "by definition being a qualification of an intrinsic aspect",
    ["is by definition qualified as"],
    ["is by definition a qualification of a"],
  ],
  [
    "5343",
    "by definition being a role of an individual thing",
    ["can by definition have a role as a"],
    ["is by definition a role of a"],
  ],
  [
    "5418",
    "conceptual requirement for an involvement as output in an occurrence",
    ["shall be an output of a", "shall have a role as output of a"],
    ["shall have as output a"],
  ],
  ["5444", "inclusion of information", ["includes"], ["is included in"]],
  ["5448", "being in state", ["is in state"], ["is a state of"]],
  [
    "5530",
    "by definition being involved as concerned",
    ["is by definition intended as indergoer of a"],
    ["is by definition concerning a"],
  ],
  [
    "5586",
    "information related to an individual thing",
    ["is associated with information"],
    ["is information associated with"],
  ],
  [
    "5620",
    "by definition being qualitative information about objects of a specified kind",
    ["can by definition be described by"],
    [
      "is by definition information about a",
      "contains by definition information about a",
    ],
  ],
  [
    "5630",
    "inclusion of qualitative information in larger information",
    ["includes as information"],
    ["is information that is included in"],
  ],
  [
    "5644",
    "involvement as participant",
    ["has as participant"],
    ["is participant in", "is participant of"],
  ],
  [
    "5652",
    "conceptual possession of a discriminating aspect",
    ["has subtypes that have as discriminating aspect a"],
    ["is a discriminating aspect for subtypes of"],
  ],
  [
    "5738",
    "by definition being possessor of an intrinsic aspect",
    ["has by definition as possible intrinsic aspect a"],
    ["is by definition an intrinsic aspect of a"],
  ],
  [
    "5758",
    "by definition being involved as mechanism",
    ["is by definition intended as mechanism in a"],
    ["has by definition as possible mechanism a"],
  ],
  [
    "5795",
    "by definition being involved as output in an occurrence",
    ["is by definition an output of a"],
    ["has by definition as output a"],
  ],
  [
    "5848",
    "by definition being possessor of a qualitative intrinsic aspect",
    ["has by definition as qualitative intrinsic aspect a"],
    ["is by definition a qualitative intrinsic aspect of a"],
  ],
  ["1000000257", "involvement as cook", [], []],
  ["1000000258", "involvement as server", [], []],
  ["1000000259", "involvement as diner", [], []],
  ["1000003806", "involvement as facilitator", [], []],
  ["1000004332", "is depicted in", [], ["is a depiction of"]],
  ["1000006591", "involvement as product", [], ["is product of"]],
  ["1000006592", "involvement as consumed", [], ["is consumed in"]],
  ["1000006675", "involvement as driver", [], ["is driver in"]],
  ["1000006676", "involvement as witness", [], ["is witness of"]],
  ["1000006677", "involvement as plaintiff", [], ["is plaintiff in"]],
  ["1000006678", "involvement as defendant", [], ["is defendant in"]],
];

const byUid = new Map(DEV_PHRASES.map((row) => [row[0], row]));

/**
 * A book of every relation above, as `loadReadings` would build it, for
 * specs of pure helpers that take one.
 */
export function devBook(): ReadingsBook {
  return bookFrom(
    DEV_PHRASES.map(([relation, name, forward, backward]) =>
      relationReadings(relation, name, forward, backward),
    ),
  );
}

const phraseFact = (relation: Uid, phrase: string, fact_uid: Uid) => ({
  fact_uid,
  lh_object_uid: relation,
  lh_object_name: phrase,
  rel_type_uid: "0",
  rh_object_uid: relation,
});

/**
 * The Archivist methods `loadReadings` asks, answering from DEV_PHRASES:
 * spread into a reader spec's Archivist mock. `subtypesOf5138` are the
 * relations under 5138 (e.g. "residing in").
 */
export function devReadings(subtypesOf5138: Uid[] = []) {
  return {
    getFactsWithExactRelation: jest.fn(
      async (uid: Uid, rel: Uid, _scope?: Uid[]) => {
        const row = byUid.get(uid);
        if (!row || (rel !== FORWARD_PHRASE && rel !== BACKWARD_PHRASE)) {
          return [];
        }
        const phrases = rel === FORWARD_PHRASE ? row[2] : row[3];
        return phrases.map((p, i) => phraseFact(row[0], p, `${rel}0${i}`));
      },
    ),
    getDefinitiveFactsBatch: jest.fn(async (uids: Uid[], _scope?: Uid[]) =>
      uids.map((uid) => ({
        uid,
        facts: [{ lh_object_name: byUid.get(uid)?.[1] ?? "" }],
      })),
    ),
    getConeUids: jest.fn(
      async (uid: Uid, _scope?: Uid[]) =>
        new Set([uid, ...(uid === "5138" ? subtypesOf5138 : [])]),
    ),
  };
}

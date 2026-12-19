import {
  DeleteScope,
  libraryReadOnlyMessage,
  namedUpdateDeniedMessage,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import {
  EntityRetrievalService,
  RENAME_COLLECTION_REFUSAL,
  RENAME_METHOD_REFUSAL,
  RENAME_SYSTEM_KIND_REFUSAL,
} from "../entity-retrieval.service";
import { Uid } from "@relica/types";

/**
 * #1074: entity rename applies its rules here, at the data. The scope only
 * describes the caller:
 * - every fact defining the entity (1146/1225/1726) must be in a collection
 *   the caller may write: their own default, or visible for an admin; a
 *   global fact is admin-only; an entity with no defining fact is refused;
 * - only then, collection entities, method definitions and the system kinds
 *   found by name are refused for everyone (the last two until #1077).
 */
const OWN_DEFAULT = "500";
const PUBLIC = "600";
const HIDDEN = "700";

const WIDGET = "42";
const PERSONAL_COLLECTION_KIND = "971000"; // a subtype of 970178, per the cone
const METHOD_DEF_KIND = "1000000176";

const userScope: DeleteScope = {
  visibleCollections: [OWN_DEFAULT, PUBLIC],
  writableCollections: [OWN_DEFAULT],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

const defining = (
  rel_type_uid: Uid,
  rh_object_uid: Uid,
  collection_uid: Uid | null,
  lh_object_name = "widget",
) => ({
  fact_uid: "1",
  rel_type_uid,
  rh_object_uid,
  lh_object_name,
  collection_uid,
});

describe("EntityRetrievalService.renameEntity — caller scope (#1074)", () => {
  let client: { query: jest.Mock; release: jest.Mock };
  let getClient: jest.Mock;
  let service: EntityRetrievalService;
  let definingRows: any[];
  let methodKindRows: any[];

  const statements = () => client.query.mock.calls.map(([sql]) => sql);
  const updates = () =>
    statements().filter((sql: string) => /^\s*UPDATE/.test(sql));

  const rename = (scope: DeleteScope | null) =>
    service.renameEntity(WIDGET, "gadget", scope);

  beforeEach(() => {
    definingRows = [defining("1146", "730044", OWN_DEFAULT)];
    methodKindRows = [];
    client = {
      query: jest.fn(async (sql: string) => {
        if (/^\s*SELECT fact_uid, rel_type_uid/.test(sql))
          return { rows: definingRows };
        if (/^\s*SELECT 1 FROM facts/.test(sql))
          return { rows: methodKindRows };
        if (/^\s*UPDATE/.test(sql)) return { rows: [], rowCount: 1 };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    getClient = jest.fn().mockResolvedValue(client);
    service = new EntityRetrievalService(
      {
        allDescendantsOf: jest
          .fn()
          .mockResolvedValue([PERSONAL_COLLECTION_KIND]),
      } as any,
      { getClient } as any,
      {} as any,
    );
  });

  it("lets a caller rename an entity defined in their own default", async () => {
    const result = await rename(userScope);

    expect(result.success).toBe(true);
    expect(updates()).toHaveLength(8);
    expect(statements()).toContain("COMMIT");
  });

  it("refuses a non-admin an entity defined in a public collection", async () => {
    definingRows = [defining("1146", "730044", PUBLIC)];

    const result = await rename(userScope);

    expect(result).toEqual({ success: false, error: UPDATE_DENIED_MESSAGE });
    expect(updates()).toEqual([]);
    expect(statements()).toContain("ROLLBACK");
  });

  it("lets an admin rename an entity defined in a visible collection", async () => {
    definingRows = [defining("1146", "730044", PUBLIC)];

    expect((await rename(adminScope)).success).toBe(true);
  });

  it("refuses an admin an entity defined in a collection they cannot see", async () => {
    definingRows = [defining("1146", "730044", HIDDEN)];

    const result = await rename(adminScope);

    expect(result.error).toBe(UPDATE_DENIED_MESSAGE);
    expect(updates()).toEqual([]);
  });

  it("lets only an admin rename an entity with a global defining fact", async () => {
    definingRows = [defining("1146", "730044", null)];

    expect((await rename(userScope)).error).toBe(UPDATE_DENIED_MESSAGE);
    expect((await rename(adminScope)).success).toBe(true);
  });

  it("requires EVERY defining fact to be writable", async () => {
    definingRows = [
      defining("1146", "730044", OWN_DEFAULT),
      defining("1726", "790229", PUBLIC),
    ];

    expect((await rename(userScope)).error).toBe(UPDATE_DENIED_MESSAGE);
    expect(updates()).toEqual([]);
  });

  it("refuses an entity with no defining fact", async () => {
    definingRows = [];

    expect((await rename(adminScope)).error).toBe(UPDATE_DENIED_MESSAGE);
  });

  it("refuses a collection entity, pointing to collection update", async () => {
    definingRows = [defining("1225", PERSONAL_COLLECTION_KIND, OWN_DEFAULT)];

    const result = await rename(userScope);

    expect(result.error).toBe(RENAME_COLLECTION_REFUSAL);
    expect(updates()).toEqual([]);
  });

  it("refuses a method definition (#1077)", async () => {
    definingRows = [defining("1225", METHOD_DEF_KIND, OWN_DEFAULT)];
    methodKindRows = [{ "?column?": 1 }];

    const result = await rename(adminScope);

    expect(result.error).toBe(RENAME_METHOD_REFUSAL);
    expect(updates()).toEqual([]);
  });

  it.each([
    [
      "the method-definition kind",
      "1146",
      "911621",
      "Relica method definition",
    ],
    [
      "the personal-collection kind",
      "1146",
      "970178",
      "personal collection of facts",
    ],
    [
      "the public-collections entity",
      "1225",
      "1330",
      "public fact collections",
    ],
  ])("refuses %s (#1077)", async (_label, rel, rh, name) => {
    definingRows = [defining(rel, rh, null, name)];

    const result = await rename(adminScope);

    expect(result.error).toBe(RENAME_SYSTEM_KIND_REFUSAL);
    expect(updates()).toEqual([]);
  });

  it("never tells a caller who may not rename what the entity is", async () => {
    definingRows = [defining("1225", METHOD_DEF_KIND, PUBLIC)];
    methodKindRows = [{ "?column?": 1 }];

    expect((await rename(userScope)).error).toBe(UPDATE_DENIED_MESSAGE);
  });

  it("an internal (null) caller skips the caller rules but not the guard", async () => {
    definingRows = [defining("1146", "730044", HIDDEN)];
    expect((await rename(null)).success).toBe(true);

    definingRows = [
      defining("1146", "911621", null, "Relica method definition"),
    ];
    expect((await rename(null)).error).toBe(RENAME_SYSTEM_KIND_REFUSAL);
  });

  describe("naming the collection in the way (#1340)", () => {
    const LIBRARY = "1049";
    const MARCS = "1000000000";
    const named = (collection_uid: Uid, collection_name: string) => ({
      ...defining("1146", "730044", collection_uid, "physical object"),
      collection_name,
    });
    const caller = (overrides: Partial<DeleteScope>): DeleteScope => ({
      visibleCollections: [OWN_DEFAULT, LIBRARY, MARCS],
      writableCollections: [OWN_DEFAULT],
      isAdmin: false,
      ...overrides,
    });

    it("names a visible collection the caller may not change", async () => {
      definingRows = [named(MARCS, "Marc's Facts")];

      const result = await rename(caller({}));

      expect(result.error).toBe(
        namedUpdateDeniedMessage('"physical object"', "Marc's Facts"),
      );
      expect(updates()).toEqual([]);
    });

    it("refuses the library inside a method call, admins included", async () => {
      definingRows = [named(LIBRARY, "facts about concepts")];
      const message = libraryReadOnlyMessage(
        'The definition of "physical object"',
        { uid: LIBRARY, name: "facts about concepts" },
      );

      for (const isAdmin of [true, false]) {
        const result = await rename(caller({ isAdmin, libraryReadOnly: true }));
        expect(result.error).toBe(message);
      }
      expect(updates()).toEqual([]);
    });

    it("still lets an admin rename the library outside a method call", async () => {
      definingRows = [named(LIBRARY, "facts about concepts")];

      expect((await rename(caller({ isAdmin: true }))).success).toBe(true);
    });

    it("refuses a global definition inside a method call", async () => {
      definingRows = [
        { ...defining("1146", "730044", null), collection_name: null },
      ];

      const result = await rename(
        caller({ isAdmin: true, libraryReadOnly: true }),
      );

      expect(result.error).toContain("the library (a global fact)");
    });

    it("stays opaque when any defining fact is hidden", async () => {
      definingRows = [
        named(LIBRARY, "facts about concepts"),
        { ...named(HIDDEN, "someone's facts"), rel_type_uid: "1726" },
      ];

      const result = await rename(
        caller({ isAdmin: true, libraryReadOnly: true }),
      );

      expect(result.error).toBe(UPDATE_DENIED_MESSAGE);
    });

    it("lets a method rename what isn't in the library", async () => {
      definingRows = [named(MARCS, "Marc's Facts")];

      const result = await rename(
        caller({ writableCollections: [MARCS], libraryReadOnly: true }),
      );

      expect(result.success).toBe(true);
    });
  });
});

describe("the rename refusals", () => {
  it("name public issue #99", () => {
    expect(RENAME_METHOD_REFUSAL).toContain("(#99)");
    expect(RENAME_SYSTEM_KIND_REFUSAL).toContain("(#99)");
  });
});

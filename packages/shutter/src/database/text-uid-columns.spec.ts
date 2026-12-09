import {
  UID_COLUMNS,
  uidColumnsNotText,
  uidColumnsNotTextMessage,
} from "./text-uid-columns";
import { UserSettings } from "../entities/user-settings.entity";
import { getMetadataArgsStorage } from "typeorm";

// #29: Shutter's three UID columns are text, and Shutter refuses a database
// that still holds them as whole numbers (synchronize would empty them).

describe("Shutter's UID columns (#29)", () => {
  it("are text with collation C on the entity, the list a list of text", () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (c) => c.target === UserSettings,
    );
    const declared = Object.fromEntries(
      columns
        .filter((c) =>
          (UID_COLUMNS as readonly string[]).includes(c.propertyName),
        )
        .map((c) => [
          c.propertyName,
          {
            type: c.options.type,
            collation: c.options.collation,
            array: c.options.array ?? false,
          },
        ]),
    );
    expect(declared).toEqual({
      default_collection_id: { type: "text", collation: "C", array: false },
      person_uid: { type: "text", collation: "C", array: false },
      owned_collection_ids: { type: "text", collation: "C", array: true },
    });
  });

  it("pass a text install, and a database with no user_settings yet", () => {
    expect(
      uidColumnsNotText([
        { column: "id", type: "integer" },
        { column: "user_id", type: "integer" },
        { column: "default_collection_id", type: "text" },
        { column: "person_uid", type: "text" },
        { column: "owned_collection_ids", type: "text[]" },
      ]),
    ).toEqual([]);
    expect(uidColumnsNotText([])).toEqual([]);
  });

  it("name every UID column that is still a whole number, and no other column", () => {
    const wrong = uidColumnsNotText([
      { column: "id", type: "integer" },
      { column: "user_id", type: "integer" },
      { column: "default_collection_id", type: "integer" },
      { column: "person_uid", type: "bigint" },
      { column: "owned_collection_ids", type: "integer[]" },
    ]);
    expect(wrong.map((c) => c.column)).toEqual([...UID_COLUMNS]);
    const message = uidColumnsNotTextMessage("postgres", wrong);
    expect(message).toContain(`won't start on database "postgres"`);
    expect(message).toContain(
      "default_collection_id integer, person_uid bigint, owned_collection_ids integer[]",
    );
    expect(message).toContain("Nothing was changed.");
  });
});

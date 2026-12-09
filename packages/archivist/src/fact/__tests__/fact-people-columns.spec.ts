import { normalisedRows } from "../../method-runtime/script/script-key";

/**
 * #1453: creator_uid (Gellish column 13, "UID of creator of fact") and
 * author_uid (column 6, "UID of author of latest change") are UID columns:
 * a script's key renames a UID the run minted in them like any other.
 */
describe("creator and author UID columns (#1453)", () => {
  it("the script key counts creator_uid and author_uid as UID columns", () => {
    const MINTED = "1000009999";
    const [row] = normalisedRows(
      [
        {
          fact_uid: "2000009999",
          lh_object_uid: MINTED,
          creator_uid: MINTED,
          author_uid: MINTED,
        },
      ],
      [MINTED],
      ["2000009999"],
    );
    // a UID the run minted is renamed by its order, in every UID column
    expect(row.lh_object_uid).toBe("new#1");
    expect(row.creator_uid).toBe("new#1");
    expect(row.author_uid).toBe("new#1");
  });
});

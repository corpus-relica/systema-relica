import { withNumericColumns } from "../../graph/numeric-columns";
import { normalisedRows } from "../../method-runtime/script/script-key";

/**
 * #1453: creator_uid (Gellish column 13, "UID of creator of fact") and
 * author_uid (column 6, "UID of author of latest change") are bigint UID
 * columns, so they read back as numbers, and a script's key renames a UID
 * the run minted in them like any other UID column.
 */
describe("creator and author UID columns (#1453)", () => {
  it("withNumericColumns answers creator_uid and author_uid as numbers", () => {
    const row = withNumericColumns({
      fact_uid: "2000000001",
      creator_uid: "1000000081",
      author_uid: "1000006983",
    });
    expect(row.creator_uid).toBe(1000000081);
    expect(row.author_uid).toBe(1000006983);

    const unset = withNumericColumns({ creator_uid: null, author_uid: null });
    expect(unset.creator_uid).toBeNull();
    expect(unset.author_uid).toBeNull();
  });

  it("the script key counts creator_uid and author_uid as UID columns", () => {
    const MINTED = 1000009999;
    const [row] = normalisedRows(
      [
        {
          fact_uid: 2000009999,
          lh_object_uid: MINTED,
          creator_uid: MINTED,
          author_uid: MINTED,
        },
      ],
      [MINTED],
      [2000009999],
    );
    // a UID the run minted is renamed by its order, in every UID column
    expect(row.lh_object_uid).toBe("new#1");
    expect(row.creator_uid).toBe("new#1");
    expect(row.author_uid).toBe("new#1");
  });
});

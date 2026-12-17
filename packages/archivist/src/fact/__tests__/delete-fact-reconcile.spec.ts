import { FactService } from "../fact.service";
import { deleteFactQuery } from "../../graph/queries.pg";
import { valueUsesQuery } from "../value-in-use";
import { groundingQuery, staysDefinedQuery } from "../grounding";
import type { Uid } from "@relica/types";

/**
 * #1047: deleting a 1146/1726 fact changes the taxonomy, so deleteFact
 * reconciles the fact's lh after COMMIT. Other deletes touch no cache.
 * A 1146/1726/1225 delete is judged for cutting things off first (#1073):
 * here every thing stays grounded.
 */
describe("FactService.deleteFact taxonomy reconcile (#1047)", () => {
  let log: string[];
  let client: { query: jest.Mock; release: jest.Mock };
  let reconcile: jest.Mock;

  const serviceFor = (row: any) =>
    new FactService(
      { getClient: jest.fn().mockResolvedValue(client) } as any,
      { _getFactInternal: jest.fn().mockResolvedValue(row) } as any,
      { reconcile, allDescendantsOf: jest.fn(async () => []) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

  const fact = (rel_type_uid: Uid) => ({
    fact_uid: "9",
    lh_object_uid: "101",
    rel_type_uid,
    rh_object_uid: "202",
    collection_uid: "500",
  });

  beforeEach(() => {
    log = [];
    client = {
      query: jest.fn(async (sql: string, params?: unknown[]) => {
        log.push(
          sql === deleteFactQuery
            ? "DELETE"
            : sql === valueUsesQuery
              ? "USES"
              : sql === staysDefinedQuery
                ? "DEFINED"
                : sql === groundingQuery
                  ? "GROUNDED"
                  : sql,
        );
        if (sql === groundingQuery) {
          return {
            rows: (params[0] as Uid[]).map((uid) => ({
              uid,
              exists: true,
              lineage: true,
              grounded: true,
            })),
          };
        }
        return {
          rows:
            sql === staysDefinedQuery
              ? [{ defined: true, mentioned: true }]
              : [],
        };
      }),
      release: jest.fn(),
    };
    reconcile = jest.fn(async (uids) => {
      log.push(`reconcile ${uids}`);
    });
  });

  it("reconciles the lh of a deleted 1146 fact after COMMIT", async () => {
    await serviceFor(fact("1146")).deleteFact("9", null);

    expect(log).toEqual([
      "BEGIN",
      "DEFINED",
      "GROUNDED",
      "GROUNDED",
      "DELETE",
      "COMMIT",
      "reconcile 101",
    ]);
  });

  // A value's link is checked for uses first (#1122).
  it('reconciles the lh of a deleted "1726" fact after COMMIT', async () => {
    await serviceFor(fact("1726")).deleteFact("9", null);

    expect(log).toEqual([
      "BEGIN",
      "USES",
      "DEFINED",
      "GROUNDED",
      "GROUNDED",
      "DELETE",
      "COMMIT",
      "reconcile 101",
    ]);
  });

  it("reconciles nothing for a fact outside the taxonomy", async () => {
    await serviceFor(fact("1225")).deleteFact("9", null);

    // A classification is a defining fact (#810), not a taxonomy one.
    expect(log).toEqual([
      "BEGIN",
      "DEFINED",
      "GROUNDED",
      "GROUNDED",
      "DELETE",
      "COMMIT",
      "reconcile ",
    ]);
  });

  it("reconciles nothing when the delete rolls back", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql === deleteFactQuery) throw new Error("boom");
      return { rows: [{ defined: true, mentioned: true }] };
    });

    await expect(
      serviceFor(fact("1146")).deleteFact("9", null),
    ).rejects.toThrow("boom");
    expect(reconcile).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
  });
});

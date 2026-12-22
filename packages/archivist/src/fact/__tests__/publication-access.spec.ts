import type { DeleteScope } from "@relica/websocket-contracts";
import {
  assertPublicationAllowed,
  judgePublication,
  PublicationRefusedError,
} from "../publication-access";
import { CreateDeniedError } from "../create-access";
import { FactService } from "../fact.service";
import { UpdateDeniedError } from "../update-access";

const GROUP = "1000001894";
const OWN = "1000000500";
const PUBLIC = "1000000600";
const HIDDEN = "1000000700";

const user: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  defaultCollectionId: OWN,
  isAdmin: false,
};
const admin: DeleteScope = { ...user, isAdmin: true };

const membership = (of: unknown, collection_uid: unknown = null) => ({
  lh_object_uid: of,
  rel_type_uid: "1227" as unknown,
  rh_object_uid: GROUP as unknown,
  collection_uid,
});

describe("who may make a collection public (#182)", () => {
  const judge = (fact: any, scope: DeleteScope | null) =>
    judgePublication(fact, GROUP, scope);

  it("refuses a non-admin a membership fact, wherever it is stored", () => {
    for (const of of [OWN, PUBLIC, HIDDEN]) {
      for (const storedIn of [OWN, PUBLIC, null, undefined]) {
        expect(judge(membership(of, storedIn), user)).toBe("denied");
      }
    }
  });

  it("refuses an admin a membership fact that is not global or names an unseen collection", () => {
    expect(judge(membership(OWN), admin)).toBe("allowed");
    expect(judge(membership(OWN, OWN), admin)).toBe("not-global");
    expect(judge(membership(HIDDEN), admin)).toBe("denied");
    expect(judge(membership(HIDDEN, OWN), admin)).toBe("denied");
  });

  it("reads a UID sent as a number as the UID it is stored as", () => {
    const sent = {
      ...membership(Number(OWN), OWN),
      rel_type_uid: Number("1227"),
      rh_object_uid: Number(GROUP),
    };
    expect(judge(sent, user)).toBe("denied");
  });

  it("leaves other facts, other groups and internal writers alone", () => {
    expect(judge({ ...membership(OWN), rel_type_uid: "1190" }, user)).toBe(
      "allowed",
    );
    expect(judge({ ...membership(OWN), rh_object_uid: "970178" }, user)).toBe(
      "allowed",
    );
    expect(judge(membership(HIDDEN, OWN), null)).toBe("allowed");
    expect(judgePublication(membership(OWN), null, user)).toBe("allowed");
  });

  it("looks the group up only for a membership fact, and throws the caller's denial", async () => {
    const run = jest.fn(async () => [{ uid: GROUP }]) as any;
    const denied = () => new CreateDeniedError();

    await assertPublicationAllowed(
      run,
      [{ ...membership(OWN), rel_type_uid: "1190" }],
      user,
      denied,
    );
    await assertPublicationAllowed(run, [membership(OWN)], null, denied);
    expect(run).not.toHaveBeenCalled();

    await expect(
      assertPublicationAllowed(run, [membership(OWN)], user, denied),
    ).rejects.toThrow(CreateDeniedError);
    await expect(
      assertPublicationAllowed(run, [membership(OWN, OWN)], admin, denied),
    ).rejects.toThrow(PublicationRefusedError);
  });
  it("judges an update by the fact it would leave", async () => {
    const stored = {
      fact_uid: "2000000001",
      ...membership(OWN, OWN),
      full_definition: "",
    };
    const update = async (
      before: Record<string, unknown>,
      changes: Record<string, unknown>,
      scope: DeleteScope = user,
    ) => {
      const execQuery = jest.fn(async (sql: string) =>
        sql.includes("UPDATE facts") ? [before] : [{ uid: GROUP }],
      );
      const service = new FactService(
        { execQuery } as any,
        { _getFactInternal: async () => before } as any,
        { reconcile: jest.fn() } as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      const updates = [{ fact_uid: "2000000001", ...changes }];
      const upFront = await service
        .assertUpdatesAllowed(updates, scope)
        .catch((error) => error);
      const atTheWrite = await service
        .upsertFact("2000000001", changes, scope, { removing: [], adding: [] })
        .then(
          () => undefined,
          (error) => error,
        );
      expect(atTheWrite?.constructor).toBe(upFront?.constructor);
      return upFront;
    };
    const other = { ...stored, rel_type_uid: "1190" };

    expect(await update(other, { rel_type_uid: "1227" })).toBeInstanceOf(
      UpdateDeniedError,
    );
    expect(await update(stored, { lh_object_uid: HIDDEN })).toBeInstanceOf(
      UpdateDeniedError,
    );
    expect(await update(other, { full_definition: "x" })).toBeUndefined();
    expect(
      await update(
        { ...stored, collection_uid: null },
        { full_definition: "x" },
        admin,
      ),
    ).toBeUndefined();
    expect(
      await update(
        { ...stored, collection_uid: null },
        { collection_uid: OWN },
        admin,
      ),
    ).toBeInstanceOf(PublicationRefusedError);
  });
});

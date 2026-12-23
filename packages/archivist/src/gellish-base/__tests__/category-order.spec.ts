import {
  ASPECT_UID,
  INFORMATION_UID,
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  RELATION_UID,
  ROLE_UID,
  STATE_UID,
} from "../../bootstrapping";
import { CATEGORY_PRECEDENCE } from "../../linearization/parent-order";
import { GellishBaseService } from "../gellish-base.service";

const CATEGORY_OF_ROOT: Record<string, string> = {
  [PHYSICAL_OBJECT_UID]: "physical object",
  [ROLE_UID]: "role",
  [INFORMATION_UID]: "information",
  [ASPECT_UID]: "aspect",
  [OCCURRENCE_UID]: "occurrence",
  [STATE_UID]: "state",
  [RELATION_UID]: "relation",
};
const THING = "1000000001";

function serviceWhere(rootsAbove: (uid: string) => readonly string[]) {
  const execQuery = jest.fn(async (): Promise<unknown[]> => []);
  const allDescendantsOf = jest.fn(async (root: string) =>
    [THING, ...CATEGORY_PRECEDENCE].filter(
      (uid) => uid !== root && rootsAbove(uid).includes(root),
    ),
  );
  const service = new GellishBaseService(
    { execQuery } as any,
    { allDescendantsOf } as any,
  );
  return { service, execQuery };
}

describe("the order of the categories", () => {
  it("a thing under several roots gets the category its lineage reaches first", async () => {
    for (const [rank, first] of CATEGORY_PRECEDENCE.entries()) {
      const { service } = serviceWhere((uid) =>
        uid === THING ? CATEGORY_PRECEDENCE.slice(rank) : [],
      );
      expect([first, await service._getCategoryInternal(THING)]).toEqual([
        first,
        CATEGORY_OF_ROOT[first],
      ]);
    }
  });

  it("each category's root is in that category", async () => {
    for (const [rank, root] of CATEGORY_PRECEDENCE.entries()) {
      const { service } = serviceWhere((uid) =>
        uid === root ? CATEGORY_PRECEDENCE.slice(rank + 1) : [],
      );
      expect([root, await service._getCategoryInternal(root)]).toEqual([
        root,
        CATEGORY_OF_ROOT[root],
      ]);
    }
  });

  it("the metadata query ranks categories in the order lineages do", async () => {
    const { service, execQuery } = serviceWhere(() => []);
    const things = CATEGORY_PRECEDENCE.map((_, rank) => String(rank + 101));
    execQuery.mockResolvedValue(
      things.map((uid, rank) => ({
        uid,
        nature: "kind",
        category_index: rank + 1,
      })),
    );

    const { entities } = await service.getEntitiesMetadata(things, ["10"]);

    const [, params] = execQuery.mock.calls[0] as unknown as [
      string,
      unknown[],
    ];
    expect(params[2]).toEqual(CATEGORY_PRECEDENCE);
    expect(entities.map(({ category }) => category)).toEqual(
      CATEGORY_PRECEDENCE.map((root) =>
        CATEGORY_OF_ROOT[root].replace(" ", "-"),
      ),
    );
  });
});

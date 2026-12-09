import { NATIVE_READERS, NEXT_VERSION_OF } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";

/**
 * #1186 `getVersions` / `getCurrentVersions`: the version tree is
 * Archivist's relation tree along 1393 (#1358, the walk itself is pinned in
 * `fact/__tests__/relation-tree.spec.ts`), the same one Clarity2's value
 * model reads, so the methods and the panel answer alike.
 */
describe("the native version readers (#1186, #1358)", () => {
  const relationTree = jest.fn(async () => ({
    members: ["61", "62", "63"],
    links: [],
    ends: ["62", "63"],
    truncated: false,
  }));
  const ctx = {
    entityUid: "62",
    visibleCollections: ["1000"],
    factService: { relationTree },
    params: {},
  } as unknown as MethodContext;

  beforeEach(() => relationTree.mockClear());

  it("getVersions answers the tree's members, read along 1393 in the caller's scope", async () => {
    expect(await NATIVE_READERS.getVersions(ctx)).toEqual({
      versions: ["61", "62", "63"],
    });
    expect(relationTree).toHaveBeenCalledWith("62", NEXT_VERSION_OF, ["1000"]);
  });

  it("getCurrentVersions answers the tree's ends", async () => {
    expect(await NATIVE_READERS.getCurrentVersions(ctx)).toEqual({
      current: ["62", "63"],
    });
    expect(relationTree).toHaveBeenCalledWith("62", NEXT_VERSION_OF, ["1000"]);
  });
});

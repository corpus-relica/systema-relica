import { lastValueFrom, of } from "rxjs";
import { CollectionScopeInterceptor } from "./collection-scope.interceptor";

/**
 * #1454: a method run by an srt_ token (relica-mcp, the SDK) writes the
 * token's user as author_uid. The token's own validation carries no person
 * UID, so the interceptor takes the one the user's settings name, from the
 * scope it resolves anyway; a token's own person UID is kept when the
 * settings name none.
 */
describe("CollectionScopeInterceptor person UID (#1454)", () => {
  const run = async (
    user: Record<string, unknown>,
    scope: Record<string, unknown>,
  ) => {
    const request: any = { user: { ...user } };
    const interceptor = new CollectionScopeInterceptor({
      resolveForJwt: jest.fn().mockResolvedValue({
        visibleCollections: ["500"],
        defaultCollectionId: "500",
        ownedCollections: ["500"],
        activeEnvironmentId: null,
        ...scope,
      }),
    } as any);
    const context: any = {
      switchToHttp: () => ({ getRequest: () => request }),
    };
    await lastValueFrom(
      await interceptor.intercept(context, { handle: () => of(null) }),
    );
    return request.user;
  };

  it("takes the person UID from the resolved scope when the token carries none", async () => {
    const user = await run(
      { userId: "36", username: "benson", jwt: "srt_x", personUid: null },
      { personUid: "1000006983" },
    );
    expect(user).toMatchObject({
      username: "benson",
      personUid: "1000006983",
      visibleCollections: ["500"],
      defaultCollectionId: "500",
    });
  });

  it("keeps the token's person UID when the scope has none", async () => {
    expect(
      (
        await run(
          { userId: "36", jwt: "a.b.c", personUid: "1000006983" },
          { personUid: null },
        )
      ).personUid,
    ).toBe("1000006983");
    // neither: null
    expect(
      (await run({ userId: "36", jwt: "a.b.c" }, { personUid: null }))
        .personUid,
    ).toBeNull();
  });
});

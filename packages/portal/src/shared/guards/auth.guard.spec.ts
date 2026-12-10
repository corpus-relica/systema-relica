import { AuthGuard } from "./auth.guard";
import { AuthMiddleware } from "../middleware/auth.middleware";

/**
 * #32: a token's scope claims reach a handler only as UID text. A token
 * minted before the move to text carries numbers, which Archivist would
 * match against nothing; routes with CollectionScopeInterceptor re-read the
 * scope anyway, and the others see an empty scope until the next sign-in.
 */
describe("token scope claims (#32)", () => {
  const user = (claims: Record<string, unknown>) => ({
    valid: true,
    user: {
      userId: "36",
      username: "benson",
      email: "b@example.com",
      admin: false,
      ...claims,
    },
  });

  const viaGuard = async (validation: unknown) => {
    const shutter = { validateToken: jest.fn().mockResolvedValue(validation) };
    const reflector = { get: jest.fn().mockReturnValue(false) };
    const guard = new AuthGuard(shutter as any, reflector as any);
    const request: any = { headers: { authorization: "Bearer a.b.c" } };
    const context: any = {
      getHandler: () => undefined,
      getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => request }),
    };
    await guard.canActivate(context);
    return request.user;
  };

  const viaMiddleware = async (validation: unknown) => {
    const shutter = { validateToken: jest.fn().mockResolvedValue(validation) };
    const middleware = new AuthMiddleware(shutter as any);
    const request: any = { headers: { authorization: "Bearer a.b.c" } };
    await middleware.use(request, {} as any, jest.fn());
    return request.user;
  };

  it.each([
    ["AuthGuard", viaGuard],
    ["AuthMiddleware", viaMiddleware],
  ])("%s keeps text claims as they are", async (_name, run) => {
    const result = await run(
      user({
        visibleCollections: ["11", "22", "#34E-1"],
        defaultCollectionId: "11",
        personUid: "1000006983",
      }),
    );
    expect(result).toMatchObject({
      visibleCollections: ["11", "22", "#34E-1"],
      defaultCollectionId: "11",
      personUid: "1000006983",
    });
  });

  it.each([
    ["AuthGuard", viaGuard],
    ["AuthMiddleware", viaMiddleware],
  ])("%s drops numeric claims from an old token", async (_name, run) => {
    const result = await run(
      user({
        visibleCollections: [11, "22"],
        defaultCollectionId: 11,
        personUid: 1000006983,
      }),
    );
    expect(result).toMatchObject({
      visibleCollections: ["22"],
      defaultCollectionId: null,
      personUid: null,
    });
  });
});

import { HttpException } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { USER_SESSION_REQUIRED_MESSAGE } from "../shared/user-session";
import { TokensController } from "./tokens.controller";

const SESSION_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzNiJ9.c2lnbmF0dXJl";

const signedIn = {
  userId: "36",
  username: "benson",
  email: "",
  jwt: SESSION_JWT,
};

type Verb = "post" | "get" | "delete";

const routes: {
  name: string;
  verb: Verb;
  url: RegExp;
  call: (c: TokensController, user: typeof signedIn) => Promise<unknown>;
}[] = [
  {
    name: "create",
    verb: "post",
    url: /\/api\/tokens\/create$/,
    call: (c, user) => c.create(user, { name: "mcp" }),
  },
  {
    name: "list",
    verb: "get",
    url: /\/api\/tokens$/,
    call: (c, user) => c.list(user),
  },
  {
    name: "revoke",
    verb: "delete",
    url: /\/api\/tokens\/5$/,
    call: (c, user) => c.revoke(user, 5),
  },
];

function fakeHttp(answer: () => unknown) {
  const respond = jest.fn(() => answer());
  return { post: respond, get: respond, delete: respond } as Record<
    Verb,
    jest.Mock
  >;
}

function controllerWith(http: Record<Verb, jest.Mock>) {
  const shutter = new ShutterRestClientService(
    { get: (_key: string, fallback: unknown) => fallback } as never,
    http as never,
  );
  return new TokensController(shutter);
}

const refusalOf = (call: Promise<unknown>) =>
  call.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error) => error as HttpException,
  );

describe("TokensController (#6)", () => {
  it("forwards the session's JWT to Shutter on every route", async () => {
    for (const route of routes) {
      const http = fakeHttp(() => of({ data: {} }));
      await route.call(controllerWith(http), signedIn);

      expect(http[route.verb]).toHaveBeenCalledTimes(1);
      const args = http[route.verb].mock.calls[0];
      expect([route.name, args[0]]).toEqual([
        route.name,
        expect.stringMatching(route.url),
      ]);
      const config = args[args.length - 1];
      expect([route.name, config.headers.Authorization]).toEqual([
        route.name,
        `Bearer ${SESSION_JWT}`,
      ]);
    }
  });

  it("answers Shutter's body on every route", async () => {
    for (const route of routes) {
      const body = { route: route.name, tokens: [{ id: 5 }] };
      const answer = await route.call(
        controllerWith(fakeHttp(() => of({ data: body }))),
        signedIn,
      );
      expect(answer).toEqual(body);
    }
  });

  it("answers Shutter's refusal with its status on every route", async () => {
    for (const status of [400, 401, 404]) {
      for (const route of routes) {
        const body = { statusCode: status, message: `refused ${route.name}` };
        const refusal = await refusalOf(
          route.call(
            controllerWith(
              fakeHttp(() =>
                throwError(() => ({ response: { status, data: body } })),
              ),
            ),
            signedIn,
          ),
        );
        expect([
          route.name,
          refusal.getStatus(),
          refusal.getResponse(),
        ]).toEqual([route.name, status, body]);
      }
    }
  });

  it("answers 502 when Shutter doesn't answer", async () => {
    for (const route of routes) {
      const refusal = await refusalOf(
        route.call(
          controllerWith(
            fakeHttp(() => throwError(() => new Error("ECONNREFUSED"))),
          ),
          signedIn,
        ),
      );
      expect([route.name, refusal.getStatus()]).toEqual([route.name, 502]);
    }
  });

  it("refuses a guest session with 403 on every route", async () => {
    const guest = { ...signedIn, userId: "guest", username: "guest" };
    for (const route of routes) {
      const http = fakeHttp(() => of({ data: {} }));
      const refusal = await refusalOf(route.call(controllerWith(http), guest));
      expect([route.name, refusal.getStatus(), refusal.message]).toEqual([
        route.name,
        403,
        USER_SESSION_REQUIRED_MESSAGE,
      ]);
      expect(http[route.verb]).not.toHaveBeenCalled();
    }
  });

  it("refuses an srt_ session with 403 on every route", async () => {
    const tokenSession = { ...signedIn, jwt: "srt_abc123" };
    for (const route of routes) {
      const http = fakeHttp(() => of({ data: {} }));
      const refusal = await refusalOf(
        route.call(controllerWith(http), tokenSession),
      );
      expect([route.name, refusal.getStatus()]).toEqual([route.name, 403]);
      expect(http[route.verb]).not.toHaveBeenCalled();
    }
  });
});

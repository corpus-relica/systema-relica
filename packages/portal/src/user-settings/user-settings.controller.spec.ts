import { HttpException } from "@nestjs/common";
import { of, throwError } from "rxjs";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { USER_SESSION_REQUIRED_MESSAGE } from "../shared/user-session";
import { UserSettingsController } from "./user-settings.controller";

const SESSION_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIzNiJ9.c2lnbmF0dXJl";

const signedIn = {
  userId: "36",
  username: "benson",
  email: "",
  jwt: SESSION_JWT,
};

type Verb = "get" | "put";

const routes: {
  name: string;
  verb: Verb;
  call: (c: UserSettingsController, user: typeof signedIn) => Promise<unknown>;
}[] = [
  { name: "GET", verb: "get", call: (c, user) => c.get(user) },
  {
    name: "PUT",
    verb: "put",
    call: (c, user) => c.put(user, { default_collection_id: "1000000044" }),
  },
];

function fakeHttp(answer: () => unknown) {
  const respond = jest.fn(() => answer());
  return { get: respond, put: respond } as Record<Verb, jest.Mock>;
}

function controllerWith(http: Record<Verb, jest.Mock>) {
  const shutter = new ShutterRestClientService(
    { get: (_key: string, fallback: unknown) => fallback } as never,
    http as never,
  );
  return new UserSettingsController(shutter);
}

const refusalOf = (call: Promise<unknown>) =>
  call.then(
    () => {
      throw new Error("expected a refusal");
    },
    (error) => error as HttpException,
  );

describe("UserSettingsController (#6)", () => {
  it("answers Shutter's settings on GET", async () => {
    const settings = {
      default_collection_id: "1000000044",
      active_environment_id: "c0ffee",
      person_uid: "1000000081",
      owned_collection_ids: ["1000000044"],
    };
    const http = fakeHttp(() => of({ data: settings }));

    const answer = await controllerWith(http).get(signedIn);

    expect(answer).toEqual(settings);
    expect(http.get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/user-settings$/),
      { headers: { Authorization: `Bearer ${SESSION_JWT}` } },
    );
  });

  it("sends Shutter only the settings it takes on PUT, the default as given", async () => {
    const http = fakeHttp(() =>
      of({ data: { message: "Settings updated successfully", settings: {} } }),
    );

    await controllerWith(http).put(signedIn, {
      default_collection_id: "1000000044",
      owned_collection_ids: ["1"],
      person_uid: "2",
    } as never);

    expect(http.put).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/user-settings$/),
      { default_collection_id: "1000000044" },
      { headers: { Authorization: `Bearer ${SESSION_JWT}` } },
    );
  });

  it("passes a refused default through as 403 on PUT", async () => {
    const body = {
      statusCode: 403,
      message: "Only a collection you own can be your default",
      error: "Forbidden",
    };
    const http = fakeHttp(() =>
      throwError(() => ({ response: { status: 403, data: body } })),
    );

    const refusal = await refusalOf(
      controllerWith(http).put(signedIn, { default_collection_id: "1049" }),
    );

    expect(refusal.getStatus()).toBe(403);
    expect(refusal.getResponse()).toEqual(body);
  });

  it("never answers empty defaults for a failure on every route", async () => {
    const failures = [
      () => throwError(() => ({ response: { status: 500, data: "boom" } })),
      () => throwError(() => ({ response: { status: 400, data: "bad uid" } })),
      () => throwError(() => new Error("ECONNREFUSED")),
    ];
    for (const failure of failures) {
      for (const route of routes) {
        const outcome = await route
          .call(controllerWith(fakeHttp(failure)), signedIn)
          .then(
            (answer) => ({ answered: answer }),
            (error: HttpException) => ({ status: error.getStatus() }),
          );
        expect([route.name, outcome]).toEqual([
          route.name,
          { status: expect.any(Number) },
        ]);
        expect((outcome as { status: number }).status).toBeGreaterThanOrEqual(
          400,
        );
      }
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

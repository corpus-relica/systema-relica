import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";

function controllerWithSignIn() {
  const signIn = jest.fn().mockResolvedValue({ access_token: "token" });
  const controller = new AuthController({ signIn } as unknown as AuthService);
  return { controller, signIn };
}

const CREDENTIALS = { username: "alice", password: "a password" };

describe("AuthController sign-in", () => {
  it("passes the forwarded client address when the caller is loopback and the socket address otherwise", async () => {
    const { controller, signIn } = controllerWithSignIn();

    await controller.signIn(CREDENTIALS, {
      ip: "::ffff:127.0.0.1",
      headers: { "x-client-address": "203.0.113.9" },
    });
    await controller.signIn(CREDENTIALS, {
      ip: "198.51.100.4",
      headers: { "x-client-address": "203.0.113.9" },
    });
    await controller.signIn(CREDENTIALS, { ip: "127.0.0.1", headers: {} });

    expect(signIn.mock.calls).toEqual([
      [CREDENTIALS, "203.0.113.9"],
      [CREDENTIALS, "198.51.100.4"],
      [CREDENTIALS, "127.0.0.1"],
    ]);
  });

  it("answers what the auth service answers", async () => {
    const { controller } = controllerWithSignIn();

    const answer = await controller.signIn(CREDENTIALS, {
      ip: "127.0.0.1",
      headers: {},
    });

    expect(answer).toEqual({ access_token: "token" });
  });
});

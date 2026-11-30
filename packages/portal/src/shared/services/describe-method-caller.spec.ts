import { UnauthorizedException } from "@nestjs/common";
import {
  describeMethodCaller,
  describeMethodCallerForRest,
  FactCreateRefusal,
} from "./collection-scope.service";

/**
 * #1454: who runs a method comes from the session, as for a fact create
 * (#1102): the username is the facts' author and the person UID their
 * author_uid. No username refuses; the email is never the fallback.
 */
describe("describeMethodCaller (#1454)", () => {
  it("answers the session's username and person UID", () => {
    expect(
      describeMethodCaller({
        username: "benson",
        personUid: 1000006983,
        email: "benson@example.com",
      } as any),
    ).toEqual({ author: "benson", authorUid: 1000006983 });
    // a person UID held as text (a JWT claim) is a number on the wire
    expect(
      describeMethodCaller({ username: "benson", personUid: "1000006983" }),
    ).toEqual({ author: "benson", authorUid: 1000006983 });
  });

  it("answers a null person UID when the session has none", () => {
    for (const personUid of [undefined, null, "not a number"]) {
      expect(describeMethodCaller({ username: "benson", personUid })).toEqual({
        author: "benson",
        authorUid: null,
      });
    }
  });

  it("refuses a session with no username, never using the email", () => {
    for (const session of [
      { email: "benson@example.com", personUid: 1000006983 },
      { username: "", email: "benson@example.com" },
      { username: null },
    ]) {
      let refusal: unknown;
      try {
        describeMethodCaller(session as any);
      } catch (error) {
        refusal = error;
      }
      expect(refusal).toBeInstanceOf(FactCreateRefusal);
      expect((refusal as FactCreateRefusal).reason).toBe("unauthorized");
      expect((refusal as Error).message).not.toContain("@");
    }
  });

  it("the REST form turns the refusal into 401", () => {
    expect(() =>
      describeMethodCallerForRest({ email: "b@example.com" } as any),
    ).toThrow(UnauthorizedException);
    expect(
      describeMethodCallerForRest({ username: "benson", personUid: null }),
    ).toEqual({ author: "benson", authorUid: null });
  });
});

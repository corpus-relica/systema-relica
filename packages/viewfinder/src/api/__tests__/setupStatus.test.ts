import { AxiosError, AxiosHeaders } from "axios";
import {
  SetupStatusFailure,
  setupStatusFailureOf,
  setupStatusOf,
} from "../setupStatus";

const status = {
  status: "setup_complete",
  stage: null,
  message: "Setup complete.",
  progress: 100,
  timestamp: "2026-10-19T00:00:00.000Z",
};

function httpError(code: number): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError(
    `Request failed with status code ${code}`,
    "ERR_BAD_RESPONSE",
    { headers },
    {},
    { status: code, statusText: "", headers, config: { headers }, data: {} },
  );
}

describe("setupStatusOf (#1367)", () => {
  it("answers the status from a successful reply", () => {
    expect(setupStatusOf({ success: true, status })).toBe(status);
  });

  it("throws a Prism failure, with Prism's error, on success: false", () => {
    let thrown: unknown;
    try {
      setupStatusOf({ success: false, error: "Request timeout" });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(SetupStatusFailure);
    expect((thrown as SetupStatusFailure).kind).toBe("prism");
    expect((thrown as SetupStatusFailure).title).toBe("Prism isn't answering");
    expect((thrown as SetupStatusFailure).message).toContain("Request timeout");
  });

  it("never reads the failure object as a status", () => {
    expect(() => setupStatusOf({ success: true })).toThrow(SetupStatusFailure);
    expect(() => setupStatusOf(undefined)).toThrow(SetupStatusFailure);
  });
});

describe("setupStatusFailureOf (#1367)", () => {
  it("keeps a failure it is given", () => {
    const failure = new SetupStatusFailure("prism", "Prism is down");
    expect(setupStatusFailureOf(failure)).toBe(failure);
  });

  it("calls a request with no answer unreachable", () => {
    const failure = setupStatusFailureOf(new AxiosError("Network Error"));
    expect(failure.kind).toBe("unreachable");
    expect(failure.title).toBe("Can't reach the backend");
    expect(failure.message).toContain("Network Error");
  });

  it("calls a request that timed out unreachable, saying it timed out", () => {
    const failure = setupStatusFailureOf(
      new AxiosError("timeout of 10000ms exceeded", "ECONNABORTED"),
    );
    expect(failure.kind).toBe("unreachable");
    expect(failure.message).toContain("didn't answer");
  });

  it.each([502, 503, 504])(
    "calls a proxy's %i unreachable (Portal down behind nginx)",
    (code) => {
      expect(setupStatusFailureOf(httpError(code)).kind).toBe("unreachable");
    },
  );

  it.each([500, 403])("calls Portal's own %i a Portal failure", (code) => {
    const failure = setupStatusFailureOf(httpError(code));
    expect(failure.kind).toBe("portal");
    expect(failure.message).toContain(`HTTP ${code}`);
  });
});

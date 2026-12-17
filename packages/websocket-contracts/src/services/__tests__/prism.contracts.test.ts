import { describe, it, expect } from "@jest/globals";
import { randomUUID } from "crypto";
import {
  PrismActions,
  PrismRequestSchema,
  PrismResponseSchema,
  CreateUserRequestSchema,
  CreateUserResponseSchema,
  StartSetupResponseSchema,
  ResetSystemResponseSchema,
  SetupStatusSchema,
} from "../prism";
import { toResponse } from "../../utils/response.utils";

const ADMIN = {
  username: "admin1",
  email: "admin1@example.com",
  password: "a-long-password",
};

function request(action: string, payload?: unknown) {
  return {
    id: randomUUID(),
    type: "request" as const,
    service: "prism",
    action,
    payload,
  };
}

describe("Prism requests", () => {
  it.each(Object.values(PrismActions))(
    "has a request schema for %s",
    (action) => {
      const payload = action === PrismActions.CREATE_USER ? ADMIN : undefined;
      expect(
        PrismRequestSchema.safeParse(request(action, payload)).success,
      ).toBe(true);
    },
  );

  it("refuses a create-user request without an email", () => {
    const withoutEmail = { username: ADMIN.username, password: ADMIN.password };
    expect(
      CreateUserRequestSchema.safeParse(
        request(PrismActions.CREATE_USER, withoutEmail),
      ).success,
    ).toBe(false);
  });
});

describe("Prism responses, as the gateway wraps them", () => {
  it("parses the start answer", () => {
    const response = toResponse({ message: "Setup sequence started" });
    expect(StartSetupResponseSchema.safeParse(response).success).toBe(true);
    expect(PrismResponseSchema.safeParse(response).success).toBe(true);
  });

  it("parses the create-user answer", () => {
    const response = toResponse({
      message: "Admin user creation initiated",
      user: { username: ADMIN.username, role: "admin" },
    });
    expect(CreateUserResponseSchema.safeParse(response).success).toBe(true);
  });

  it("parses a reset that failed in some steps, with each step's error", () => {
    const response = toResponse({
      success: false,
      message: "⚠️ System reset completed with 2 error(s)",
      errors: ["Redis flush failed: down", "Environments: not answering"],
    });
    const parsed = ResetSystemResponseSchema.safeParse(response);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.data?.errors).toHaveLength(2);
  });

  it("parses a reset that succeeded, with no errors", () => {
    const response = toResponse({
      success: true,
      message: "✅ System reset completed successfully",
    });
    expect(ResetSystemResponseSchema.safeParse(response).success).toBe(true);
  });

  it("refuses a reset answer that doesn't say whether the reset worked", () => {
    const response = toResponse({ message: "System reset" });
    expect(ResetSystemResponseSchema.safeParse(response).success).toBe(false);
  });
});

describe("Setup status", () => {
  it("keeps progress within 0-100", () => {
    const status = {
      status: "error",
      stage: null,
      message: "Setup didn't finish. Press Try again.",
      progress: 0,
      error: "Setup didn't finish. Press Try again.",
      timestamp: new Date().toISOString(),
    };
    expect(SetupStatusSchema.safeParse(status).success).toBe(true);
    expect(
      SetupStatusSchema.safeParse({ ...status, progress: -1 }).success,
    ).toBe(false);
  });
});

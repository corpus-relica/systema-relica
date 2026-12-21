import { readFileSync } from "fs";
import { join } from "path";
import {
  DEVELOPMENT_JWT_SECRET,
  JwtSecretRefusedError,
  jwtSecretFrom,
} from "./jwt-secret";

const HEX_64 = "9f".repeat(32);
const BASE64_44 = "q3J0c2VjcmV0K2Jhc2U2NC8vYWJjZGVmZ2hpams9MTI=";

function refusalOf(env: { NODE_ENV?: string; JWT_SECRET?: string }): string {
  try {
    jwtSecretFrom(env, () => undefined);
  } catch (error) {
    expect(error).toBeInstanceOf(JwtSecretRefusedError);
    return (error as Error).message;
  }
  throw new Error("expected Shutter to refuse the secret");
}

test("refuses a missing secret outside development", () => {
  expect(refusalOf({ NODE_ENV: "production" })).toContain(
    "JWT_SECRET is not set",
  );
});

test("refuses an empty secret", () => {
  expect(refusalOf({ NODE_ENV: "production", JWT_SECRET: "" })).toContain(
    "JWT_SECRET is not set",
  );
  expect(refusalOf({ NODE_ENV: "production", JWT_SECRET: "   " })).toContain(
    "JWT_SECRET is not set",
  );
});

test("refuses the development secret", () => {
  expect(
    refusalOf({ NODE_ENV: "production", JWT_SECRET: DEVELOPMENT_JWT_SECRET }),
  ).toContain("published");
});

test("refuses the placeholders from the examples", () => {
  for (const placeholder of [
    "your_secure_jwt_secret_key_change_in_production",
    "your-secret-key",
    "your-secret-key-here",
    "development-secret-change-in-production",
  ]) {
    expect(
      refusalOf({ NODE_ENV: "production", JWT_SECRET: placeholder }),
    ).toContain("published");
  }
});

test("refuses a secret shorter than 32 characters", () => {
  expect(
    refusalOf({ NODE_ENV: "production", JWT_SECRET: "a".repeat(31) }),
  ).toContain("shorter than 32 characters");
});

test("refuses when NODE_ENV is unset", () => {
  expect(refusalOf({})).toContain("NODE_ENV=unset");
  expect(refusalOf({ JWT_SECRET: DEVELOPMENT_JWT_SECRET })).toContain(
    "published",
  );
});

test("names JWT_SECRET and how to generate one", () => {
  const message = refusalOf({ NODE_ENV: "production" });
  expect(message).toContain("Set JWT_SECRET");
  expect(message).toContain("openssl rand -hex 32");
});

test("accepts a 64-character hex secret outside development", () => {
  expect(jwtSecretFrom({ NODE_ENV: "production", JWT_SECRET: HEX_64 })).toBe(
    HEX_64,
  );
});

test("accepts a secret made by openssl rand -base64 32", () => {
  expect(BASE64_44).toHaveLength(44);
  expect(jwtSecretFrom({ NODE_ENV: "production", JWT_SECRET: BASE64_44 })).toBe(
    BASE64_44,
  );
});

test("uses the development secret with a warning in development", () => {
  const warn = jest.fn();
  expect(jwtSecretFrom({ NODE_ENV: "development" }, warn)).toBe(
    DEVELOPMENT_JWT_SECRET,
  );
  expect(jwtSecretFrom({ NODE_ENV: "development", JWT_SECRET: "" }, warn)).toBe(
    DEVELOPMENT_JWT_SECRET,
  );
  expect(warn).toHaveBeenCalledTimes(2);
  expect(warn.mock.calls[0][0]).toContain("development JWT secret");
});

test("allows the test environment", () => {
  const warn = jest.fn();
  expect(jwtSecretFrom({ NODE_ENV: "test" }, warn)).toBe(
    DEVELOPMENT_JWT_SECRET,
  );
  expect(warn).toHaveBeenCalledTimes(1);
});

test("prefers a real secret in development", () => {
  const warn = jest.fn();
  expect(
    jwtSecretFrom({ NODE_ENV: "development", JWT_SECRET: "short" }, warn),
  ).toBe("short");
  expect(warn).not.toHaveBeenCalled();
});

test("the dev scripts in package.json set NODE_ENV=development", () => {
  const { scripts } = JSON.parse(
    readFileSync(join(__dirname, "..", "..", "package.json"), "utf8"),
  );
  expect(scripts["start:dev"]).toMatch(/^NODE_ENV=development /);
  expect(scripts["start:debug"]).toMatch(/^NODE_ENV=development /);
  expect(scripts.start).not.toContain("NODE_ENV=development");
  expect(scripts["start:prod"]).not.toContain("NODE_ENV=development");
});

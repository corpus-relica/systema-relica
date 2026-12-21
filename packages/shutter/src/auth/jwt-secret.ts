export const DEVELOPMENT_JWT_SECRET = "development-secret-change-in-production";

export const MIN_JWT_SECRET_LENGTH = 32;

export const REFUSED_JWT_SECRETS: readonly string[] = [
  DEVELOPMENT_JWT_SECRET,
  "your_secure_jwt_secret_key_change_in_production",
  "your-secret-key",
  "your-secret-key-here",
];

const DEVELOPMENT_MODES: readonly string[] = ["development", "test"];

const HOW_TO_SET =
  `Set JWT_SECRET to a random value of at least ${MIN_JWT_SECRET_LENGTH} ` +
  "characters, for example the output of `openssl rand -hex 32`. Only " +
  "NODE_ENV=development (or test) lets Shutter start without one.";

export class JwtSecretRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JwtSecretRefusedError";
  }
}

export type JwtSecretEnv = Record<string, string | undefined>;

function refusal(secret: string): string | null {
  if (secret.trim() === "") return "JWT_SECRET is not set";
  if (REFUSED_JWT_SECRETS.includes(secret)) {
    return "JWT_SECRET is a value published in Relica's own code or examples";
  }
  if (secret.length < MIN_JWT_SECRET_LENGTH) {
    return `JWT_SECRET is shorter than ${MIN_JWT_SECRET_LENGTH} characters`;
  }
  return null;
}

export function jwtSecretFrom(
  env: JwtSecretEnv,
  warn: (message: string) => void = console.warn,
): string {
  const secret = env.JWT_SECRET || "";
  if (DEVELOPMENT_MODES.includes(env.NODE_ENV || "")) {
    if (secret.trim() !== "") return secret;
    warn(
      `Shutter is signing tokens with the development JWT secret ` +
        `(NODE_ENV=${env.NODE_ENV}). Anyone who reads Relica's code can sign ` +
        `tokens for this install. ${HOW_TO_SET}`,
    );
    return DEVELOPMENT_JWT_SECRET;
  }
  const reason = refusal(secret);
  if (reason) {
    throw new JwtSecretRefusedError(
      `Shutter won't start: ${reason} (NODE_ENV=${env.NODE_ENV || "unset"}). ` +
        HOW_TO_SET,
    );
  }
  return secret;
}

export function jwtSecretOrExit(env: JwtSecretEnv): string {
  try {
    return jwtSecretFrom(env);
  } catch (error) {
    if (!(error instanceof JwtSecretRefusedError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
}

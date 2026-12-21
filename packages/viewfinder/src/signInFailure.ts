export interface SignInFailure {
  status: number;
  message: string;
}

const WRONG_CREDENTIALS: SignInFailure = {
  status: 401,
  message: "Invalid username or password",
};
const DEFAULT_WAIT_SECONDS = 60;

function waitOf(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function signInFailureOf(status: number, body: unknown): SignInFailure {
  if (status !== 429) return WRONG_CREDENTIALS;
  const stated = Number(
    (body as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds,
  );
  const seconds =
    Number.isFinite(stated) && stated > 0
      ? Math.ceil(stated)
      : DEFAULT_WAIT_SECONDS;
  return {
    status: 429,
    message: `Too many sign-in attempts. Try again in ${waitOf(seconds)}.`,
  };
}

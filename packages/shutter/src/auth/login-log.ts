const MAX_LOGGED_LENGTH = 64;
const UNSAFE_IN_A_LOG_LINE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

export function sanitiseForLog(text: unknown): string {
  const shown = typeof text === "string" ? text : "";
  return JSON.stringify(
    shown.replace(UNSAFE_IN_A_LOG_LINE, "?").slice(0, MAX_LOGGED_LENGTH),
  );
}

export interface SignInAttempt {
  username: unknown;
  address: string;
}

function who(attempt: SignInAttempt): string {
  return `username=${sanitiseForLog(attempt.username)} address=${sanitiseForLog(attempt.address)}`;
}

export function signInFailedLine(attempt: SignInAttempt): string {
  return `Sign-in failed: ${who(attempt)}`;
}

export function signInSucceededLine(attempt: SignInAttempt): string {
  return `Sign-in succeeded: ${who(attempt)}`;
}

export function signInRefusedLine(
  attempt: SignInAttempt,
  retryAfterSeconds: number,
): string {
  return `Sign-in refused, too many failed attempts: ${who(attempt)} retryAfterSeconds=${retryAfterSeconds}`;
}

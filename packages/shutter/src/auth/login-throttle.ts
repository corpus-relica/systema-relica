export interface LoginThrottleOptions {
  now?: () => number;
  userLimit?: number;
  windowMs?: number;
  baseWaitMs?: number;
  maxWaitMs?: number;
  maxEntries?: number;
}

export type LoginVerdict =
  | { allowed: true }
  | { allowed: false; retryAfterMs: number };

interface FailureCount {
  failures: number;
  windowStart: number;
  lastFailureAt: number;
}

const MINUTE_MS = 60_000;
const MAX_USERNAME_LENGTH = 256;

export function normaliseUsername(username: unknown): string {
  if (typeof username !== "string") return "";
  return username
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .slice(0, MAX_USERNAME_LENGTH);
}

export class LoginThrottle {
  private readonly counts = new Map<string, FailureCount>();
  private readonly now: () => number;
  private readonly userLimit: number;
  private readonly windowMs: number;
  private readonly baseWaitMs: number;
  private readonly maxWaitMs: number;
  private readonly maxEntries: number;

  constructor(options: LoginThrottleOptions = {}) {
    this.now = options.now ?? Date.now;
    this.userLimit = options.userLimit ?? 5;
    this.windowMs = options.windowMs ?? 15 * MINUTE_MS;
    this.baseWaitMs = options.baseWaitMs ?? MINUTE_MS;
    this.maxWaitMs = options.maxWaitMs ?? 15 * MINUTE_MS;
    this.maxEntries = options.maxEntries ?? 10_000;
  }

  get size(): number {
    return this.counts.size;
  }

  begin(username: unknown): LoginVerdict {
    const now = this.now();
    const key = normaliseUsername(username);
    const count = this.liveCount(key, now);
    const lockedUntil = count ? this.lockedUntil(count) : 0;
    if (lockedUntil > now) {
      return { allowed: false, retryAfterMs: lockedUntil - now };
    }
    this.counts.delete(key);
    this.makeRoom(now);
    this.counts.set(key, {
      failures: (count?.failures ?? 0) + 1,
      windowStart: count?.windowStart ?? now,
      lastFailureAt: now,
    });
    return { allowed: true };
  }

  recordSuccess(username: unknown): void {
    this.counts.delete(normaliseUsername(username));
  }

  private isLocking(count: FailureCount): boolean {
    return count.failures >= this.userLimit;
  }

  private lockedUntil(count: FailureCount): number {
    if (!this.isLocking(count)) return 0;
    const doublings = count.failures - this.userLimit;
    const wait = Math.min(this.baseWaitMs * 2 ** doublings, this.maxWaitMs);
    return count.lastFailureAt + wait;
  }

  private forgottenAt(count: FailureCount): number {
    return this.isLocking(count)
      ? this.lockedUntil(count) + this.windowMs
      : count.windowStart + this.windowMs;
  }

  private liveCount(key: string, now: number): FailureCount | undefined {
    const count = this.counts.get(key);
    if (!count) return undefined;
    if (now >= this.forgottenAt(count)) {
      this.counts.delete(key);
      return undefined;
    }
    return count;
  }

  private makeRoom(now: number): void {
    if (this.counts.size < this.maxEntries) return;
    for (const [key, count] of this.counts) {
      if (now >= this.forgottenAt(count)) this.counts.delete(key);
    }
    while (this.counts.size >= this.maxEntries) {
      this.counts.delete(this.oldestKey());
    }
  }

  private oldestKey(): string {
    for (const [key, count] of this.counts) {
      if (!this.isLocking(count)) return key;
    }
    return this.counts.keys().next().value;
  }
}

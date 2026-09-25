import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

/**
 * #1048: E2E specs run on a per-file clone of the E2E template and create
 * their data through the application's write path (test/e2e/harness.ts).
 * This policy keeps it that way:
 * - connections come from the harness, never from literals that could point
 *   at the dev database or the dev Redis index;
 * - facts are never written or deleted with raw SQL;
 * - Redis keys and caches are never written by hand, so specs exercise the
 *   cache maintenance they depend on.
 *
 * The content checks (#1056, `content-checks/`) run on the same clones and
 * follow the same rules.
 *
 * A line may opt out with an `e2e-policy-exception: <reason>` comment on the
 * same line or the line above.
 */
const PACKAGE = join(__dirname, '..', '..');
const ROOTS = [join(PACKAGE, 'src'), join(PACKAGE, 'content-checks')];

const RULES: { name: string; pattern: RegExp }[] = [
  {
    name: 'connection literal (use e2ePool/e2eRedis from test/e2e/harness)',
    pattern: /new (Pool|Client|Redis)\(|database:\s*['"]postgres['"]/,
  },
  { name: 'raw INSERT INTO facts', pattern: /INSERT\s+INTO\s+facts\b/i },
  { name: 'raw DELETE FROM facts', pattern: /DELETE\s+FROM\s+facts\b/i },
  {
    name: 'hand-written Redis key',
    pattern:
      /\b(redis|redisClient)\.(sadd|srem|del|unlink|set|mset|rpush|lpush|lrem|lset|hset|hdel|expire|rename|copy|flushdb|flushall)\(/,
  },
  {
    name: 'hand-run cache reconcile (let the write path maintain the caches)',
    pattern: /\b(cache|cacheService)\.reconcile\(/,
  },
];

const EXCEPTION = /e2e-policy-exception:\s*\S/;

function e2eSpecs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.(e2e|integration|content)\.spec\.ts$/.test(file))
    .map((file) => join(dir, file));
}

describe('E2E isolation policy (#1048)', () => {
  const specs = ROOTS.flatMap(e2eSpecs);

  it('finds the E2E specs', () => {
    expect(specs.length).toBeGreaterThan(40);
  });

  it.each(RULES)('no E2E spec contains a $name', ({ pattern }) => {
    const violations: string[] = [];
    for (const file of specs) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (!pattern.test(line)) return;
        if (EXCEPTION.test(line) || EXCEPTION.test(lines[i - 1] ?? '')) return;
        violations.push(`${relative(PACKAGE, file)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(violations).toEqual([]);
  });
});

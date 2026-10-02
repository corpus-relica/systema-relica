import { existsSync, readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import {
  MANIFEST,
  Manifest,
  loadCases,
  manifestMismatches,
} from '../../search-eval/freeze';

/**
 * #960: a frozen search eval set is never edited. Scores are compared
 * across runs and adapters, so an in-place edit would silently change what
 * every earlier report meant: a change to the cases is a new set
 * (sets/<n+1>, frozen with --supersedes <n>).
 */
const SETS = join(__dirname, '..', '..', 'search-eval', 'sets');
const frozen = existsSync(SETS)
  ? readdirSync(SETS).filter((d) => existsSync(join(SETS, d, MANIFEST)))
  : [];

describe('frozen search eval sets', () => {
  it('there is at least one', () => {
    expect(frozen.length).toBeGreaterThan(0);
  });

  it.each(frozen)('set %s matches its manifest', (set) => {
    const dir = join(SETS, set);
    const manifest: Manifest = JSON.parse(
      readFileSync(join(dir, MANIFEST), 'utf8'),
    );
    expect(manifest.set).toBe(Number(set));
    expect(manifestMismatches(dir, manifest)).toEqual([]);
  });

  it.each(frozen)('set %s holds only valid cases', (set) => {
    expect(() => loadCases(join(SETS, set))).not.toThrow();
  });
});

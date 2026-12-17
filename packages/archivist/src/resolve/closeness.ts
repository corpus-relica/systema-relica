import { mentionVariants } from "./mention-normalise";

/**
 * Whether a neighbour's name is close to a mention (#1309, resolve lab L3):
 * near-equal (similarity ≥ 0.75), one containing the other, or sharing a word
 * of 3+ letters that isn't a stop word ("Smith" ~ "Agent Smith").
 */
const STOP = new Set([
  "the",
  "and",
  "his",
  "her",
  "its",
  "with",
  "for",
  "from",
  "who",
  "man",
  "woman",
]);

export function words(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/\./g, " ")
      .replace(/'s\b/g, "")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

/** 1 - edit distance / longer length. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

export function close(
  mention: string,
  name: string | null | undefined,
): boolean {
  if (!name) return false;
  const n = name.toLowerCase();
  const nWords = words(n);
  return mentionVariants(mention).some((variant) => {
    const v = variant.toLowerCase();
    if (similarity(v, n) >= 0.75 || n.includes(v)) return true;
    return [...words(v)].some((w) => nWords.has(w));
  });
}

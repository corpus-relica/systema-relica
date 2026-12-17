/**
 * The variants of a mention a name search is tried with (#1309, resolve lab L2).
 *
 * The mention itself comes first; each other variant drops one kind of noise:
 * stray punctuation ("MORPHEUS."), dots inside a word from OCR ("TA.NK"),
 * leading articles and determiners ("the tall employee"), titles
 * ("Mr. Anderson"), a possessive ("Madison's phone"). Case is left alone:
 * trigram search ignores it.
 */
const ARTICLES = /^(the|a|an|this|that|his|her|their)\s+/i;
const TITLES = /^(mr|mrs|ms|miss|dr|prof|sir|agent|captain|officer)\.?\s+/i;

const tidy = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, "");

export function mentionVariants(mention: string): string[] {
  const m = mention.trim().replace(/^"+|"+$/g, "");
  const out = [m];
  const add = (v: string) => {
    const t = tidy(v);
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
  };
  add(m);
  add(m.replace(/(?<=\w)\.(?=\w)/g, ""));
  const noArticle = m.replace(ARTICLES, "");
  add(noArticle);
  add(noArticle.replace(TITLES, ""));
  add(m.replace(/'s\b/g, ""));
  return out;
}

/**
 * How the kind forms show a definition as it will be stored (#1110): the
 * library keeps the discriminator clause ("that …") as the partial
 * definition and "is a <supertype> " + the clause as the full one.
 */

/** "a" or "an" before a name. */
export const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/** The full definition for a clause under a supertype, or "" without one. */
export const fullDefinition = (supertypeName: string, clause: string) => {
  const supertype = supertypeName.trim();
  const partial = clause.trim();
  return supertype && partial
    ? `is ${article(supertype)} ${supertype} ${partial}`
    : "";
};

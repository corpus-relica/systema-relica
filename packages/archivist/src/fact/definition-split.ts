/**
 * The library's definition split (#1110): a kind's 1146 holds the "that …"
 * clause as `partial_definition` and "is a(n) <supertype> " + the clause as
 * `full_definition`. Clarity2's `domains/kind-definition.ts` and Viewfinder's
 * `payloads/definitions.ts` hold the same rule; change all three together.
 * Used by the method interpreter's `definedAs` (#1267) and attach (#1397).
 */

/** "a" or "an" before a name, as Clarity2's `article` (#1111). */
export const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/** The clause and its full sentence under `kindName`; no kind = the clause. */
export function splitDefinition(
  clause: string,
  kindName: string,
): { partial_definition: string; full_definition: string } {
  const kind = kindName.trim();
  return {
    partial_definition: clause,
    full_definition: kind ? `is ${article(kind)} ${kind} ${clause}` : clause,
  };
}

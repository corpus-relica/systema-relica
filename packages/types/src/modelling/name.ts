import { z } from "zod";
import { ModellingMetaSchema, PickSchema } from "./common";

/**
 * Add Name (Viewfinder `AddName`, #1194): one more name for a thing that
 * already exists, e.g. "R&D" as an abbreviation of research and development.
 * A name relates the thing to itself; the facts it becomes are in
 * docs/dev/modelling-expressions.md ("Alternative names").
 *
 * - `thing`: the kind or individual being named (null while not picked).
 * - `relation`: the kind of name, one of the naming relations under 1980
 *   (synonym 1981, abbreviation 1982, code 1983, noun form 1984, active form
 *   1985, a relation's forward phrase 6066, inverse 1986, symbol 5523), null
 *   while not picked.
 * - `name`: the new name as typed, "" while not given.
 * - `language`: the name's language, a value of 910035 natural language or
 *   589211 international; null = not picked, which is English.
 *
 * Nothing new is made, so there is no `uid`. The thing's own name comes
 * from the DB at preview.
 */
export const NamePayloadSchema = z.strictObject({
  modelType: z.literal("name"),
  thing: PickSchema,
  relation: PickSchema,
  name: z.string(),
  language: PickSchema,
  meta: ModellingMetaSchema,
});

export type NamePayload = z.infer<typeof NamePayloadSchema>;

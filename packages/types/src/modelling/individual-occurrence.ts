import { z } from "zod";
import { uidSchema } from "../uid";
import {
  ModellingMetaSchema,
  NonRelationAltNamesSchema,
  PeriodChoiceSchema,
  PickSchema,
} from "./common";

/**
 * Individual Occurrence (Viewfinder `IndividualOccurrenceForm`, #1119): one
 * occurrence, e.g. "Tuesday jam session". The facts it becomes are in
 * docs/dev/modelling-expressions.md; names come from the DB at preview.
 *
 * - `kinds`: what it is classified as, each a kind of occurrence; one
 *   classification each, with `description` in both definition columns when
 *   given.
 * - `period`: the period it occurs during, `occurrence > 4872 > period`;
 *   picked, or new from a start and an optional end (see
 *   `PeriodChoiceSchema`).
 * - `place`: an individual physical object, `occurrence > 5083 > place`.
 * - `involvements`: individuals involved in it, written occurrence first,
 *   `occurrence > relation > entity`; `relation` is under 4767 "involvement
 *   in an occurrence".
 * - `parts` / `wholes`: individual occurrences that are parts of it, and
 *   that it is a part of; both written part first, `part > 1254 > whole`.
 * - `previous` / `next`: individual occurrences before and after it; both
 *   written earlier first, `earlier > 1388 > later`.
 * - A null UID is a pick that is still empty. `uid` is the occurrence's
 *   temporary UID; a new period and its points take the next ones.
 */
export const IndividualOccurrencePayloadSchema = z.strictObject({
  modelType: z.literal("individual-occurrence"),
  uid: uidSchema,
  name: z.string(),
  nature: z.literal("individual"),
  category: z.literal("occurrence"),
  kinds: z.array(PickSchema),
  description: z.string(),
  alt_names: NonRelationAltNamesSchema,
  period: PeriodChoiceSchema,
  place: PickSchema,
  involvements: z.array(
    z.strictObject({ entity: PickSchema, relation: PickSchema }),
  ),
  parts: z.array(PickSchema),
  wholes: z.array(PickSchema),
  previous: z.array(PickSchema),
  next: z.array(PickSchema),
  meta: ModellingMetaSchema,
});

export type IndividualOccurrencePayload = z.infer<
  typeof IndividualOccurrencePayloadSchema
>;

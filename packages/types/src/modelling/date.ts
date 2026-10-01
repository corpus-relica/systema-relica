import { z } from "zod";
import { ModellingMetaSchema } from "./common";

/**
 * Create Date (Viewfinder `CreateDate`, #1125): one calendar date, a period
 * of one day (*Formal English* §7.5.3), classified as date 550571. The facts
 * it becomes are in docs/dev/modelling-expressions.md ("Date").
 *
 * `date` is `YYYY-MM-DD`, or "" while not given. There is no `uid` and no
 * name: a date's UID is the date itself (`YYYYMMDD`, years 1500–3000) and
 * its name is `MM/DD/YYYY`.
 */
export const DatePayloadSchema = z.strictObject({
  modelType: z.literal("date"),
  date: z.string(),
  meta: ModellingMetaSchema,
});

export type DatePayload = z.infer<typeof DatePayloadSchema>;

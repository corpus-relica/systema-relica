import { z } from "zod";
import { uidSchema } from "../uid";
import { ModellingMetaSchema } from "./common";

/**
 * A point or a period: when (Create Temporal Entity, #1126). Times are
 * milliseconds since 1970 (MDR-001); null is a time not given yet.
 *
 * - `point`: one moment, `at`.
 * - `period`: from `start` to `end`; `end` is null for an open period.
 */
export const TemporalEntityTimesSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("point"), at: z.number().nullable() }),
  z.strictObject({
    type: z.literal("period"),
    start: z.number().nullable(),
    end: z.number().nullable(),
  }),
]);

/**
 * Create Temporal Entity (Viewfinder `CreateTemporalEntity`, #1126): one
 * point in time or one standalone period in time, written as the methods
 * write them (`findOrCreatePoint`, `openPeriod`, `closePeriod`). The facts
 * it becomes are in docs/dev/modelling-expressions.md ("Temporal").
 *
 * There is no name: a point is named `<ms>·<time-in-ms kind UID>` and a
 * period `period·<start ms>`, as the methods name them, so points can be
 * found again by name. `uid` is the new entity's temporary UID; the
 * period's points and values take the next ones.
 */
export const TemporalEntityPayloadSchema = z.strictObject({
  modelType: z.literal("temporal-entity"),
  uid: uidSchema,
  times: TemporalEntityTimesSchema,
  meta: ModellingMetaSchema,
});

export type TemporalEntityTimes = z.infer<typeof TemporalEntityTimesSchema>;
export type TemporalEntityPayload = z.infer<typeof TemporalEntityPayloadSchema>;

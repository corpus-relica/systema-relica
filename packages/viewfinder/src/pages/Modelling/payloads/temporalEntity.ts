import type { CollectionRef, PayloadOf } from "@relica/types";
import { timeMs } from "./individualOccurrence";
import type { Uid } from "@relica/types";

/**
 * What the Create Temporal Entity form edits (#1126): a point at `start`,
 * or a period from `start` to `end` (empty while still open). Times are as
 * typed in a `datetime-local` field, in the person's time zone.
 */
export interface TemporalEntityFormValues {
  /** The new point's or period's temporary UID. */
  uid: Uid;
  type: "point" | "period";
  start: string;
  end: string;
  collection: CollectionRef;
}

export const temporalEntityInitialValues = (
  collection: CollectionRef,
): TemporalEntityFormValues => ({
  uid: "1",
  type: "point",
  start: "",
  end: "",
  collection,
});

/** Times in milliseconds since 1970 (MDR-001); a point has no end. */
export const temporalEntityPayload = (
  values: TemporalEntityFormValues,
): PayloadOf<"temporal-entity"> => ({
  modelType: "temporal-entity",
  uid: values.uid,
  times:
    values.type === "point"
      ? { type: "point", at: timeMs(values.start) }
      : {
          type: "period",
          start: timeMs(values.start),
          end: timeMs(values.end),
        },
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});

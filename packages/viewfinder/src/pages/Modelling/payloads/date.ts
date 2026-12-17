import type { CollectionRef, PayloadOf } from "@relica/types";

/**
 * What the Create Date form edits (#1125): one date, as a `date` field
 * gives it (`YYYY-MM-DD`, or "" while empty). Clarity2 turns it into the
 * date's UID (`YYYYMMDD`) and name (`MM/DD/YYYY`).
 */
export interface DateFormValues {
  date: string;
  collection: CollectionRef;
}

export const dateInitialValues = (
  collection: CollectionRef,
): DateFormValues => ({
  date: "",
  collection,
});

export const datePayload = (values: DateFormValues): PayloadOf<"date"> => ({
  modelType: "date",
  date: values.date.trim(),
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});

/** "2026-10-01" → the date's UID and name, as Clarity2 writes them. */
export const dateLabel = (date: string): string | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (!match) return null;
  const [, yyyy, mm, dd] = match;
  return `${mm}/${dd}/${yyyy} (UID ${yyyy}${mm}${dd})`;
};

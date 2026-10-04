import type { CollectionRef, PayloadOf, PeriodChoice } from "@relica/types";

/**
 * The period an occurrence occurs during, as the form edits it (#1119):
 * which choice, and the fields of each kept while switching, with the
 * picked period's name for display. Individual State (#1120) edits it too.
 * Times are what a `datetime-local` field holds ("2026-10-06T18:00"), in
 * the browser's time zone.
 */
export interface PeriodFormValues {
  mode: PeriodChoice["mode"];
  /** An existing period in time… */
  period: number;
  periodName: string;
  /** … or a new one from a start and an optional end. */
  start: string;
  end: string;
}

/** An individual involved in the occurrence, and how (participant first). */
export interface InvolvedRowFormValues {
  entity: number;
  entityName: string;
  relation: number;
  relationName: string;
}

/** What the Individual Occurrence form edits (#1119). */
export interface IndividualOccurrenceFormValues {
  /** The occurrence's temporary UID; a new period and its points take the next. */
  uid: number;
  name: string;
  kinds: number[];
  kindNames: string[];
  description: string;
  synonyms: string[];
  abbreviations: string[];
  codes: string[];
  period: PeriodFormValues;
  /** The individual physical object it takes place at. */
  place: number;
  placeName: string;
  involvements: InvolvedRowFormValues[];
  /** Occurrences that are parts of it, and that it is a part of. */
  parts: number[];
  partNames: string[];
  wholes: number[];
  wholeNames: string[];
  /** Occurrences before and after it. */
  previous: number[];
  previousNames: string[];
  next: number[];
  nextNames: string[];
  collection: CollectionRef;
}

/** "involvement as participant": how an involvement row starts. */
export const PARTICIPANT = { uid: 5644, name: "involvement as participant" };

export const emptyPeriod = (): PeriodFormValues => ({
  mode: "none",
  period: 0,
  periodName: "",
  start: "",
  end: "",
});

export const emptyInvolvedRow = (): InvolvedRowFormValues => ({
  entity: 0,
  entityName: "",
  relation: PARTICIPANT.uid,
  relationName: PARTICIPANT.name,
});

export const individualOccurrenceInitialValues = (
  collection: CollectionRef,
): IndividualOccurrenceFormValues => ({
  uid: 1,
  name: "",
  kinds: [0],
  kindNames: [""],
  description: "",
  synonyms: [],
  abbreviations: [],
  codes: [],
  period: emptyPeriod(),
  place: 0,
  placeName: "",
  involvements: [],
  parts: [],
  partNames: [],
  wholes: [],
  wholeNames: [],
  previous: [],
  previousNames: [],
  next: [],
  nextNames: [],
  collection,
});

/**
 * A `datetime-local` value as milliseconds since 1970, read in the
 * browser's time zone; null when empty or not a time.
 */
export const timeMs = (local: string): number | null => {
  if (!local.trim()) return null;
  const ms = new Date(local).getTime();
  return Number.isNaN(ms) ? null : ms;
};

/** Only the chosen period is sent: a picked one by UID, a new one in ms. */
export const periodPayload = (period: PeriodFormValues): PeriodChoice => {
  switch (period.mode) {
    case "none":
      return { mode: "none" };
    case "existing":
      return { mode: "existing", period: period.period };
    case "new":
      return {
        mode: "new",
        start: timeMs(period.start),
        end: timeMs(period.end),
      };
  }
};

export const individualOccurrencePayload = (
  values: IndividualOccurrenceFormValues,
): PayloadOf<"individual-occurrence"> => ({
  modelType: "individual-occurrence",
  uid: values.uid,
  name: values.name,
  nature: "individual",
  category: "occurrence",
  kinds: values.kinds,
  description: values.description,
  alt_names: {
    synonyms: values.synonyms,
    abbrevs: values.abbreviations,
    codes: values.codes,
  },
  period: periodPayload(values.period),
  place: values.place,
  involvements: values.involvements.map(({ entity, relation }) => ({
    entity,
    relation,
  })),
  parts: values.parts,
  wholes: values.wholes,
  previous: values.previous,
  next: values.next,
  meta: {
    collection: { uid: values.collection.uid, name: values.collection.name },
  },
});

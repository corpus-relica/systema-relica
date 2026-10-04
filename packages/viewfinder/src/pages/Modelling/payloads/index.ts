import type {
  CollectionRef,
  ModellingModelType,
  ModellingPayload,
  PayloadOf,
} from "@relica/types";
import type { BinaryFactFormValues } from "./binaryFact";
import { binaryFactInitialValues, binaryFactPayload } from "./binaryFact";
import type { DateFormValues } from "./date";
import { dateInitialValues, datePayload } from "./date";
import type { IndividualAspectFormValues } from "./individualAspect";
import {
  individualAspectInitialValues,
  individualAspectPayload,
} from "./individualAspect";
import type { IndividualOccurrenceFormValues } from "./individualOccurrence";
import {
  individualOccurrenceInitialValues,
  individualOccurrencePayload,
} from "./individualOccurrence";
import type { IndividualPhysicalObjectFormValues } from "./individualPhysicalObject";
import {
  individualPhysicalObjectInitialValues,
  individualPhysicalObjectPayload,
} from "./individualPhysicalObject";
import type { IndividualStateFormValues } from "./individualState";
import {
  individualStateInitialValues,
  individualStatePayload,
} from "./individualState";
import type { NameFormValues } from "./name";
import { nameInitialValues, namePayload } from "./name";
import type { InformationFormValues } from "./information";
import { informationInitialValues, informationPayload } from "./information";
import type { KindOfAspectFormValues } from "./kindOfAspect";
import { kindOfAspectInitialValues, kindOfAspectPayload } from "./kindOfAspect";
import type { KindOfInformationFormValues } from "./kindOfInformation";
import {
  kindOfInformationInitialValues,
  kindOfInformationPayload,
} from "./kindOfInformation";
import type { KindOfOccurrenceFormValues } from "./kindOfOccurrence";
import {
  kindOfOccurrenceInitialValues,
  kindOfOccurrencePayload,
} from "./kindOfOccurrence";
import type { KindOfPhysicalObjectFormValues } from "./kindOfPhysicalObject";
import {
  kindOfPhysicalObjectInitialValues,
  kindOfPhysicalObjectPayload,
} from "./kindOfPhysicalObject";
import type { KindOfRelationFormValues } from "./kindOfRelation";
import {
  kindOfRelationInitialValues,
  kindOfRelationPayload,
} from "./kindOfRelation";
import type { KindOfRoleFormValues } from "./kindOfRole";
import { kindOfRoleInitialValues, kindOfRolePayload } from "./kindOfRole";
import type { KindOfStateFormValues } from "./kindOfState";
import { kindOfStateInitialValues, kindOfStatePayload } from "./kindOfState";
import type { QualifyFormValues } from "./qualify";
import {
  qualifyAspectPayload,
  qualifyInformationPayload,
  qualifyInitialValues,
} from "./qualify";
import type { TemporalEntityFormValues } from "./temporalEntity";
import {
  temporalEntityInitialValues,
  temporalEntityPayload,
} from "./temporalEntity";

/**
 * The Modelling forms that send a shared payload (#1106): each one's form
 * values, initial values and mapper. The mapper's result is typed with the
 * payload from `@relica/types`, which Clarity2's writer reads too, so a
 * field spelt differently on either side fails to compile.
 *
 * A form whose payload is added to `@relica/types` fails to compile here
 * until it has an entry.
 */
export interface FormValuesByModelType {
  "binary-fact": BinaryFactFormValues;
  date: DateFormValues;
  "individual-aspect": IndividualAspectFormValues;
  "individual-occurrence": IndividualOccurrenceFormValues;
  "individual-physical-object": IndividualPhysicalObjectFormValues;
  "individual-state": IndividualStateFormValues;
  "kind-of-aspect": KindOfAspectFormValues;
  "kind-of-information": KindOfInformationFormValues;
  "kind-of-occurrence": KindOfOccurrenceFormValues;
  "kind-of-physical-object": KindOfPhysicalObjectFormValues;
  "kind-of-relation": KindOfRelationFormValues;
  "kind-of-role": KindOfRoleFormValues;
  "kind-of-state": KindOfStateFormValues;
  name: NameFormValues;
  "piece-of-information": InformationFormValues;
  "qualify-aspect": QualifyFormValues;
  "qualify-information": QualifyFormValues;
  "temporal-entity": TemporalEntityFormValues;
}

export type FormValuesOf<K extends ModellingModelType> =
  FormValuesByModelType[K];

interface FormPayload<K extends ModellingModelType> {
  initialValues: (collection: CollectionRef) => FormValuesOf<K>;
  toPayload: (values: FormValuesOf<K>) => PayloadOf<K>;
  /**
   * Form fields the payload deliberately doesn't carry, each with the reason.
   * A field that is neither read by `toPayload` nor listed here fails the
   * payload tests.
   */
  notSent: Partial<Record<keyof FormValuesOf<K>, string>>;
}

export const FORM_PAYLOADS: { [K in ModellingModelType]: FormPayload<K> } = {
  "binary-fact": {
    initialValues: binaryFactInitialValues,
    toPayload: binaryFactPayload,
    notSent: {
      leftName: "display only: Clarity2 names entities from the DB (#1103)",
      relationName: "display only: Clarity2 names entities from the DB (#1103)",
      rightName: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  date: {
    initialValues: dateInitialValues,
    toPayload: datePayload,
    notSent: {},
  },
  "individual-aspect": {
    initialValues: individualAspectInitialValues,
    toPayload: individualAspectPayload,
    notSent: {
      kindName: "display only: Clarity2 names entities from the DB (#1103)",
      possessorName:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "individual-occurrence": {
    initialValues: individualOccurrenceInitialValues,
    toPayload: individualOccurrencePayload,
    notSent: {
      kindNames: "display only: Clarity2 names entities from the DB (#1103)",
      placeName: "display only: Clarity2 names entities from the DB (#1103)",
      partNames: "display only: Clarity2 names entities from the DB (#1103)",
      wholeNames: "display only: Clarity2 names entities from the DB (#1103)",
      previousNames:
        "display only: Clarity2 names entities from the DB (#1103)",
      nextNames: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "individual-physical-object": {
    initialValues: individualPhysicalObjectInitialValues,
    toPayload: individualPhysicalObjectPayload,
    notSent: {
      kindNames: "display only: Clarity2 names entities from the DB (#1103)",
      wholeNames: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "individual-state": {
    initialValues: individualStateInitialValues,
    toPayload: individualStatePayload,
    notSent: {
      objectName: "display only: Clarity2 names entities from the DB (#1103)",
      kindName: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-aspect": {
    initialValues: kindOfAspectInitialValues,
    toPayload: kindOfAspectPayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-information": {
    initialValues: kindOfInformationInitialValues,
    toPayload: kindOfInformationPayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
      aboutNames: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-occurrence": {
    initialValues: kindOfOccurrenceInitialValues,
    toPayload: kindOfOccurrencePayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-physical-object": {
    initialValues: kindOfPhysicalObjectInitialValues,
    toPayload: kindOfPhysicalObjectPayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
      intended_functions_names:
        "display only: Clarity2 names entities from the DB (#1103)",
      defining_roles_names:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-relation": {
    initialValues: kindOfRelationInitialValues,
    toPayload: kindOfRelationPayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
      role1Name: "display only: Clarity2 names entities from the DB (#1103)",
      role2Name: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-role": {
    initialValues: kindOfRoleInitialValues,
    toPayload: kindOfRolePayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
      playerName: "display only: Clarity2 names entities from the DB (#1103)",
      possessorName:
        "display only: Clarity2 names entities from the DB (#1103)",
      requiringRelationNames:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "kind-of-state": {
    initialValues: kindOfStateInitialValues,
    toPayload: kindOfStatePayload,
    notSent: {
      supertypeNames:
        "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  name: {
    initialValues: nameInitialValues,
    toPayload: namePayload,
    notSent: {
      thingName: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "piece-of-information": {
    initialValues: informationInitialValues,
    toPayload: informationPayload,
    notSent: {
      kindNames: "display only: Clarity2 names entities from the DB (#1103)",
      carrierNames: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "qualify-aspect": {
    initialValues: qualifyInitialValues,
    toPayload: qualifyAspectPayload,
    notSent: {
      kindName: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "qualify-information": {
    initialValues: qualifyInitialValues,
    toPayload: qualifyInformationPayload,
    notSent: {
      kindName: "display only: Clarity2 names entities from the DB (#1103)",
    },
  },
  "temporal-entity": {
    initialValues: temporalEntityInitialValues,
    toPayload: temporalEntityPayload,
    notSent: {
      end: "a point has no end; a period sends it (#1126)",
    },
  },
};

/** The payload for an adopted form's values. */
export const toFormPayload = (
  modelType: ModellingModelType,
  values: unknown,
): ModellingPayload =>
  (FORM_PAYLOADS[modelType].toPayload as (v: unknown) => ModellingPayload)(
    values,
  );

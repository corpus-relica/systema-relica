// The read models `get_model` returns, one per category and nature. The
// schemas in @relica/types (`schemas/quintessential`) are the one
// definition (#1247); these are re-exported for Clarity2's readers.
export type {
  KindOfAspect,
  IndividualAspect,
  PointInTimeIndividualAspect,
  PeriodInTimeIndividualAspect,
  KindOfInformation,
  IndividualInformation,
  KindOfRole,
  KindOfRelation,
  IndividualRelation,
  KindOfOccurrence,
  IndividualOccurrence,
  KindOfState,
  IndividualState,
  KindOfPhysicalObject,
  IndividualPhysicalObject,
  ValueModel,
  PhysicalObjectModel,
  AspectModel,
  InformationModel,
  RoleModel,
  RelationModel,
  OccurrenceModel,
  StateModel,
  ReadModel as SemanticModel,
} from "@relica/types";

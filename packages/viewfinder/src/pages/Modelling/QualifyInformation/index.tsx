import * as React from "react";
import QualifyForm, { QualifySettings } from "../ui/QualifyForm";
import type { PickerOptions } from "../pickerSettings";
import { INFORMATION, type Uid } from "@relica/types";

/**
 * Qualify Information (#1123): the values a kind of information can take,
 * e.g. API 5CT, API 610 … for API standard, or confidential information for
 * information itself. They are named items of the kind, not notes (a note is
 * Individual Information's, #1121). The picker lists information and every
 * kind under it, including those that are also physical objects or roles
 * (copies of drawings, vendor documents, "character set"); Clarity2 refuses
 * anything else. The form is shared with Qualify Aspect
 * (`ui/QualifyForm.tsx`).
 */
const SETTINGS: QualifySettings = {
  modelType: "qualify-information",
  title: "Qualify Information",
  subtitle:
    "The values a kind of information can take, e.g. “API 610” for API standard",
  kindHeading: "Kind of information",
  pickLabel: "Pick the kind of information",
  placeholder: "Pick a kind of information, e.g. API standard",
  root: INFORMATION,
  exclude: [],
  example: "API 9999",
  exampleDefinition: "for the testing of widget pumps",
};

interface QualifyInformationProps {
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: Uid | null,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const QualifyInformation: React.FC<QualifyInformationProps> = ({
  handleOpen,
  collection,
}) => (
  <QualifyForm
    settings={SETTINGS}
    handleOpen={handleOpen}
    collection={collection}
  />
);

export default QualifyInformation;

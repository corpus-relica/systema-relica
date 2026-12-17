import * as React from "react";
import QualifyForm, { QualifySettings } from "../ui/QualifyForm";
import type { PickerOptions } from "../pickerSettings";
import { INFORMATION_AND_ROLES } from "../pickerSettings";
import { ASPECT, type Uid } from "@relica/types";

/**
 * Qualify Aspect (#1122): the values a kind of aspect can take, e.g. black,
 * blue … for colour. The picker leaves out kinds of information (Qualify
 * Information) and roles (no values); Clarity2 refuses them as well. The form
 * is shared with Qualify Information (`ui/QualifyForm.tsx`).
 */
const SETTINGS: QualifySettings = {
  modelType: "qualify-aspect",
  title: "Qualify Aspect",
  subtitle: "The values a kind of aspect can take, e.g. “blue” for colour",
  kindHeading: "Aspect",
  pickLabel: "Pick the aspect",
  placeholder: "Pick a kind of aspect, e.g. colour",
  root: ASPECT,
  exclude: INFORMATION_AND_ROLES,
  example: "teal",
  exampleDefinition: "between green and blue",
};

interface QualifyAspectProps {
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

const QualifyAspect: React.FC<QualifyAspectProps> = ({
  handleOpen,
  collection,
}) => (
  <QualifyForm
    settings={SETTINGS}
    handleOpen={handleOpen}
    collection={collection}
  />
);

export default QualifyAspect;

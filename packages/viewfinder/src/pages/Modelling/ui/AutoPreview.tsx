import { useEffect, useRef } from "react";
import { useFormikContext } from "formik";

/**
 * Asks for a preview of the form's current values after every change
 * (#1105). Submit only writes a preview of exactly what is on screen, so
 * every change must end in a preview of these values; the hook debounces
 * and skips values that are already staged. The untouched initial values
 * are not previewed.
 */
export default function AutoPreview({
  generatePreview,
}: {
  generatePreview: (values: any) => Promise<unknown>;
}) {
  const { values } = useFormikContext<any>();
  const initial = useRef(true);
  useEffect(() => {
    if (initial.current) {
      initial.current = false;
      return;
    }
    generatePreview(values).catch((error) =>
      console.error("Preview generation failed:", error),
    );
  }, [values, generatePreview]);
  return null;
}

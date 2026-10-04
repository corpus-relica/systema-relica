import React from "react";
import Grid from "@mui/material/Grid";
import { Field, useFormikContext } from "formik";
import IconButton from "@mui/material/IconButton";
import { AutoAwesome as AutoAwesomeIcon } from "@mui/icons-material";

import { conjureDefinitionViaWebSocket } from "../../../CCClient";

import _ from "lodash";

const DefinitionField = (props: any) => {
  const { name, termName, supertype, label } = props;
  const { values, setFieldValue } = useFormikContext();

  const conjureDef = async (
    values: any,
    setFieldValue: (field: string, value: any) => void,
  ) => {
    const term = _.get(values, termName);
    const st = _.get(values, supertype);

    if (term && st?.lh_object_uid) {
      try {
        const completion = await conjureDefinitionViaWebSocket(
          st.lh_object_uid,
          term,
        );
        // The definition field, not a field named after the term (#1110).
        if (completion) setFieldValue(name, completion);
      } catch (error) {
        console.error("Failed to generate definition:", error);
        // Could show a toast notification here
      }
    } else {
      console.warn("Missing required fields for definition generation:", {
        term,
        supertypeUID: st?.lh_object_uid,
      });
    }
  };

  return (
    <>
      <Grid xs={12}>{label}</Grid>
      <Grid xs={12}>
        <Field
          name={name}
          type="text"
          as="textarea"
          placeholder="Enter definition here"
          multiLine
          rows={4}
          fullWidth
        />
        <IconButton onClick={() => conjureDef(values, setFieldValue)}>
          <AutoAwesomeIcon />
        </IconButton>
      </Grid>
    </>
  );
};

export default DefinitionField;

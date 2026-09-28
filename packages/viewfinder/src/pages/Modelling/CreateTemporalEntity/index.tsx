import * as React from "react";
import Grid from "@mui/material/Grid";
import {
  Button,
  Alert,
  CircularProgress,
  Box,
  Typography,
  Paper,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Divider,
} from "@mui/material";
import { Formik, Field, Form } from "formik";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import Table from "../ui/Table";
import { useMutation } from "@tanstack/react-query";
import createMutation from "./validateAndSubmitTemporalEntityMutation";
import { z } from "zod";
import { IndividualPointInTime, IndividualPeriodOfTime } from "@relica/types";
import { useZodValidation } from "../../../hooks/useZodValidation";

const date = new Date();
const formattedDate = date.toISOString().slice(0, 10);

export const baseFact = {
  // sequence: 0,
  language_uid: "910036",
  language: "English",
  // lh_context_uid: 0,
  // lh_context_name: "undetermined",
  lh_object_uid: "",
  // lh_cardinalities: "",
  lh_object_name: "",
  fact_uid: "",
  rel_type_uid: "",
  rel_type_name: "",
  rh_object_uid: "",
  // rh_cardinalities: "",
  rh_object_name: "",
  partial_definition: "",
  full_definition: "",
  uom_uid: "",
  uom_name: "",
  remarks: "",
  approval_status: "proposed",
  // successor_uid: 0,
  effective_from: formattedDate,
  latest_update: formattedDate,
  author: "anonymous",
  reference: "Corpus Relica Generalis",
  // collection_uid: 999999,
  // collection_name: "Systema Relica",
  // validity_context_uid: 0,
  // validity_context_name: "undetermined",
};

import { useField, useFormikContext, FieldArray } from "formik";

// UIDs for temporal entity classifications (these would be configured based on your ontology)
const POINT_IN_TIME_UID = 550023; // "point in time" classification
const PERIOD_IN_TIME_UID = 2064; // "period in time" classification (placeholder)

const pointInTime = (
  entityUID: number,
  name: string,
  collection: any,
  pointDateTime: Date
) => {
  const facts: any[] = [];
  facts.push({
    ...baseFact,
    lh_object_uid: entityUID,
    lh_object_name: name,
    rel_type_uid: 1225, // "is classified as"
    rel_type_name: "is classified as",
    rh_object_uid: POINT_IN_TIME_UID,
    rh_object_name: "point in time",
    collection_uid: collection.uid,
    collection_name: collection.name,
    partial_definition: `${name} is a point in time occurring at ${pointDateTime.getTime()}`,
  });

  facts.push({
    ...baseFact,
    lh_object_uid: entityUID,
    lh_object_name: name,
    rel_type_uid: 5025, // "has on scale as value" (placeholder for temporal value)
    rel_type_name: "has on scale as value",
    rh_object_uid: entityUID + 1, // Placeholder for temporal value entity UID
    rh_object_name: pointDateTime.getTime(),
    collection_uid: collection.uid,
    collection_name: collection.name,
    uom_uid: 1000000306, // Placeholder for temporal unit of measure (e.g., seconds)
    uom_name: "Unix time in milliseconds",
    partial_definition: `${name} occurs at epoch ${pointDateTime.getTime()}`,
  });

  facts.push({
    ...baseFact,
    lh_object_uid: entityUID + 1,
    lh_object_name: pointDateTime.getTime(),
    rel_type_uid: 1225, // "is classified as"
    rel_type_name: "is classified as",
    rh_object_uid: 1000000348,
    rh_object_name: "time in milliseconds",
    collection_uid: collection.uid,
    collection_name: collection.name,
    partial_definition: `${name} is a time in milliseconds`,
  });
  return facts;
};

const FormListener = ({ updateFacts }: { updateFacts: any }) => {
  const { values }: { values: any } = useFormikContext();

  const updateFactsCallback = React.useCallback(updateFacts, [updateFacts]);

  React.useEffect(() => {
    const {
      name,
      temporalType,
      pointDateTime,
      startDateTime,
      endDateTime,
      collection,
    } = values;

    const facts: any[] = [];

    // Only generate facts if we have the minimum required data
    if (!name?.trim() || !temporalType || !collection?.uid) {
      updateFacts(facts);
      return;
    }

    // Generate a UID for the temporal entity based on name hash (simplified)
    // const generateUID = (name: string) => {
    //   let hash = 0;
    //   for (let i = 0; i < name.length; i++) {
    //     const char = name.charCodeAt(i);
    //     hash = ((hash << 5) - hash) + char;
    //     hash = hash & hash; // Convert to 32-bit integer
    //   }
    //   // Ensure positive and reasonable range for temporal entities
    //   return Math.abs(hash) % 900000 + 600000;
    // };

    const entityUID = 1; //generateUID(name);

    if (temporalType === "point") {
      // Point in Time entity
      if (pointDateTime) {
        // Classification fact: [entity] is classified as [point in time]
        //

        const foo = pointInTime(entityUID, name, collection, pointDateTime);
        facts.push(...foo);
      }
    } else if (temporalType === "period") {
      // Period in Time entity
      if (startDateTime || endDateTime) {
        // Classification fact: [entity] is classified as [period in time]
        facts.push({
          ...baseFact,
          lh_object_uid: entityUID,
          lh_object_name: name,
          rel_type_uid: 1225, // "is classified as"
          rel_type_name: "is classified as a",
          rh_object_uid: PERIOD_IN_TIME_UID,
          rh_object_name: "period in time",
          collection_uid: collection.uid,
          collection_name: collection.name,
          partial_definition: `${name} is a period in time from ${startDateTime?.toISOString()} to ${endDateTime?.toISOString()}`,
        });

        const startPointName = `${name} start point in time`;
        const startPoint = pointInTime(
          entityUID + 1,
          startPointName,
          collection,
          startDateTime
        );
        facts.push(...startPoint);

        const endPointName = `${name} end point in time`;
        const endPoint = pointInTime(
          entityUID + 3,
          endPointName,
          collection,
          endDateTime
        );
        facts.push(...endPoint);

        if (startDateTime) {
          facts.push({
            ...baseFact,
            lh_object_uid: entityUID,
            lh_object_name: name,
            rel_type_uid: 1384,
            rel_type_name: "begins at",
            rh_object_uid: entityUID + 1,
            rh_object_name: startPointName,
            collection_uid: collection.uid,
            collection_name: collection.name,
            partial_definition: `${name} starts at ${startDateTime.toISOString()}`,
          });
        }

        if (endDateTime) {
          facts.push({
            ...baseFact,
            lh_object_uid: entityUID,
            lh_object_name: name,
            rel_type_uid: 1281,
            rel_type_name: "terminates at",
            rh_object_uid: entityUID + 3,
            rh_object_name: endPointName,
            collection_uid: collection.uid,
            collection_name: collection.name,
            partial_definition: `${name} ends at ${endDateTime.toISOString()}`,
          });
        }
      }
    }

    updateFactsCallback(facts);
  }, [values, updateFactsCallback]);

  return null;
};

const CreateTemporalEntity = (props: any) => {
  const { handleOpen, handleClose, collection } = props;

  // Move initialValues inside useMemo to prevent recreation on every render
  const initialValues = React.useMemo(
    () => ({
      name: "", // Changed from name to match schema
      temporalType: "point", // 'point' or 'period'
      pointDateTime: new Date(),
      startDateTime: new Date(),
      endDateTime: new Date(Date.now() + 24 * 60 * 60 * 1000), // Default to 24 hours later
      collection: collection,
    }),
    [collection]
  );

  // Create validation schema for temporal entities
  // Note: Limited validation as schemas don't fully match form structure
  const temporalValidationSchema = z.object({
    name: z.string().min(1, "Temporal entity name is required"),
    temporalType: z.enum(["point", "period"]),
    // DateTime fields left unvalidated as they don't match schema structure
  });

  const {
    validate: validateForm,
    errors: validationErrors,
    getFormikErrors,
  } = useZodValidation({
    schema: temporalValidationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  const [facts, setFacts] = React.useState([]);
  const [submissionStatus, setSubmissionStatus] = React.useState("none");
  const [errorMessage, setErrorMessage] = React.useState("");

  const updateFacts = React.useCallback((facts: any) => {
    setFacts(facts);
  }, []);

  const mutation = useMutation({
    ...createMutation(facts, (status: string, error?: string) => {
      setSubmissionStatus(status);
      if (status === "error" && error) {
        setErrorMessage(error);
      } else {
        setErrorMessage("");
      }
    }),
    onSuccess: () => {
      setSubmissionStatus("success");
      setErrorMessage("");
      setTimeout(() => setSubmissionStatus("none"), 3000);
    },
    onError: (error: Error) => {
      setSubmissionStatus("error");
      setErrorMessage(error.message);
    },
  });

  return (
    <Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Create Temporal Entity
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create point-in-time or period-in-time entities for temporal modeling in
        your knowledge graph.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Choose the temporal type, provide a name, and configure
        the date/time settings.
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} md={6}>
          <LocalizationProvider dateAdapter={AdapterDateFns}>
            <Formik
              initialValues={initialValues}
              onSubmit={(values) => mutation.mutate(facts)}
              validate={async (values) => {
                await validateForm(values);
                return getFormikErrors();
              }}
            >
              {({ setFieldValue, values }) => (
                <Form>
                  <Paper sx={{ p: 3, mb: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Temporal Entity Configuration
                    </Typography>

                    {/* Entity Name */}
                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Entity Name
                      </Typography>
                      <Field name="name">
                        {({ field, meta }: any) => (
                          <TextField
                            {...field}
                            fullWidth
                            variant="outlined"
                            size="small"
                            placeholder="Enter a name for this temporal entity"
                            error={meta.touched && !!meta.error}
                            helperText={meta.touched && meta.error}
                            sx={{ mt: 1 }}
                          />
                        )}
                      </Field>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        A descriptive name for the temporal entity (e.g.,
                        "Project Launch", "Meeting Duration").
                      </Typography>
                    </Box>

                    {/* Temporal Type Selector */}
                    <Box sx={{ mb: 3 }}>
                      <FormControl fullWidth size="small">
                        <InputLabel>Temporal Entity Type</InputLabel>
                        <Field name="temporalType">
                          {({ field }: any) => (
                            <Select {...field} label="Temporal Entity Type">
                              <MenuItem value="point">Point in Time</MenuItem>
                              <MenuItem value="period">Period in Time</MenuItem>
                            </Select>
                          )}
                        </Field>
                      </FormControl>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        Point in Time: A specific moment. Period in Time: A
                        duration with start and end.
                      </Typography>
                    </Box>

                    <Divider sx={{ my: 2 }} />

                    {/* Point in Time Configuration */}
                    {values.temporalType === "point" && (
                      <Box sx={{ mb: 3 }}>
                        <Typography variant="h6" gutterBottom color="primary">
                          Point in Time Settings
                        </Typography>
                        <Box sx={{ mb: 2 }}>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            gutterBottom
                          >
                            Date and Time
                          </Typography>
                          <Field name="pointDateTime">
                            {({ field, meta }: any) => (
                              <DateTimePicker
                                label="Select date and time"
                                value={field.value}
                                onChange={(newValue) =>
                                  setFieldValue("pointDateTime", newValue)
                                }
                                slotProps={{
                                  textField: {
                                    fullWidth: true,
                                    size: "small",
                                    error: meta.touched && !!meta.error,
                                    helperText: meta.touched && meta.error,
                                  },
                                }}
                              />
                            )}
                          </Field>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            display="block"
                            sx={{ mt: 1 }}
                          >
                            The specific moment this entity represents.
                          </Typography>
                        </Box>
                      </Box>
                    )}

                    {/* Period in Time Configuration */}
                    {values.temporalType === "period" && (
                      <Box sx={{ mb: 3 }}>
                        <Typography variant="h6" gutterBottom color="primary">
                          Period in Time Settings
                        </Typography>

                        <Box sx={{ mb: 2 }}>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            gutterBottom
                          >
                            Start Date and Time
                          </Typography>
                          <Field name="startDateTime">
                            {({ field, meta }: any) => (
                              <DateTimePicker
                                label="Select start date and time"
                                value={field.value}
                                onChange={(newValue) =>
                                  setFieldValue("startDateTime", newValue)
                                }
                                slotProps={{
                                  textField: {
                                    fullWidth: true,
                                    size: "small",
                                    error: meta.touched && !!meta.error,
                                    helperText: meta.touched && meta.error,
                                  },
                                }}
                              />
                            )}
                          </Field>
                        </Box>

                        <Box sx={{ mb: 2 }}>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            gutterBottom
                          >
                            End Date and Time
                          </Typography>
                          <Field name="endDateTime">
                            {({ field, meta }: any) => (
                              <DateTimePicker
                                label="Select end date and time"
                                value={field.value}
                                onChange={(newValue) =>
                                  setFieldValue("endDateTime", newValue)
                                }
                                slotProps={{
                                  textField: {
                                    fullWidth: true,
                                    size: "small",
                                    error: meta.touched && !!meta.error,
                                    helperText: meta.touched && meta.error,
                                  },
                                }}
                              />
                            )}
                          </Field>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            display="block"
                            sx={{ mt: 1 }}
                          >
                            The time range this period represents. Duration will
                            be calculated automatically.
                          </Typography>
                        </Box>

                        {/* Duration Display */}
                        {values.startDateTime && values.endDateTime && (
                          <Box
                            sx={{ p: 2, bgcolor: "grey.50", borderRadius: 1 }}
                          >
                            <Typography variant="body2" color="text.secondary">
                              Duration:{" "}
                              {Math.round(
                                (new Date(values.endDateTime).getTime() -
                                  new Date(values.startDateTime).getTime()) /
                                  (1000 * 60 * 60 * 24)
                              )}{" "}
                              days
                            </Typography>
                          </Box>
                        )}
                      </Box>
                    )}
                  </Paper>

                  <Box sx={{ mt: 2, mb: 2 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      disabled={
                        submissionStatus === "pending" || facts.length === 0
                      }
                      startIcon={
                        submissionStatus === "pending" ? (
                          <CircularProgress size={20} />
                        ) : undefined
                      }
                    >
                      {submissionStatus === "pending"
                        ? "Creating..."
                        : `Create ${
                            values.temporalType === "point" ? "Point" : "Period"
                          } in Time`}
                    </Button>
                  </Box>

                  {submissionStatus === "success" && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                      Temporal entity created successfully!
                    </Alert>
                  )}

                  {submissionStatus === "error" && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                      {errorMessage ||
                        "Failed to create temporal entity. Please try again."}
                    </Alert>
                  )}

                  <FormListener updateFacts={updateFacts} />
                </Form>
              )}
            </Formik>
          </LocalizationProvider>
        </Grid>

        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" gutterBottom>
              Generated Facts Preview
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              display="block"
              sx={{ mb: 2 }}
            >
              These facts will be created in the knowledge graph. Backend
              integration with Clarity temporal endpoints is planned for future
              implementation.
            </Typography>
            <Table rows={facts} height={400} />
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default CreateTemporalEntity;

import * as React from "react";
import Grid from "@mui/material/Grid";
import { Search as SearchIcon } from "@mui/icons-material";
import IconButton from "@mui/material/IconButton";
import {
  Button,
  Alert,
  CircularProgress,
  Box,
  Typography,
  Paper,
  TextField,
} from "@mui/material";
import Table from "../ui/Table";
import { useDirectFactSubmission } from "../../../hooks/useDirectFactSubmission";

import { Formik, Field, Form } from "formik";
import { z } from "zod";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * CreateBinaryFactV2 - Direct submission to Archivist
 *
 * Binary facts are simple enough to bypass the Clarity2 model generation
 * pipeline and submit directly to Archivist (via Portal) using FactActions.SUBMIT_FACT.
 * This is more efficient as Archivist already has fact validation.
 */

const CreateBinaryFactV2 = (props: any) => {
  const { handleOpen, handleClose, collection } = props;

  // Validation schema for binary facts (limited per Phase 4)
  const binaryFactValidationSchema = z.object({
    lh_object: z.object({
      lh_object_uid: z.union([z.number(), z.string().transform(v => v ? parseInt(v) : undefined)]).optional(),
      lh_object_name: z.string().min(1, "Left object is required"),
    }),
    rel_type: z.object({
      lh_object_uid: z.union([z.number(), z.string().transform(v => v ? parseInt(v) : undefined)]).optional(),
      lh_object_name: z.string().min(1, "Relation type is required"),
    }),
    rh_object: z.object({
      lh_object_uid: z.union([z.number(), z.string().transform(v => v ? parseInt(v) : undefined)]).optional(),
      lh_object_name: z.string().min(1, "Right object is required"),
    }),
  });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: binaryFactValidationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  // Use direct fact submission instead of Clarity2 modelling
  const { isSubmitting, submitError, submitFact, clearErrors } =
    useDirectFactSubmission();

  // Local state for preview since we're not using Clarity2's preview
  const [previewFact, setPreviewFact] = React.useState<any>(null);

  // Wrapper for handleOpen to extract only needed fields from fact objects
  const handleEntityOpen = (
    fieldName: string,
    setFieldValue: any,
    filter?: number
  ) => {
    // Create a wrapped setFieldValue that extracts the needed fields
    const wrappedSetFieldValue = (field: string, value: any) => {
      if (field === fieldName && value) {
        // Extract only the fields we need from the fact object
        const extractedValue = {
          lh_object_uid: value.lh_object_uid || value.uid,
          lh_object_name:
            value.lh_object_name ||
            value.name ||
            value.preferredName ||
            value.rh_object_name,
        };
        setFieldValue(field, extractedValue);
      } else {
        setFieldValue(field, value);
      }
    };

    // Call the original handleOpen with our wrapped setFieldValue
    handleOpen(fieldName, wrappedSetFieldValue, filter);
  };

  const initialValues = {
    lh_object: {
      lh_object_uid: undefined,
      lh_object_name: "",
    },
    rel_type: {
      lh_object_uid: undefined,
      lh_object_name: "",
    },
    rh_object: {
      lh_object_uid: undefined,
      lh_object_name: "",
    },
    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = React.useState<
    "none" | "success" | "error"
  >("none");

  const handleSubmit = async (values: any) => {
    console.log("SUBMITTING VALUES:", values, collection);
    try {
      clearErrors();
      setSubmissionStatus("none");

      // Build the fact structure for direct submission
      const fact = {
        lh_object_uid: parseInt(values.lh_object.lh_object_uid),
        lh_object_name: values.lh_object.lh_object_name,
        rel_type_uid: parseInt(values.rel_type.lh_object_uid),
        rel_type_name: values.rel_type.lh_object_name,
        rh_object_uid: parseInt(values.rh_object.lh_object_uid),
        rh_object_name: values.rh_object.lh_object_name,
        partial_definition: `${values.lh_object.lh_object_name} ${values.rel_type.lh_object_name} ${values.rh_object.lh_object_name}`,
        collection_uid: collection?.uid,
        collection_name: collection?.name,
        // Standard fact metadata
        language_uid: "910036",
        language: "English",
        approval_status: "proposed",
        effective_from: new Date().toISOString().slice(0, 10),
        latest_update: new Date().toISOString().slice(0, 10),
        author: "anonymous",
        reference: "Corpus Relica Generalis",
      };

      await submitFact(fact);

      setSubmissionStatus("success");
      setPreviewFact(null); // Clear preview after successful submission
      // Clear success message after 3 seconds
      setTimeout(() => setSubmissionStatus("none"), 3000);
    } catch (error) {
      setSubmissionStatus("error");
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box>
      <Typography variant="h5" component="h2" gutterBottom>
        Create Binary Fact
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create a direct relationship between two entities in your domain model.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Select a left-hand entity, a relationship type, and a
        right-hand entity to create a fact.
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} md={6}>
          <Formik
            initialValues={initialValues}
            onSubmit={handleSubmit}
            validate={async (values) => {
              console.log("Validating values:", values);
              const result = await validateForm(values);
              console.log("Validation result:", result);
              const errors = getFormikErrors();
              console.log("Formik errors:", errors);
              if (result) {
                // Validation passed, no errors
                return {};
              }
              // Validation failed, return the errors
              return errors;
            }}
          >
            {({ setFieldValue, values, errors, isValid, isSubmitting: formikSubmitting, handleSubmit: formikHandleSubmit }) => {
              console.log("Formik state:", { errors, isValid, formikSubmitting, values });
              // Generate local preview when form values change
              React.useEffect(() => {
                const { lh_object, rel_type, rh_object } = values;

                // Only generate preview if all required fields are present
                if (
                  lh_object.lh_object_uid &&
                  lh_object.lh_object_name &&
                  rel_type.lh_object_uid &&
                  rel_type.lh_object_name &&
                  rh_object.lh_object_uid &&
                  rh_object.lh_object_name
                ) {
                  // Generate preview fact locally (no server call needed)
                  const preview = {
                    lh_object_uid: parseInt(lh_object.lh_object_uid),
                    lh_object_name: lh_object.lh_object_name,
                    rel_type_uid: parseInt(rel_type.lh_object_uid),
                    rel_type_name: rel_type.lh_object_name,
                    rh_object_uid: parseInt(rh_object.lh_object_uid),
                    rh_object_name: rh_object.lh_object_name,
                    partial_definition: `${lh_object.lh_object_name} ${rel_type.lh_object_name} ${rh_object.lh_object_name}`,
                    collection_uid: collection?.uid,
                    collection_name: collection?.name,
                  };
                  setPreviewFact(preview);
                } else {
                  setPreviewFact(null);
                }
              }, [values]);

              return (
                <Form>
                  <Paper sx={{ p: 3, mb: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Binary Fact Configuration
                    </Typography>

                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Left Hand Entity
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <Field name="lh_object.lh_object_uid">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="UID"
                              sx={{ width: "100px" }}
                            />
                          )}
                        </Field>
                        <Field name="lh_object.lh_object_name">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="Entity name"
                              sx={{ flexGrow: 1 }}
                            />
                          )}
                        </Field>
                        <IconButton
                          aria-label="search"
                          size="small"
                          onClick={() => {
                            handleEntityOpen(
                              "lh_object",
                              setFieldValue,
                              730000
                            ); // "730000 - Anything"
                          }}
                          sx={{
                            border: 1,
                            borderColor: "divider",
                            "&:hover": { borderColor: "primary.main" },
                          }}
                        >
                          <SearchIcon fontSize="inherit" />
                        </IconButton>
                      </Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        The subject entity in this relationship.
                      </Typography>
                    </Box>

                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Relationship Type
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <Field name="rel_type.lh_object_uid">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="UID"
                              sx={{ width: "100px" }}
                            />
                          )}
                        </Field>
                        <Field name="rel_type.lh_object_name">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="Relation name"
                              sx={{ flexGrow: 1 }}
                            />
                          )}
                        </Field>
                        <IconButton
                          aria-label="search"
                          size="small"
                          onClick={() => {
                            handleEntityOpen("rel_type", setFieldValue, 2850); // "2850 - Relation"
                          }}
                          sx={{
                            border: 1,
                            borderColor: "divider",
                            "&:hover": { borderColor: "primary.main" },
                          }}
                        >
                          <SearchIcon fontSize="inherit" />
                        </IconButton>
                      </Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        The type of relationship between the entities.
                      </Typography>
                    </Box>

                    <Box sx={{ mb: 2 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Right Hand Entity
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <Field name="rh_object.lh_object_uid">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="UID"
                              sx={{ width: "100px" }}
                            />
                          )}
                        </Field>
                        <Field name="rh_object.lh_object_name">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="Entity name"
                              sx={{ flexGrow: 1 }}
                            />
                          )}
                        </Field>
                        <IconButton
                          aria-label="search"
                          size="small"
                          onClick={() => {
                            handleEntityOpen(
                              "rh_object",
                              setFieldValue,
                              730000
                            ); // "730000 - Anything"
                          }}
                          sx={{
                            border: 1,
                            borderColor: "divider",
                            "&:hover": { borderColor: "primary.main" },
                          }}
                        >
                          <SearchIcon fontSize="inherit" />
                        </IconButton>
                      </Box>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        The object entity in this relationship.
                      </Typography>
                    </Box>
                  </Paper>

                  <Box sx={{ mt: 2, mb: 2 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      disabled={isSubmitting || !previewFact}
                      onClick={(e) => {
                        console.log("Button clicked, calling formikHandleSubmit");
                        console.log("Current errors:", errors);
                        console.log("Is valid:", isValid);
                        console.log("Preview fact:", previewFact);
                        formikHandleSubmit();
                      }}
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} />
                        ) : undefined
                      }
                    >
                      {isSubmitting ? "Submitting..." : "Submit Binary Fact"}
                    </Button>
                    <Typography
                      variant="caption"
                      display="block"
                      sx={{ mt: 1, color: "primary.main" }}
                    >
                      Direct submission to Archivist (via Portal)
                    </Typography>
                  </Box>

                  {submissionStatus === "success" && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                      Binary fact created successfully!
                    </Alert>
                  )}

                  {(submissionStatus === "error" || submitError) && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                      {submitError ||
                        "Failed to create binary fact. Please try again."}
                    </Alert>
                  )}
                </Form>
              );
            }}
          </Formik>
        </Grid>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2 }}>
            <Typography variant="h6" gutterBottom>
              Fact Preview
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              display="block"
              sx={{ mb: 2 }}
            >
              {previewFact
                ? "This fact will be submitted directly to Archivist"
                : "Fill in all fields to see preview"}
            </Typography>
            <Table rows={previewFact ? [previewFact] : []} height={250} />
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default CreateBinaryFactV2;

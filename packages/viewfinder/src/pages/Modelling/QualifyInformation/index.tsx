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
import PreviewCheckNote from "../ui/PreviewCheckNote";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";

import { Formik, Field, Form } from "formik";
import { z } from "zod";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * QualifyInformation - Creates QualitativeAspect KINDS
 * Uses Clarity2 pipeline to create qualified information aspects
 * Creates KINDS (not individuals) that represent specific information content
 * Uses 1726 qualification relation
 */

const ASPECT_UID = 790229; // Base aspect UID for search
const ANYTHING_UID = 730000; // For entity search

const QualifyInformation = (props: any) => {
  const { handleOpen, handleClose, collection } = props;

  // Validation schema for qualitative aspect
  const qualifyInformationSchema = z.object({
    name: z.string().min(1, "Name for this information is required"),
    aspectType: z.object({
      lh_object_uid: z.number().nullable().optional(),
      lh_object_name: z.string().min(1, "Information aspect type is required"),
    }),
    content: z.string().min(1, "Content is required"),
    applicableTo: z
      .object({
        lh_object_uid: z.number().nullable().optional(),
        lh_object_name: z.string().optional(),
      })
      .optional(),
  });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: qualifyInformationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  // Single hook instance manages all state
  const {
    previewFacts,
    canSubmit,
    rejections,
    factCheck,
    isSubmitting,
    submitError,
    previewError,
    generatePreview,
    submitModel,
    clearErrors,
  } = useClarity2Modelling("qualitative-aspect");

  const initialValues = {
    aspectType: {
      lh_object_uid: 970002,
      lh_object_name: "information",
    },
    name: "",
    content: "",
    applicableTo: {
      lh_object_uid: null,
      lh_object_name: "",
    },
    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = React.useState<
    "none" | "success" | "error"
  >("none");

  const handleSubmit = async (values: any) => {
    try {
      clearErrors();
      setSubmissionStatus("none");

      await submitModel(values);

      setSubmissionStatus("success");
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
        Qualify Information Aspect
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create specific information content as a qualitative aspect kind.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Define information content (like note text) that qualifies
        an information aspect type. This creates a reusable kind of information
        that can be possessed by entities.
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} md={6}>
          <Formik
            initialValues={initialValues}
            onSubmit={handleSubmit}
            validate={async (values) => {
              await validateForm(values);
              return getFormikErrors();
            }}
          >
            {({ setFieldValue, values }) => {
              // Generate preview when form values change
              React.useEffect(() => {
                const updatePreview = async () => {
                  const { name, aspectType, content } = values;

                  // Only generate preview if required fields are present
                  if (
                    aspectType.lh_object_uid &&
                    aspectType.lh_object_name &&
                    name &&
                    content
                  ) {
                    await generatePreview(values);
                  }
                };

                updatePreview();
              }, [values]);

              return (
                <Form>
                  <Paper sx={{ p: 3, mb: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Information Qualification
                    </Typography>

                    {/* Name Field */}
                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Name
                      </Typography>
                      <Field name="name">
                        {({ field }: any) => (
                          <TextField
                            {...field}
                            fullWidth
                            size="small"
                            placeholder="E.g., 'System initialization note'"
                          />
                        )}
                      </Field>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        A descriptive name for this information content.
                      </Typography>
                    </Box>

                    {/* Information Aspect Type Field */}
                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Information Aspect Type
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <Field name="aspectType.lh_object_uid">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="UID"
                              sx={{ width: "100px" }}
                            />
                          )}
                        </Field>
                        <Field name="aspectType.lh_object_name">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="E.g., note, description, comment"
                              sx={{ flexGrow: 1 }}
                            />
                          )}
                        </Field>
                        <IconButton
                          aria-label="search"
                          size="small"
                          onClick={() => {
                            handleOpen("aspectType", setFieldValue, ASPECT_UID);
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
                        The type of information aspect being qualified (e.g.,
                        note, description).
                      </Typography>
                    </Box>

                    {/* Content Field */}
                    <Box sx={{ mb: 3 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Content
                      </Typography>
                      <Field name="content">
                        {({ field }: any) => (
                          <TextField
                            {...field}
                            fullWidth
                            multiline
                            rows={6}
                            placeholder="Enter the information content..."
                          />
                        )}
                      </Field>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        display="block"
                        sx={{ mt: 1 }}
                      >
                        The actual information content.
                      </Typography>
                    </Box>

                    {/* Applicable To Field (Optional) */}
                    <Box sx={{ mb: 2 }}>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        gutterBottom
                      >
                        Applicable To (Optional)
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <Field name="applicableTo.lh_object_uid">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="UID"
                              sx={{ width: "100px" }}
                            />
                          )}
                        </Field>
                        <Field name="applicableTo.lh_object_name">
                          {({ field }: any) => (
                            <TextField
                              {...field}
                              size="small"
                              placeholder="Entity name (optional)"
                              sx={{ flexGrow: 1 }}
                            />
                          )}
                        </Field>
                        <IconButton
                          aria-label="search"
                          size="small"
                          onClick={() => {
                            handleOpen(
                              "applicableTo",
                              setFieldValue,
                              ANYTHING_UID
                            );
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
                        Optionally specify entities this information applies to.
                      </Typography>
                    </Box>
                  </Paper>

                  <Box sx={{ mt: 2, mb: 2 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      disabled={!canSubmit(values).ok}
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} />
                        ) : undefined
                      }
                    >
                      {isSubmitting
                        ? "Creating Information..."
                        : "Create Information"}
                    </Button>
                    <Typography
                      variant="caption"
                      display="block"
                      sx={{ mt: 1, color: "primary.main" }}
                    >
                      Using Clarity2 Pipeline with 1726 Qualification
                    </Typography>
                  </Box>

                  {submissionStatus === "success" && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                      Information qualified successfully via Clarity2!
                    </Alert>
                  )}

                  {(submissionStatus === "error" || submitError) && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                      {submitError ||
                        "Failed to qualify information. Please try again."}
                    </Alert>
                  )}

                  <PreviewCheckNote factCheck={factCheck} />
                  {previewError && (
                    <Alert severity="warning" sx={{ mb: 2 }}>
                      Preview failed: {previewError}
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
              Qualification Fact Preview (Real-time via Clarity2)
            </Typography>
            <Table rows={previewFacts} height={250} rejections={rejections} />
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default QualifyInformation;

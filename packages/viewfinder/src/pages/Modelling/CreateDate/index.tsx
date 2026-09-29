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
} from "@mui/material";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";

import { Formik, Field, Form } from "formik";
import { z } from "zod";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * CreateDateV2 - Migrated to use Clarity2 pipeline
 * Part of Phase 3 simple model migrations
 * Creates date entities via Clarity2 (simpler than full temporal entities)
 * Updated to use single hook instance pattern
 */

const date = new Date();
const formattedDate = date.toISOString().slice(0, 10);

const CreateDateV2 = (props: any) => {
  const { handleOpen, handleClose, collection } = props;
  
  // Validation schema for dates (limited per Phase 4)
  const dateValidationSchema = z.object({
    date: z.string().min(1, "Date is required").regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format"),
  });

  const {
    validate: validateForm,
    getFormikErrors,
  } = useZodValidation({
    schema: dateValidationSchema,
    mode: 'onChange',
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
  } = useClarity2Modelling("date");

  const initialValues = {
    date: formattedDate,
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
        Create Date
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create date entities in the knowledge graph for temporal modeling.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Select a date to create a date entity for temporal
        reference in your domain model.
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
                  const { date } = values;

                  // Only generate preview if date is valid
                  if (date && date.length === 10) {
                    await generatePreview(values);
                  }
                };

                updatePreview();
              }, [values]);

              return (
              <Form>
                <Paper sx={{ p: 3, mb: 2 }}>
                  <Typography variant="h6" gutterBottom>
                    Date Configuration
                  </Typography>

                  <Box sx={{ mb: 3 }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      gutterBottom
                    >
                      Date
                    </Typography>
                    <Field name="date">
                      {({ field, meta }: any) => (
                        <TextField
                          {...field}
                          type="date"
                          fullWidth
                          variant="outlined"
                          size="small"
                          error={meta.touched && !!meta.error}
                          helperText={meta.touched && meta.error}
                          InputLabelProps={{
                            shrink: true,
                          }}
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
                      The date will be stored with UID in YYYYMMDD format and
                      displayed name in MM/DD/YYYY format. Generated via
                      Clarity2's date generation service.
                    </Typography>
                  </Box>
                </Paper>

                <Box sx={{ mt: 2, mb: 2 }}>
                  <Button
                    type="submit"
                    variant="contained"
                    disabled={!canSubmit(values).ok}
                    startIcon={
                      isSubmitting ? <CircularProgress size={20} /> : undefined
                    }
                  >
                    {isSubmitting ? "Creating Date..." : "Create Date"}
                  </Button>
                  <Typography
                    variant="caption"
                    display="block"
                    sx={{ mt: 1, color: "primary.main" }}
                  >
                    Using Clarity2 Pipeline (Temporal Infrastructure)
                  </Typography>
                </Box>

                {submissionStatus === "success" && (
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Date created successfully via Clarity2!
                  </Alert>
                )}

                {(submissionStatus === "error" || submitError) && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {submitError || "Failed to create date. Please try again."}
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
              Date Fact Preview (Real-time via Clarity2)
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              display="block"
              sx={{ mb: 1 }}
            >
              Date entities are classified as 'date' (UID: 550571) with
              automatic UID generation.
            </Typography>
            <Table rows={previewFacts} height={250} rejections={rejections} />
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default CreateDateV2;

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
import DefinitionField from "../ui/DefinitionField";

import { Formik, Field, Form } from "formik";
import { z } from "zod";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * ClassifyIndividualV2 - Migrated to use Clarity2 pipeline
 * Part of Phase 3 simple model migrations
 * Creates classification facts (1225) via Clarity2
 * Updated to use single hook instance pattern
 */

const ANYTHING_UID = 730000;

const ClassifyIndividualV2 = (props: any) => {
  const { handleOpen, handleClose, collection } = props;
  
  // Validation schema for classification (limited per Phase 4)
  const classificationValidationSchema = z.object({
    name: z.string().min(1, "Individual name is required"),
    kind: z.object({
      lh_object_uid: z.number().nullable().optional(),
      lh_object_name: z.string().min(1, "Kind is required"),
    }),
    definition: z.string().optional(),
  });

  const {
    validate: validateForm,
    getFormikErrors,
  } = useZodValidation({
    schema: classificationValidationSchema,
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
  } = useClarity2Modelling("classification");

  const initialValues = {
    kind: {
      lh_object_uid: null,
      lh_object_name: "",
    },
    name: "",
    definition: "",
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
        Classify Individual
      </Typography>
      <Typography variant="body2" color="text.secondary" paragraph>
        Create individual instances classified under kinds in your domain model.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 2, fontStyle: "italic" }}
      >
        Instructions: Select a kind and provide a name and definition to create
        a new individual instance.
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
                  const { name, kind } = values;
                  
                  // Only generate preview if required fields are present
                  if (kind.lh_object_uid && kind.lh_object_name && name) {
                    await generatePreview(values);
                  }
                };
                
                updatePreview();
              }, [values]);

              return (
              <Form>
                <Paper sx={{ p: 3, mb: 2 }}>
                  <Typography variant="h6" gutterBottom>
                    Individual Classification
                  </Typography>

                  <Box sx={{ mb: 3 }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      gutterBottom
                    >
                      Kind (Type)
                    </Typography>
                    <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
                      <Field name="kind.lh_object_uid">
                        {({ field }: any) => (
                          <TextField
                            {...field}
                            size="small"
                            placeholder="UID"
                            sx={{ width: "100px" }}
                          />
                        )}
                      </Field>
                      <Field name="kind.lh_object_name">
                        {({ field }: any) => (
                          <TextField
                            {...field}
                            size="small"
                            placeholder="Kind name"
                            sx={{ flexGrow: 1 }}
                          />
                        )}
                      </Field>
                      <IconButton
                        aria-label="search"
                        size="small"
                        onClick={() => {
                          handleOpen("kind", setFieldValue, ANYTHING_UID);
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
                      The kind this individual will be classified under.
                    </Typography>
                  </Box>

                  <Box sx={{ mb: 3 }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      gutterBottom
                    >
                      Individual Name
                    </Typography>
                    <Field name="name">
                      {({ field }: any) => (
                        <TextField
                          {...field}
                          fullWidth
                          size="small"
                          placeholder="Enter individual name"
                        />
                      )}
                    </Field>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mt: 1 }}
                    >
                      The name of the individual being created.
                    </Typography>
                  </Box>

                  <Box sx={{ mb: 2 }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      gutterBottom
                    >
                      Definition (Optional)
                    </Typography>
                    <DefinitionField
                      name="definition"
                      fieldName="definition"
                      setFieldValue={setFieldValue}
                      small={true}
                    />
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mt: 1 }}
                    >
                      Additional description or properties of this individual.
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
                    {isSubmitting
                      ? "Creating Individual..."
                      : "Create Individual"}
                  </Button>
                  <Typography
                    variant="caption"
                    display="block"
                    sx={{ mt: 1, color: "primary.main" }}
                  >
                    Using Clarity2 Pipeline with 1225 Classification
                  </Typography>
                </Box>

                {submissionStatus === "success" && (
                  <Alert severity="success" sx={{ mb: 2 }}>
                    Individual classified successfully via Clarity2!
                  </Alert>
                )}

                {(submissionStatus === "error" || submitError) && (
                  <Alert severity="error" sx={{ mb: 2 }}>
                    {submitError ||
                      "Failed to classify individual. Please try again."}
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
              Classification Fact Preview (Real-time via Clarity2)
            </Typography>
            <Table rows={previewFacts} height={250} rejections={rejections} />
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default ClassifyIndividualV2;

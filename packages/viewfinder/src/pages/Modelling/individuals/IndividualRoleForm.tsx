import React, { useState } from "react";
import { Formik, Form, Field } from "formik";
import {
  Box,
  Typography,
  Paper,
  Grid,
  TextField,
  Button,
  Alert,
  CircularProgress,
  Stack,
} from "@mui/material";
import { AutoAwesome as AutoAwesomeIcon } from "@mui/icons-material";
import { z } from "zod";
import { IndividualRoleSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { EntitySelector, AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";

/**
 * Form for creating Individual Role instances
 * NOTE: Individual roles are rarely used - roles are typically kinds
 * This might represent a specific named position or office
 */

interface IndividualRoleFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualRoleForm: React.FC<IndividualRoleFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const validationSchema = z.object({
    name: z.string().min(1, "Name is required"),
    classifiers: z.array(z.number()).min(1, "At least one classifier (kind of role) is required"),
  });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: validationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  const {
    previewFacts,
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("individual-role");

  const initialValues = {
    uid: Math.floor(Math.random() * 1000000) + 10000000,
    name: "",
    nature: "individual" as const,
    category: "role" as const,
    
    // Classification (what kind of role is this?)
    classifiers: [],
    classifierNames: [],
    
    // Context
    held_by: null,
    held_by_name: "",
    valid_from: "",
    valid_until: "",
    
    // Alternative names
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],
    
    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = useState<"none" | "success" | "error">("none");

  const handleSubmit = async (values: any) => {
    try {
      clearErrors();
      setSubmissionStatus("none");
      await submitModel(values);
      setSubmissionStatus("success");
      setTimeout(() => setSubmissionStatus("none"), 3000);
    } catch (error) {
      setSubmissionStatus("error");
      console.error("Submission failed:", error);
    }
  };

  const handlePreviewUpdate = async (values: any) => {
    try {
      await generatePreview(values);
    } catch (error) {
      console.error("Preview generation failed:", error);
    }
  };

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
        Create Individual Role
      </Typography>
      
      <Alert severity="warning" sx={{ mb: 3 }}>
        <Typography variant="body2">
          <strong>Note:</strong> Individual roles are rarely used in semantic modeling.
          Roles are typically defined as kinds (types) rather than individuals.
          Use this form only for specific named positions or offices that are unique instances.
        </Typography>
      </Alert>
      
      <Typography variant="body1" color="text.secondary" paragraph>
        Create a specific role instance (a particular position or office).
      </Typography>
      <Typography variant="caption" color="info.main" display="block" sx={{ mb: 2 }}>
        Examples: "CEO of Company X", "President of the United States (2024)", "Project Manager Position #12345"
      </Typography>

      <Grid container spacing={3}>
        <Grid item xs={12} lg={8}>
          <Formik
            initialValues={initialValues}
            onSubmit={handleSubmit}
            validate={async (values) => {
              await validateForm(values);
              return getFormikErrors();
            }}
          >
            {({ values, setFieldValue, errors, touched }) => (
              <Form>
                <Stack spacing={3}>
                  {/* Core Properties */}
                  <Paper sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Core Properties
                    </Typography>
                    <Grid container spacing={2}>
                      <Grid item xs={12}>
                        <Field name="name">
                          {({ field, meta }: any) => (
                            <TextField
                              {...field}
                              label="Name/Title"
                              fullWidth
                              required
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error || "e.g., 'CEO of Acme Corp', 'Position #12345', 'Chairman 2024-2025'"}
                              onChange={(e) => {
                                field.onChange(e);
                                setTimeout(() => handlePreviewUpdate({
                                  ...values,
                                  name: e.target.value,
                                }), 300);
                              }}
                            />
                          )}
                        </Field>
                      </Grid>
                      
                      <Grid item xs={12}>
                        <Typography variant="subtitle2" gutterBottom>
                          Classification <span style={{ color: "red" }}>*</span>
                        </Typography>
                        <EntitySelector
                          uid={values.classifiers[0]}
                          name={values.classifierNames[0] || ""}
                          label="Kind of Role"
                          onSearch={() => handleOpen("classifier", (key: string, result: any) => {
                            if (result) {
                              setFieldValue("classifiers", [result.uid]);
                              setFieldValue("classifierNames", [result.name]);
                              handlePreviewUpdate({
                                ...values,
                                classifiers: [result.uid],
                                classifierNames: [result.name],
                              });
                            }
                          }, 160170)}
                          required
                          helperText="What kind of role is this? (e.g., 'CEO', 'manager', 'operator')"
                        />
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Role Context */}
                  <Paper sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Role Context
                    </Typography>
                    <Grid container spacing={2}>
                      <Grid item xs={12}>
                        <EntitySelector
                          uid={values.held_by}
                          name={values.held_by_name}
                          label="Currently Held By"
                          onSearch={() => handleOpen("holder", (key: string, result: any) => {
                            if (result) {
                              setFieldValue("held_by", result.uid);
                              setFieldValue("held_by_name", result.name);
                              handlePreviewUpdate({
                                ...values,
                                held_by: result.uid,
                                held_by_name: result.name,
                              });
                            }
                          }, 730044)}
                          helperText="Optional: Who currently holds this role/position"
                        />
                      </Grid>
                      
                      <Grid item xs={12} md={6}>
                        <TextField
                          label="Valid From"
                          type="date"
                          value={values.valid_from}
                          onChange={(e) => {
                            setFieldValue("valid_from", e.target.value);
                            handlePreviewUpdate({ ...values, valid_from: e.target.value });
                          }}
                          fullWidth
                          InputLabelProps={{ shrink: true }}
                          helperText="When this role becomes/became active"
                        />
                      </Grid>
                      
                      <Grid item xs={12} md={6}>
                        <TextField
                          label="Valid Until"
                          type="date"
                          value={values.valid_until}
                          onChange={(e) => {
                            setFieldValue("valid_until", e.target.value);
                            handlePreviewUpdate({ ...values, valid_until: e.target.value });
                          }}
                          fullWidth
                          InputLabelProps={{ shrink: true }}
                          helperText="When this role expires/expired"
                        />
                      </Grid>
                    </Grid>
                    
                    <Alert severity="info" sx={{ mt: 2 }}>
                      <Typography variant="body2">
                        <strong>When to use individual roles:</strong>
                        <br />• Specific named positions: "CEO of Microsoft (2014-present)"
                        <br />• Unique offices: "44th President of the United States"
                        <br />• Numbered positions: "Board Member Seat #3"
                        <br /><br />
                        <strong>When NOT to use:</strong>
                        <br />• Generic role types: Use "Kind of Role" form instead
                        <br />• Reusable roles: Define as kinds, not individuals
                      </Typography>
                    </Alert>
                  </Paper>

                  {/* Alternative Names */}
                  <AlternativeNamesSection
                    values={values}
                    setFieldValue={setFieldValue}
                    onUpdate={(updatedValues) => handlePreviewUpdate(updatedValues)}
                  />

                  {/* Submit Section */}
                  <Paper sx={{ p: 3 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={isSubmitting || !values.name || values.classifiers.length === 0}
                      startIcon={isSubmitting ? <CircularProgress size={20} /> : <AutoAwesomeIcon />}
                      sx={{ mb: 2 }}
                    >
                      {isSubmitting ? "Creating Individual Role..." : "Create Individual Role"}
                    </Button>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        Individual role created successfully!
                      </Alert>
                    )}

                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {submitError || "Failed to create individual. Please try again."}
                      </Alert>
                    )}
                  </Paper>
                </Stack>
              </Form>
            )}
          </Formik>
        </Grid>

        <Grid item xs={12} lg={4}>
          <Paper sx={{ p: 2, position: "sticky", top: 20 }}>
            <Typography variant="h6" gutterBottom>
              Fact Preview
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 2 }}>
              {isPreviewLoading ? "Generating preview..." : `${previewFacts.length} facts will be generated`}
            </Typography>
            {isPreviewLoading ? (
              <Box sx={{ display: "flex", justifyContent: "center", p: 3 }}>
                <CircularProgress />
              </Box>
            ) : (
              <Box sx={{ maxHeight: "70vh", overflow: "auto" }}>
                <Table rows={previewFacts} height={400} />
              </Box>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default IndividualRoleForm;
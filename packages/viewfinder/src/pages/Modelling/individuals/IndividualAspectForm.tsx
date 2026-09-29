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
import { IndividualAspectSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import {
  EntitySelector,
  AlternativeNamesSection,
  MultiEntitySelector,
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickerOptions } from "../pickerSettings";

/**
 * Form for creating Individual Aspect instances
 * Represents specific property values (e.g., "red", "100 kg", "25°C")
 */

interface IndividualAspectFormProps {
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: number,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualAspectForm: React.FC<IndividualAspectFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const validationSchema = IndividualAspectSchema.pick({
    name: true,
    nature: true,
    category: true,
  }).extend({
    name: z.string().min(1, "Name/value is required"),
    classifiers: z.array(z.number()).min(1, "At least one classifier (kind of aspect) is required"),
  });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: validationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  const {
    previewFacts,
    canSubmit,
    rejections,
    factCheck,
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("individual-aspect");

  const initialValues = {
    uid: 1,
    name: "",
    nature: "individual" as const,
    category: "aspect" as const,
    
    // Classification (what kind of aspect is this?)
    classifiers: [],
    classifierNames: [],
    
    // What this aspect is possessed by
    possessed_by: [],
    possessed_by_names: [],
    
    // Qualification value (for quantitative aspects)
    qualification_value: null,
    qualification_unit: "",
    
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
        Create Individual Aspect
      </Typography>
      <Typography variant="body1" color="text.secondary" paragraph>
        Create a specific aspect instance (property value) that can be possessed by physical objects.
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
                <AutoPreview generatePreview={generatePreview} />
                <Stack spacing={3}>
                  {/* Core Properties */}
                  <Paper sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Core Properties
                    </Typography>
                    <Grid container spacing={2}>
                      <Grid item xs={12} md={8}>
                        <Field name="name">
                          {({ field, meta }: any) => (
                            <TextField
                              {...field}
                              label="Name/Value"
                              fullWidth
                              required
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error || "e.g., 'red', '100 kg', '25°C', 'serial number ABC123'"}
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
                      
                      <Grid item xs={12} md={4}>
                        <TextField
                          label="Unit (if applicable)"
                          value={values.qualification_unit}
                          onChange={(e) => {
                            setFieldValue("qualification_unit", e.target.value);
                            handlePreviewUpdate({ ...values, qualification_unit: e.target.value });
                          }}
                          fullWidth
                          helperText="e.g., 'kg', '°C', 'meters'"
                        />
                      </Grid>
                      
                      <Grid item xs={12}>
                        <Typography variant="subtitle2" gutterBottom>
                          Classification <span style={{ color: "red" }}>*</span>
                        </Typography>
                        <EntitySelector
                          uid={values.classifiers[0]}
                          name={values.classifierNames[0] || ""}
                          label="Kind of Aspect"
                          onSearch={() => handleOpen("classifier", (key: string, result: any) => {
                            if (result && result.lh_object_uid && result.lh_object_name) {
                              setFieldValue("classifiers", [result.lh_object_uid]);
                              setFieldValue("classifierNames", [result.lh_object_name]);
                              handlePreviewUpdate({
                                ...values,
                                classifiers: [result.lh_object_uid],
                                classifierNames: [result.lh_object_name],
                              });
                            }
                          }, 790229)}
                          required
                          helperText="What kind of aspect is this? (e.g., 'color', 'weight', 'temperature', 'serial number')"
                        />
                      </Grid>
                      
                      <Grid item xs={12}>
                        <TextField
                          label="Numeric Value (optional)"
                          type="number"
                          value={values.qualification_value || ""}
                          onChange={(e) => {
                            const newVal = e.target.value ? parseFloat(e.target.value) : null;
                            setFieldValue("qualification_value", newVal);
                            handlePreviewUpdate({ ...values, qualification_value: newVal });
                          }}
                          fullWidth
                          helperText="For quantitative aspects, enter the numeric value"
                        />
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Possessed By */}
                  <Paper sx={{ p: 3 }}>
                    <Typography variant="h6" gutterBottom>
                      Possessed By
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                      What entities possess this aspect? (Optional - can be specified later through relations)
                    </Typography>
                    <MultiEntitySelector
                      items={values.possessed_by.map((uid: number, index: number) => ({
                        uid,
                        name: values.possessed_by_names[index] || "",
                      }))}
                      fieldName="possessed_by"
                      label="Possessor"
                      setFieldValue={setFieldValue}
                      onSearch={(index) => handleOpen("possessor", (key: string, result: any) => {
                        if (result && result.lh_object_uid && result.lh_object_name) {
                          const newPossessors = [...values.possessed_by];
                          const newNames = [...values.possessed_by_names];
                          newPossessors[index] = result.lh_object_uid;
                          newNames[index] = result.lh_object_name;
                          setFieldValue("possessed_by", newPossessors);
                          setFieldValue("possessed_by_names", newNames);
                          handlePreviewUpdate({
                            ...values,
                            possessed_by: newPossessors,
                            possessed_by_names: newNames,
                          });
                        }
                      }, 730044, "", { picker: "individuals" })}
                      onAdd={() => {
                        setFieldValue("possessed_by", [...values.possessed_by, null]);
                        setFieldValue("possessed_by_names", [...values.possessed_by_names, ""]);
                      }}
                      onRemove={(index) => {
                        const newPossessors = values.possessed_by.filter((_: any, i: number) => i !== index);
                        const newNames = values.possessed_by_names.filter((_: any, i: number) => i !== index);
                        setFieldValue("possessed_by", newPossessors);
                        setFieldValue("possessed_by_names", newNames);
                        handlePreviewUpdate({
                          ...values,
                          possessed_by: newPossessors,
                          possessed_by_names: newNames,
                        });
                      }}
                      itemLabel={(item, index) => item.name || `Possessor ${index + 1}`}
                    />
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
                      disabled={
                        !canSubmit(values).ok ||
                        !values.name ||
                        values.classifiers.length === 0
                      }
                      startIcon={isSubmitting ? <CircularProgress size={20} /> : <AutoAwesomeIcon />}
                      sx={{ mb: 2 }}
                    >
                      {isSubmitting ? "Creating Individual Aspect..." : "Create Individual Aspect"}
                    </Button>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        Individual aspect created successfully!
                      </Alert>
                    )}

                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {submitError || "Failed to create individual. Please try again."}
                      </Alert>
                    )}

                    <PreviewCheckNote factCheck={factCheck} />
                    {previewError && (
                      <Alert severity="warning" sx={{ mb: 2 }}>
                        Preview failed: {previewError}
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
                <Table
                  rows={previewFacts}
                  height={400}
                  rejections={rejections}
                />
              </Box>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
};

export default IndividualAspectForm;
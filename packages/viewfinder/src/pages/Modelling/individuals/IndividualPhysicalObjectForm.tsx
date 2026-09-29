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
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Stack,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  AutoAwesome as AutoAwesomeIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { IndividualPhysicalObjectSchema } from "@relica/types";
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

/**
 * Form for creating Individual Physical Object instances
 * Implements the IndividualPhysicalObject schema from @relica/types
 */

interface IndividualPhysicalObjectFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualPhysicalObjectForm: React.FC<IndividualPhysicalObjectFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  // Create validation schema directly since the imported schema is ZodType<any>
  const validationSchema = z.object({
    name: z.string().min(1, "Name is required"),
    nature: z.literal("individual"),
    category: z.literal("physical-object"),
    classifiers: z.array(z.number()).min(1, "At least one classifier (kind) is required"),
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
  } = useClarity2Modelling("individual-physical-object");

  const initialValues = {
    // Core entity fields
    uid: 1,
    name: "",
    nature: "individual" as const,
    category: "physical-object" as const,
    
    // Classification
    classifiers: [] as number[],
    classifierNames: [] as string[],
    
    // Alternative names
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],
    
    // Individual-specific properties (store UIDs only per schema)
    aspects: [] as number[],
    aspectNames: [] as string[], // For UI display only
    involvements: [] as number[],
    involvementNames: [] as string[], // For UI display only
    roles: [] as number[],
    roleNames: [] as string[], // For UI display only
    
    // Metadata
    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = useState<
    "none" | "success" | "error"
  >("none");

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
    <Box sx={{ maxWidth: '1600px', mx: 'auto' }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Create Individual Physical Object
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a specific instance of a physical object with its properties and relationships
        </Typography>
      </Box>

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
            <Grid container spacing={3}>
              {/* Left Column - Main Form */}
              <Grid item xs={12} lg={6}>
                <Stack spacing={2}>
                  {/* Core Definition */}
                  <Paper sx={{ p: 2 }}>
                    <Typography variant="h6" gutterBottom>
                      Core Properties
                    </Typography>
                    <Grid container spacing={2}>
                      <Grid item xs={12}>
                        <Field name="name">
                          {({ field, meta }: any) => (
                            <TextField
                              {...field}
                              label="Name"
                              fullWidth
                              required
                              size="small"
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error || "The specific name of this individual object"}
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
                        <MultiEntitySelector
                          items={values.classifiers.map((uid: number, index: number) => ({
                            uid,
                            name: values.classifierNames[index] || "",
                          }))}
                          fieldName="classifiers"
                          label="Kind"
                          setFieldValue={setFieldValue}
                          onSearch={(index) => handleOpen("classifier", (key: string, result: any) => {
                            if (result && result.lh_object_uid && result.lh_object_name) {
                              const newClassifiers = [...values.classifiers];
                              const newNames = [...values.classifierNames];
                              newClassifiers[index] = result.lh_object_uid;
                              newNames[index] = result.lh_object_name;
                              setFieldValue("classifiers", newClassifiers);
                              setFieldValue("classifierNames", newNames);
                              handlePreviewUpdate({
                                ...values,
                                classifiers: newClassifiers,
                                classifierNames: newNames,
                              });
                            }
                          }, 730044)}
                          onAdd={() => {
                            setFieldValue("classifiers", [...values.classifiers, null]);
                            setFieldValue("classifierNames", [...values.classifierNames, ""]);
                          }}
                          onRemove={(index) => {
                            const newClassifiers = values.classifiers.filter((_: any, i: number) => i !== index);
                            const newNames = values.classifierNames.filter((_: any, i: number) => i !== index);
                            setFieldValue("classifiers", newClassifiers);
                            setFieldValue("classifierNames", newNames);
                            handlePreviewUpdate({
                              ...values,
                              classifiers: newClassifiers,
                              classifierNames: newNames,
                            });
                          }}
                          itemLabel={(item, index) => `Classification ${index + 1}`}
                        />
                        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                          What kind(s) of physical object is this? (e.g., "car", "building", "tool")
                        </Typography>
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Alternative Names */}
                  <AlternativeNamesSection
                    values={values}
                    setFieldValue={setFieldValue}
                    onUpdate={(updatedValues) => handlePreviewUpdate(updatedValues)}
                  />

                  {/* Aspects (Properties) */}
                  <Accordion elevation={0} sx={{ border: '1px solid', borderColor: 'divider', '&:before': { display: 'none' } }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Aspects (Properties)</Typography>
                      <Typography variant="caption" sx={{ ml: 2, color: "text.secondary" }}>
                        Specific properties of this individual
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <MultiEntitySelector
                        items={values.aspects.map((uid: number, index: number) => ({
                          uid,
                          name: values.aspectNames?.[index] || `aspect-${uid}`
                        }))}
                        fieldName="aspects"
                        label="Aspect"
                        setFieldValue={setFieldValue}
                        onSearch={(index) => handleOpen(`aspect_${index}`, (key: string, result: any) => {
                          if (result && result.lh_object_uid && result.lh_object_name) {
                            const newAspects = [...values.aspects];
                            const newNames = [...(values.aspectNames || [])];
                            newAspects[index] = result.lh_object_uid;
                            newNames[index] = result.lh_object_name;
                            setFieldValue("aspects", newAspects);
                            setFieldValue("aspectNames", newNames);
                            handlePreviewUpdate({
                              ...values,
                              aspects: newAspects,
                              aspectNames: newNames,
                            });
                          }
                        }, 790229)}
                        onAdd={() => {
                          setFieldValue("aspects", [...values.aspects, null]);
                          setFieldValue("aspectNames", [...(values.aspectNames || []), ""]);
                        }}
                        onRemove={(index) => {
                          const newAspects = values.aspects.filter((_: any, i: number) => i !== index);
                          const newNames = (values.aspectNames || []).filter((_: any, i: number) => i !== index);
                          setFieldValue("aspects", newAspects);
                          setFieldValue("aspectNames", newNames);
                          handlePreviewUpdate({
                            ...values,
                            aspects: newAspects,
                            aspectNames: newNames,
                          });
                        }}
                        itemLabel={(item, index) => {
                          if (item.name) return item.name;
                          return `Aspect ${index + 1}`;
                        }}
                      />
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>
                        Examples: color (red), weight (100kg), serial number (ABC123)
                      </Typography>
                    </AccordionDetails>
                  </Accordion>

                  {/* Involvements (Activities) */}
                  <Accordion elevation={0} sx={{ border: '1px solid', borderColor: 'divider', '&:before': { display: 'none' } }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Involvements</Typography>
                      <Typography variant="caption" sx={{ ml: 2, color: "text.secondary" }}>
                        Activities or occurrences this individual participates in
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <MultiEntitySelector
                        items={values.involvements.map((uid: number, index: number) => ({
                          uid,
                          name: values.involvementNames?.[index] || `occurrence-${uid}`
                        }))}
                        fieldName="involvements"
                        label="Involvement"
                        setFieldValue={setFieldValue}
                        onSearch={(index) => handleOpen(`involvement_${index}`, (key: string, result: any) => {
                          if (result && result.lh_object_uid && result.lh_object_name) {
                            const newInvolvements = [...values.involvements];
                            const newNames = [...(values.involvementNames || [])];
                            newInvolvements[index] = result.lh_object_uid;
                            newNames[index] = result.lh_object_name;
                            setFieldValue("involvements", newInvolvements);
                            setFieldValue("involvementNames", newNames);
                            handlePreviewUpdate({
                              ...values,
                              involvements: newInvolvements,
                              involvementNames: newNames,
                            });
                          }
                        }, 193671)}
                        onAdd={() => {
                          setFieldValue("involvements", [...values.involvements, null]);
                          setFieldValue("involvementNames", [...(values.involvementNames || []), ""]);
                        }}
                        onRemove={(index) => {
                          const newInvolvements = values.involvements.filter((_: any, i: number) => i !== index);
                          const newNames = (values.involvementNames || []).filter((_: any, i: number) => i !== index);
                          setFieldValue("involvements", newInvolvements);
                          setFieldValue("involvementNames", newNames);
                          handlePreviewUpdate({
                            ...values,
                            involvements: newInvolvements,
                            involvementNames: newNames,
                          });
                        }}
                        itemLabel={(item, index) => {
                          if (item.name) return item.name;
                          return `Involvement ${index + 1}`;
                        }}
                      />
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>
                        Examples: manufacturing process, transportation event, maintenance activity
                      </Typography>
                    </AccordionDetails>
                  </Accordion>

                  {/* Roles */}
                  <Accordion elevation={0} sx={{ border: '1px solid', borderColor: 'divider', '&:before': { display: 'none' } }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Roles</Typography>
                      <Typography variant="caption" sx={{ ml: 2, color: "text.secondary" }}>
                        Roles this individual can play in relations
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <MultiEntitySelector
                        items={values.roles.map((uid: number, index: number) => ({
                          uid,
                          name: values.roleNames?.[index] || `role-${uid}`
                        }))}
                        fieldName="roles"
                        label="Role"
                        setFieldValue={setFieldValue}
                        onSearch={(index) => handleOpen(`role_${index}`, (key: string, result: any) => {
                          if (result && result.lh_object_uid && result.lh_object_name) {
                            const newRoles = [...values.roles];
                            const newNames = [...(values.roleNames || [])];
                            newRoles[index] = result.lh_object_uid;
                            newNames[index] = result.lh_object_name;
                            setFieldValue("roles", newRoles);
                            setFieldValue("roleNames", newNames);
                            handlePreviewUpdate({
                              ...values,
                              roles: newRoles,
                              roleNames: newNames,
                            });
                          }
                        }, 160170)}
                        onAdd={() => {
                          setFieldValue("roles", [...values.roles, null]);
                          setFieldValue("roleNames", [...(values.roleNames || []), ""]);
                        }}
                        onRemove={(index) => {
                          const newRoles = values.roles.filter((_: any, i: number) => i !== index);
                          const newNames = (values.roleNames || []).filter((_: any, i: number) => i !== index);
                          setFieldValue("roles", newRoles);
                          setFieldValue("roleNames", newNames);
                          handlePreviewUpdate({
                            ...values,
                            roles: newRoles,
                            roleNames: newNames,
                          });
                        }}
                        itemLabel={(item, index) => {
                          if (item.name) return item.name;
                          return `Role ${index + 1}`;
                        }}
                      />
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>
                        Examples: owner, operator, manufacturer, supplier
                      </Typography>
                    </AccordionDetails>
                  </Accordion>
                </Stack>
              </Grid>

              {/* Right Column - Preview & Submit */}
              <Grid item xs={12} lg={6}>
                <Stack spacing={2} sx={{ position: 'sticky', top: 20 }}>
                  {/* Fact Preview */}
                  <Paper sx={{ p: 2 }}>
                    <Typography variant="subtitle2" gutterBottom>
                      Fact Preview
                    </Typography>
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      display="block"
                      sx={{ mb: 1 }}
                    >
                      {isPreviewLoading
                        ? "Generating preview..."
                        : `${previewFacts.length} facts will be generated`}
                    </Typography>

                    {isPreviewLoading ? (
                      <Box sx={{ display: "flex", justifyContent: "center", p: 2 }}>
                        <CircularProgress size={24} />
                      </Box>
                    ) : (
                      <Box sx={{ maxHeight: "300px", overflow: "auto" }}>
                        <Table
                          rows={previewFacts}
                          height={280}
                          rejections={rejections}
                        />
                      </Box>
                    )}
                  </Paper>

                  {/* Submit Button */}
                  <Button
                    type="submit"
                    variant="contained"
                    size="large"
                    fullWidth
                    disabled={
                      !canSubmit(values).ok ||
                      !values.name ||
                      values.classifiers.length === 0
                    }
                    startIcon={
                      isSubmitting ? (
                        <CircularProgress size={20} color="inherit" />
                      ) : (
                        <AutoAwesomeIcon />
                      )
                    }
                  >
                    {isSubmitting
                      ? "Creating..."
                      : "Create Individual Physical Object"}
                  </Button>

                  {/* Status Messages */}
                  {submissionStatus === "success" && (
                    <Alert severity="success">
                      Individual physical object created successfully!
                    </Alert>
                  )}

                  {(submissionStatus === "error" || submitError) && (
                    <Alert severity="error">
                      {submitError || "Failed to create individual. Please try again."}
                    </Alert>
                  )}

                  <PreviewCheckNote factCheck={factCheck} />
                  {previewError && (
                    <Alert severity="warning">
                      Preview generation failed: {previewError}
                    </Alert>
                  )}
                </Stack>
              </Grid>
            </Grid>
          </Form>
          )}
        </Formik>
    </Box>
  );
};

export default IndividualPhysicalObjectForm;
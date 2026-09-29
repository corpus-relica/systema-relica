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
  Accordion,
  AccordionSummary,
  AccordionDetails,
  useTheme,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { KindOfRelationSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { EntitySelector, AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";

/**
 * Form for creating Kind of Relation definitions
 * Relations connect entities through roles
 */

interface KindOfRelationFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const KindOfRelationForm: React.FC<KindOfRelationFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const theme = useTheme();
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>('core');

  const validationSchema = KindOfRelationSchema.pick({
    name: true,
    nature: true,
    category: true,
  }).extend({
    name: z.string().min(1, "Name is required"),
    definitions: z.array(z.string()).min(1, "At least one definition is required"),
    supertypes: z.array(z.number()).min(1, "At least one supertype is required"),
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
  } = useClarity2Modelling("kind-of-relation");

  const initialValues = {
    uid: 1,
    name: "",
    nature: "kind" as const,
    category: "relation" as const,
    definitions: [""],
    supertypes: [2850], // Default to "relation"
    supertypeNames: ["relation"],
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],

    // Relation-specific fields (matching schema)
    required_role1: null as number | null,
    required_role1_name: "",
    required_role2: null as number | null,
    required_role2_name: "",

    collection: collection,
  };

  const [submissionStatus, setSubmissionStatus] = useState<"none" | "success" | "error">("none");

  const handleAccordionChange = (panel: string) => (event: React.SyntheticEvent, isExpanded: boolean) => {
    setExpandedAccordion(isExpanded ? panel : false);
  };

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasRoles = values.required_role1 !== null || values.required_role2 !== null;
    const hasAltNames = values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;
    return { hasRoles, hasAltNames };
  };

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
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Relation
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a new kind of relation that connects entities through roles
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
        {({ values, setFieldValue, errors, touched }) => {
          const { hasRoles, hasAltNames } = getCompletionStatus(values);

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    {/* Core Definition */}
                    <Accordion
                      expanded={expandedAccordion === 'core'}
                      onChange={handleAccordionChange('core')}
                      elevation={0}
                      sx={{
                        border: '1px solid',
                        borderColor: 'divider',
                        '&:before': { display: 'none' }
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                          <Typography variant="h6">Core Definition</Typography>
                          {values.name && values.definitions[0] && (
                            <CheckCircleIcon color="success" fontSize="small" />
                          )}
                        </Box>
                      </AccordionSummary>
                      <AccordionDetails>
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
                                helperText={meta.touched && meta.error || "e.g., 'ownership', 'composition', 'connection', 'marriage'"}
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
                          <EntitySelector
                            uid={values.supertypes[0]}
                            name={values.supertypeNames[0]}
                            label="Supertype"
                            onSearch={() => handleOpen("supertype", (key: string, result: any) => {
                              if (result && result.lh_object_uid && result.lh_object_name) {
                                setFieldValue("supertypes", [result.lh_object_uid]);
                                setFieldValue("supertypeNames", [result.lh_object_name]);
                                handlePreviewUpdate({
                                  ...values,
                                  supertypes: [result.lh_object_uid],
                                  supertypeNames: [result.lh_object_name],
                                });
                              }
                            }, 2850)}
                            required
                            helperText="The kind of relation this specializes"
                          />
                        </Grid>

                        <Grid item xs={12}>
                          <Field name="definitions[0]">
                            {({ field, meta }: any) => (
                              <TextField
                                {...field}
                                label="Definition"
                                fullWidth
                                required
                                multiline
                                rows={2}
                                size="small"
                                error={meta.touched && !!meta.error}
                                helperText={meta.touched && meta.error || "Define what this relation represents"}
                                onChange={(e) => {
                                  field.onChange(e);
                                  setTimeout(() => handlePreviewUpdate({ ...values, definitions: [e.target.value] }), 300);
                                }}
                              />
                            )}
                          </Field>
                        </Grid>

                      </Grid>
                      </AccordionDetails>
                    </Accordion>

                    {/* Alternative Names */}
                    <Accordion
                      expanded={expandedAccordion === 'altnames'}
                      onChange={handleAccordionChange('altnames')}
                      elevation={0}
                      sx={{
                        border: '1px solid',
                        borderColor: 'divider',
                        '&:before': { display: 'none' }
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                          <Typography variant="h6">Alternative Names</Typography>
                          {hasAltNames && <CheckCircleIcon color="success" fontSize="small" />}
                          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', mr: 2 }}>
                            Optional
                          </Typography>
                        </Box>
                      </AccordionSummary>
                      <AccordionDetails>
                        <AlternativeNamesSection
                          values={values}
                          setFieldValue={setFieldValue}
                          onUpdate={(updatedValues) => handlePreviewUpdate(updatedValues)}
                        />
                      </AccordionDetails>
                    </Accordion>

                    {/* Required Roles */}
                    <Accordion
                      expanded={expandedAccordion === 'roles'}
                      onChange={handleAccordionChange('roles')}
                      elevation={0}
                      sx={{
                        border: '1px solid',
                        borderColor: 'divider',
                        '&:before': { display: 'none' }
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, width: '100%' }}>
                          <Typography variant="h6">Required Roles</Typography>
                          {hasRoles && <CheckCircleIcon color="success" fontSize="small" />}
                          <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto', mr: 2 }}>
                            Roles that must be filled in this relation
                          </Typography>
                        </Box>
                      </AccordionSummary>
                      <AccordionDetails>
                        <Grid container spacing={2}>
                          <Grid item xs={12} md={6}>
                            <EntitySelector
                              uid={values.required_role1}
                              name={values.required_role1_name}
                              label="First Required Role"
                              onSearch={() => handleOpen("role1", (key: string, result: any) => {
                                if (result && result.lh_object_uid && result.lh_object_name) {
                                  setFieldValue("required_role1", result.lh_object_uid);
                                  setFieldValue("required_role1_name", result.lh_object_name);
                                  handlePreviewUpdate({
                                    ...values,
                                    required_role1: result.lh_object_uid,
                                    required_role1_name: result.lh_object_name,
                                  });
                                }
                              }, 160170)}
                              helperText="e.g., 'owner', 'parent', 'source'"
                            />
                          </Grid>

                          <Grid item xs={12} md={6}>
                            <EntitySelector
                              uid={values.required_role2}
                              name={values.required_role2_name}
                              label="Second Required Role"
                              onSearch={() => handleOpen("role2", (key: string, result: any) => {
                                if (result && result.lh_object_uid && result.lh_object_name) {
                                  setFieldValue("required_role2", result.lh_object_uid);
                                  setFieldValue("required_role2_name", result.lh_object_name);
                                  handlePreviewUpdate({
                                    ...values,
                                    required_role2: result.lh_object_uid,
                                    required_role2_name: result.lh_object_name,
                                  });
                                }
                              }, 160170)}
                              helperText="e.g., 'owned', 'child', 'target'"
                            />
                          </Grid>
                        </Grid>

                        <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 2 }}>
                          Example: In an "ownership" relation, the required roles might be "owner" and "owned item"
                        </Typography>
                      </AccordionDetails>
                    </Accordion>
                  </Stack>
                </Grid>

                {/* Right Column - Preview & Submit */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2} sx={{ position: 'sticky', top: 20 }}>
                    {/* Status Overview */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Form Status
                      </Typography>
                      <Stack spacing={1}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          {values.name && values.definitions[0] ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Core Definition</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          {hasRoles ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Required Roles</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          {hasAltNames ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Alternative Names</Typography>
                        </Box>
                      </Stack>
                    </Paper>

                    {/* Fact Preview */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Fact Preview
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                        {isPreviewLoading ? "Generating preview..." : `${previewFacts.length} facts will be generated`}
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
                        !values.definitions[0]
                      }
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} color="inherit" />
                        ) : (
                          <AutoAwesomeIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Creating..." : "Create Kind of Relation"}
                    </Button>

                    {/* Status Messages */}
                    {submissionStatus === "success" && (
                      <Alert severity="success">Created successfully!</Alert>
                    )}
                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error">
                        {submitError || "Failed to create. Please try again."}
                      </Alert>
                    )}
                    <PreviewCheckNote factCheck={factCheck} />
                    {previewError && (
                      <Alert severity="warning">Preview failed: {previewError}</Alert>
                    )}
                  </Stack>
                </Grid>
              </Grid>
            </Form>
          );
        }}
      </Formik>
    </Box>
  );
};

export default KindOfRelationForm;

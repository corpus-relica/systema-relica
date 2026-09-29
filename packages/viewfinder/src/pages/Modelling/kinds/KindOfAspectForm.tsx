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
  FormControl,
  FormLabel,
  RadioGroup,
  FormControlLabel,
  Radio,
  useTheme,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { KindOfAspectSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { EntitySelector, AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import type { KindOfAspectFormValues } from "../payloads/kindOfAspect";
import { kindOfAspectInitialValues } from "../payloads/kindOfAspect";

/**
 * Form for creating Kind of Aspect definitions
 * Aspects are properties, characteristics, or qualities
 */

interface KindOfAspectFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const KindOfAspectForm: React.FC<KindOfAspectFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const theme = useTheme();
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>('core');

  const validationSchema = KindOfAspectSchema.pick({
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
    validation,
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("kind-of-aspect");

  const initialValues = kindOfAspectInitialValues(collection);

  const [submissionStatus, setSubmissionStatus] = useState<"none" | "success" | "error">("none");

  const handleAccordionChange = (panel: string) => (event: React.SyntheticEvent, isExpanded: boolean) => {
    setExpandedAccordion(isExpanded ? panel : false);
  };

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasAltNames = values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;
    return { hasAltNames };
  };

  const handleSubmit = async (values: KindOfAspectFormValues) => {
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

  const handlePreviewUpdate = async (values: KindOfAspectFormValues) => {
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
          Define Kind of Aspect
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a new kind of aspect (property, characteristic, or quality)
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
          const { hasAltNames } = getCompletionStatus(values);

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
                              helperText={meta.touched && meta.error || "e.g., 'color', 'weight', 'temperature', 'serial number'"}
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
                        <FormControl component="fieldset" size="small">
                          <FormLabel component="legend" sx={{ fontSize: '0.875rem' }}>Aspect Type</FormLabel>
                          <RadioGroup
                            row
                            value={values.type}
                            onChange={(e) => {
                              const type = e.target
                                .value as KindOfAspectFormValues["type"];
                              setFieldValue("type", type);
                              handlePreviewUpdate({ ...values, type });
                            }}
                          >
                            <FormControlLabel value="standard" control={<Radio size="small" />} label="Standard Kind" />
                            <FormControlLabel value="qualitative" control={<Radio size="small" />} label="Qualitative Aspect" />
                          </RadioGroup>
                        </FormControl>
                      </Grid>

                      <Grid item xs={12}>
                        <EntitySelector
                          uid={values.supertypes[0]}
                          name={values.supertypeNames[0]}
                          label={values.type === "qualitative" ? "Conceptual Aspect" : "Supertype"}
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
                          }, 790229)}
                          required
                          helperText={values.type === "qualitative"
                            ? "The conceptual aspect this qualifies (e.g., 'colour', 'temperature')"
                            : "The kind of aspect this specializes (e.g., 'aspect', 'physical property', 'quality')"}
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
                              helperText={meta.touched && meta.error || "Define what this aspect represents"}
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
              {isSubmitting ? "Creating..." : "Create Kind of Aspect"}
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
            <PreviewCheckNote factCheck={factCheck} validation={validation} />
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

export default KindOfAspectForm;
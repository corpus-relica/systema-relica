import React, { useState, useEffect } from "react";
import { Formik, Field, Form, FieldArray } from "formik";
import Grid from "@mui/material/Grid";
import {
  IconButton,
  Button,
  Alert,
  CircularProgress,
  Box,
  Typography,
  Paper,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  TextField,
  Divider,
  Stack,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  AutoAwesome as AutoAwesomeIcon,
  Search as SearchIcon,
  Event as EventIcon,
  Place as PlaceIcon,
  AccountTree as AccountTreeIcon,
} from "@mui/icons-material";
import Table from "../ui/Table";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import DefinitionField from "../ui/DefinitionField";
import { z } from "zod";
import { KindOfOccurrence, KindOfOccurrenceSchema } from "@relica/types";
import { useZodValidation, getFirstErrorMessage } from "../../../hooks/useZodValidation";

/**
 * CreateOccurrenceV2 - Complex occurrence definition using Clarity2 pipeline
 * Part of Phase 4 complex model migrations
 *
 * Handles the most complex occurrence patterns including:
 * - Core occurrence definition facts (1146: specialization)
 * - Multiple involvement management with role requirements
 * - Dynamic involvement creation and deletion
 * - Role requirement validation (4731: role-1, 4733: role-2)
 * - Occurrence-role link generation (5343: can by definition have a role as a)
 * - Optional temporal and location context
 */

interface CreateOccurrenceV2Props {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const CreateOccurrenceV2: React.FC<CreateOccurrenceV2Props> = (props) => {
  const { handleOpen, handleClose, collection } = props;
  const {
    previewFacts,
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("kind-of-occurrence");

  // Create a custom validation schema for the form structure
  // Note: This is a partial implementation as the full schema from @relica/types
  // doesn't match the UI form structure exactly. Leaving non-matching features dangling.
  const formValidationSchema = KindOfOccurrenceSchema ? 
    KindOfOccurrenceSchema.pick({
      name: true,
    }).extend({
      name: z.string().min(1, "Occurrence name is required"),
      definitions: z.array(z.string()).optional(),
      // Other fields are left unvalidated as they don't match the core schema
    }) : 
    z.object({
      name: z.string().min(1, "Occurrence name is required"),
      definitions: z.array(z.string()).optional(),
    });

  const {
    validate: validateForm,
    errors: validationErrors,
    getFormikErrors,
    clearErrors: clearValidationErrors,
  } = useZodValidation({
    schema: formValidationSchema,
    mode: 'onChange',
    debounceMs: 300,
  });

  const initialValues = {
    uid: 1,
    name: "",
    definitions: [],
    supertype: {
      lh_object_uid: 193671, // Default occurrence supertype
      lh_object_name: "occurrence",
    },
    involvements: [],
    temporalContext: null, // Optional temporal entity
    locationContext: null, // Optional location entity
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
      // Clear success message after 3 seconds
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

  const createEmptyInvolvement = () => ({
    name: "",
    definition: "",
    supertype: {
      lh_object_uid: 4767, // Default involvement supertype
      lh_object_name: "involvement",
    },
    requiredRole1: null,
    requiredRole2: null,
  });

  const renderInvolvementField = (
    involvement: any,
    index: number,
    values: any,
    setFieldValue: any,
    remove: any
  ) => {
    return (
      <Paper key={index} sx={{ p: 3, border: 1, borderColor: "divider" }}>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            mb: 2,
          }}
        >
          <Typography
            variant="subtitle2"
            sx={{ display: "flex", alignItems: "center", gap: 1 }}
          >
            <AccountTreeIcon fontSize="small" />
            Involvement #{index + 1}
          </Typography>
          <IconButton
            size="small"
            color="error"
            onClick={() => remove(index)}
            sx={{ opacity: 0.7, "&:hover": { opacity: 1 } }}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Box>

        <Grid container spacing={2}>
          {/* Involvement Definition */}
          <Grid item xs={12} md={6}>
            <TextField
              label="Involvement Name"
              value={involvement.name || ""}
              onChange={(e) => {
                const newInvolvements = [...values.involvements];
                newInvolvements[index] = {
                  ...involvement,
                  name: e.target.value,
                };
                setFieldValue("involvements", newInvolvements);
                setTimeout(
                  () =>
                    handlePreviewUpdate({
                      ...values,
                      involvements: newInvolvements,
                    }),
                  300
                );
              }}
              size="small"
              fullWidth
              sx={{ mb: 2 }}
            />

            <TextField
              label="Involvement Definition"
              value={involvement.definition || ""}
              onChange={(e) => {
                const newInvolvements = [...values.involvements];
                newInvolvements[index] = {
                  ...involvement,
                  definition: e.target.value,
                };
                setFieldValue("involvements", newInvolvements);
                setTimeout(
                  () =>
                    handlePreviewUpdate({
                      ...values,
                      involvements: newInvolvements,
                    }),
                  300
                );
              }}
              multiline
              rows={2}
              size="small"
              fullWidth
              sx={{ mb: 2 }}
            />

            {/* Involvement Supertype */}
            <Typography
              variant="caption"
              color="text.secondary"
              gutterBottom
              display="block"
            >
              Involvement Supertype
            </Typography>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                value={involvement.supertype?.lh_object_uid || 4767}
                placeholder="UID"
                sx={{ width: "100px" }}
                disabled
              />
              <TextField
                size="small"
                value={involvement.supertype?.lh_object_name || "involvement"}
                placeholder="Involvement Supertype"
                sx={{ flexGrow: 1 }}
                disabled
              />
              <IconButton
                onClick={() => {
                  const fieldPath = `involvements.${index}.supertype`;
                  handleOpen(fieldPath, setFieldValue, 4767);
                }}
                sx={{
                  border: 1,
                  borderColor: "divider",
                  "&:hover": { borderColor: "primary.main" },
                }}
              >
                <SearchIcon />
              </IconButton>
            </Box>
          </Grid>

          {/* Role Requirements */}
          <Grid item xs={12} md={6}>
            <Typography
              variant="caption"
              color="text.secondary"
              gutterBottom
              display="block"
            >
              Required Roles
            </Typography>

            {/* Required Role 1 */}
            <Typography variant="body2" sx={{ mb: 1, fontWeight: "medium" }}>
              Required Role 1
            </Typography>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center", mb: 2 }}>
              <TextField
                size="small"
                value={involvement.requiredRole1?.lh_object_uid || ""}
                placeholder="UID"
                sx={{ width: "100px" }}
                disabled
              />
              <TextField
                size="small"
                value={involvement.requiredRole1?.lh_object_name || ""}
                placeholder="Select role"
                sx={{ flexGrow: 1 }}
                disabled
              />
              <IconButton
                onClick={() => {
                  const fieldPath = `involvements.${index}.requiredRole1`;
                  handleOpen(fieldPath, setFieldValue, 160170);
                }}
                sx={{
                  border: 1,
                  borderColor: "divider",
                  "&:hover": { borderColor: "primary.main" },
                }}
              >
                <SearchIcon />
              </IconButton>
            </Box>

            {/* Required Role 2 */}
            <Typography variant="body2" sx={{ mb: 1, fontWeight: "medium" }}>
              Required Role 2
            </Typography>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                value={involvement.requiredRole2?.lh_object_uid || ""}
                placeholder="UID"
                sx={{ width: "100px" }}
                disabled
              />
              <TextField
                size="small"
                value={involvement.requiredRole2?.lh_object_name || ""}
                placeholder="Select role"
                sx={{ flexGrow: 1 }}
                disabled
              />
              <IconButton
                onClick={() => {
                  const fieldPath = `involvements.${index}.requiredRole2`;
                  handleOpen(fieldPath, setFieldValue, 160170);
                }}
                sx={{
                  border: 1,
                  borderColor: "divider",
                  "&:hover": { borderColor: "primary.main" },
                }}
              >
                <SearchIcon />
              </IconButton>
            </Box>
          </Grid>
        </Grid>
      </Paper>
    );
  };

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
        Occurrence Definition Model
      </Typography>
      <Typography variant="body1" color="text.secondary" paragraph>
        Define complex occurrence models with multiple involvements, role
        requirements, and contextual relationships.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 3, fontStyle: "italic", color: "primary.main" }}
      >
        Using Clarity2 Pipeline with advanced occurrence fact generation and
        real-time preview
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
                <Stack spacing={2}>
                  {/* Core Definition Section */}
                  <Paper sx={{ p: 3 }}>
                    <Typography
                      variant="h6"
                      gutterBottom
                      sx={{ display: "flex", alignItems: "center", gap: 1 }}
                    >
                      <EventIcon />
                      Core Occurrence Definition
                    </Typography>

                    <Grid container spacing={2}>
                      <Grid item xs={12} sm={6}>
                        <TextField
                          label="Occurrence Name"
                          value={values.name}
                          onChange={(e) => {
                            setFieldValue("name", e.target.value);
                            setTimeout(
                              () =>
                                handlePreviewUpdate({
                                  ...values,
                                  name: e.target.value,
                                }),
                              300
                            );
                          }}
                          error={touched.name && !!errors.name}
                          helperText={touched.name && errors.name}
                          fullWidth
                          required
                        />
                      </Grid>

                      <Grid item xs={12} sm={6}>
                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <TextField
                            value={values.supertype?.lh_object_uid || 193671}
                            size="small"
                            placeholder="UID"
                            sx={{ width: "100px" }}
                            disabled
                          />
                          <TextField
                            value={
                              values.supertype?.lh_object_name || "occurrence"
                            }
                            placeholder="Occurrence Supertype"
                            sx={{ flexGrow: 1 }}
                            disabled
                          />
                          <IconButton
                            onClick={() =>
                              handleOpen("supertype", setFieldValue, 193671)
                            }
                            sx={{
                              border: 1,
                              borderColor: "divider",
                              "&:hover": { borderColor: "primary.main" },
                            }}
                          >
                            <SearchIcon />
                          </IconButton>
                        </Box>
                      </Grid>

                      <Grid item xs={12}>
                        <DefinitionField
                          name="definitions[0]"
                          fieldName="definitions[0]"
                          setFieldValue={(field, value) => {
                            // Convert single definition to array for schema compatibility
                            setFieldValue("definitions", [value]);
                          }}
                          small={false}
                          onUpdate={() => handlePreviewUpdate(values)}
                        />
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Involvements Section */}
                  <Accordion defaultExpanded>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Involvements</Typography>
                      <Typography
                        variant="caption"
                        sx={{ ml: 2, color: "text.secondary" }}
                      >
                        Define the ways entities participate in this occurrence
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 3 }}
                      >
                        Each involvement defines how entities can participate in
                        this occurrence, including the required roles and the
                        nature of the participation.
                      </Typography>

                      <FieldArray name="involvements">
                        {({ push, remove }) => (
                          <Box>
                            <Stack spacing={2} sx={{ mb: 3 }}>
                              {values.involvements.map(
                                (involvement: any, index: number) =>
                                  renderInvolvementField(
                                    involvement,
                                    index,
                                    values,
                                    setFieldValue,
                                    remove
                                  )
                              )}
                            </Stack>

                            <Button
                              startIcon={<AddIcon />}
                              onClick={() => push(createEmptyInvolvement())}
                              variant="outlined"
                              size="large"
                            >
                              Add Involvement
                            </Button>
                          </Box>
                        )}
                      </FieldArray>
                    </AccordionDetails>
                  </Accordion>

                  {/* Optional Context Sections */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Context</Typography>
                      <Typography
                        variant="caption"
                        sx={{ ml: 2, color: "text.secondary" }}
                      >
                        Optional temporal and location context
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Grid container spacing={3}>
                        {/* Temporal Context */}
                        <Grid item xs={12} md={6}>
                          <Typography
                            variant="subtitle2"
                            gutterBottom
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <EventIcon fontSize="small" />
                            Temporal Context
                          </Typography>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            When does this occurrence happen?
                          </Typography>

                          <Box
                            sx={{
                              display: "flex",
                              gap: 1,
                              alignItems: "center",
                            }}
                          >
                            <TextField
                              size="small"
                              value={
                                values.temporalContext?.lh_object_uid || ""
                              }
                              placeholder="UID"
                              sx={{ width: "100px" }}
                              disabled
                            />
                            <TextField
                              size="small"
                              value={
                                values.temporalContext?.lh_object_name || ""
                              }
                              placeholder="Select temporal entity"
                              sx={{ flexGrow: 1 }}
                              disabled
                            />
                            <IconButton
                              onClick={() =>
                                handleOpen("temporalContext", setFieldValue)
                              }
                              sx={{
                                border: 1,
                                borderColor: "divider",
                                "&:hover": { borderColor: "primary.main" },
                              }}
                            >
                              <SearchIcon />
                            </IconButton>
                          </Box>
                        </Grid>

                        {/* Location Context */}
                        <Grid item xs={12} md={6}>
                          <Typography
                            variant="subtitle2"
                            gutterBottom
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <PlaceIcon fontSize="small" />
                            Location Context
                          </Typography>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Where does this occurrence take place?
                          </Typography>

                          <Box
                            sx={{
                              display: "flex",
                              gap: 1,
                              alignItems: "center",
                            }}
                          >
                            <TextField
                              size="small"
                              value={
                                values.locationContext?.lh_object_uid || ""
                              }
                              placeholder="UID"
                              sx={{ width: "100px" }}
                              disabled
                            />
                            <TextField
                              size="small"
                              value={
                                values.locationContext?.lh_object_name || ""
                              }
                              placeholder="Select location entity"
                              sx={{ flexGrow: 1 }}
                              disabled
                            />
                            <IconButton
                              onClick={() =>
                                handleOpen("locationContext", setFieldValue)
                              }
                              sx={{
                                border: 1,
                                borderColor: "divider",
                                "&:hover": { borderColor: "primary.main" },
                              }}
                            >
                              <SearchIcon />
                            </IconButton>
                          </Box>
                        </Grid>
                      </Grid>
                    </AccordionDetails>
                  </Accordion>

                  {/* Submit Section */}
                  <Paper sx={{ p: 3 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={
                        isSubmitting ||
                        !values.name ||
                        !values.definition ||
                        values.involvements.length === 0
                      }
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} />
                        ) : (
                          <AutoAwesomeIcon />
                        )
                      }
                      sx={{ mb: 2 }}
                    >
                      {isSubmitting
                        ? "Creating Occurrence..."
                        : "Create Occurrence"}
                    </Button>

                    <Typography
                      variant="caption"
                      display="block"
                      sx={{ color: "primary.main", mb: 2 }}
                    >
                      Using Clarity2 Pipeline - Complex occurrence fact
                      generation with {previewFacts.length} facts
                    </Typography>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        Occurrence created successfully! Involvements and role
                        requirements established.
                      </Alert>
                    )}

                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {submitError ||
                          "Failed to create occurrence. Please try again."}
                      </Alert>
                    )}

                    {previewError && (
                      <Alert severity="warning" sx={{ mb: 2 }}>
                        Preview generation failed: {previewError}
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
              Fact Preview (Real-time via Clarity2)
            </Typography>
            <Typography
              variant="caption"
              color="text.secondary"
              display="block"
              sx={{ mb: 2 }}
            >
              {isPreviewLoading
                ? "Generating preview..."
                : `${previewFacts.length} facts will be generated`}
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

export default CreateOccurrenceV2;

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
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Switch,
  FormControlLabel,
  Divider,
  Stack,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  AutoAwesome as AutoAwesomeIcon,
  Search as SearchIcon,
  AccountTree as AccountTreeIcon,
} from "@mui/icons-material";
import Table from "../ui/Table";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { z } from "zod";
import { KindOfRelation, KindOfRelationSchema } from "@relica/types";
import { useZodValidation } from "../../../hooks/useZodValidation";
import DefinitionField from "../ui/DefinitionField";

/**
 * CreateRelationV2 - Complex relation definition using Clarity2 pipeline
 * Part of Phase 4 complex model migrations
 *
 * Handles the most complex relation patterns including:
 * - Conceptual vs Realized relation definitions
 * - Dynamic role management (role-1, role-2)
 * - Role player assignments with validation
 * - New role creation vs existing role selection
 * - Realization mappings between conceptual and realized relations
 */

interface CreateRelationV2Props {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const CreateRelationV2: React.FC<CreateRelationV2Props> = (props) => {
  const { handleOpen, handleClose, collection } = props;

  // Validation schema for relations using imported schema
  const relationValidationSchema = KindOfRelationSchema
    ? KindOfRelationSchema.pick({
        name: true,
      }).extend({
        name: z.string().min(1, "Relation name is required"),
        definition: z.string().optional(),
      })
    : z.object({
        name: z.string().min(1, "Relation name is required"),
        definition: z.string().optional(),
      });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: relationValidationSchema,
    mode: "onChange",
    debounceMs: 300,
  });

  const {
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
    definition: "",
    supertype: {
      lh_object_uid: 2850, // Default relation supertype
      lh_object_name: "relation",
    },
    isRealized: false, // Toggle between conceptual and realized

    // Realized relation fields
    realizedRequiredRole1: null,
    realizedRequiredRole1Source: "", // "new" or "existing"
    realizedRequiredRole1Name: "",
    realizedRequiredRole1Definition: "",
    realizedRequiredRole1Supertype: {
      lh_object_uid: 160170, // Default role supertype
      lh_object_name: "role",
    },
    realizedRequiredRole1RolePlayer: null,

    realizedRequiredRole2: null,
    realizedRequiredRole2Source: "", // "new" or "existing"
    realizedRequiredRole2Name: "",
    realizedRequiredRole2Definition: "",
    realizedRequiredRole2Supertype: {
      lh_object_uid: 160170, // Default role supertype
      lh_object_name: "role",
    },
    realizedRequiredRole2RolePlayer: null,

    // Conceptual relation fields
    conceptualRequiredRole1: null,
    conceptualRequiredRole1Source: "", // "new" or "existing"
    conceptualRequiredRole1Name: "",
    conceptualRequiredRole1Definition: "",
    conceptualRequiredRole1Supertype: {
      lh_object_uid: 160170, // Default role supertype
      lh_object_name: "role",
    },
    conceptualRequiredRole1RolePlayer: null,

    conceptualRequiredRole2: null,
    conceptualRequiredRole2Source: "", // "new" or "existing"
    conceptualRequiredRole2Name: "",
    conceptualRequiredRole2Definition: "",
    conceptualRequiredRole2Supertype: {
      lh_object_uid: 160170, // Default role supertype
      lh_object_name: "role",
    },
    conceptualRequiredRole2RolePlayer: null,

    // Realization mapping
    conceptualRelation: null,

    collection: collection,
  };

  const [previewFacts, setPreviewFacts] = useState([]);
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
      const facts = await generatePreview(values);
      setPreviewFacts(facts);
    } catch (error) {
      console.error("Preview generation failed:", error);
      setPreviewFacts([]);
    }
  };

  const renderRoleField = (
    rolePrefix: string,
    roleIndex: 1 | 2,
    values: any,
    setFieldValue: any
  ) => {
    const sourceField = `${rolePrefix}RequiredRole${roleIndex}Source`;
    const nameField = `${rolePrefix}RequiredRole${roleIndex}Name`;
    const definitionField = `${rolePrefix}RequiredRole${roleIndex}Definition`;
    const supertypeField = `${rolePrefix}RequiredRole${roleIndex}Supertype`;
    const existingField = `${rolePrefix}RequiredRole${roleIndex}`;
    const rolePlayerField = `${rolePrefix}RequiredRole${roleIndex}RolePlayer`;

    return (
      <Paper
        key={`${rolePrefix}-role-${roleIndex}`}
        sx={{ p: 2, border: 1, borderColor: "divider" }}
      >
        <Typography variant="subtitle2" gutterBottom>
          Required Role {roleIndex}
        </Typography>

        <Box sx={{ mb: 2 }}>
          <FormControl fullWidth size="small">
            <InputLabel>Role Source</InputLabel>
            <Select
              value={values[sourceField] || ""}
              label="Role Source"
              onChange={(e) => {
                setFieldValue(sourceField, e.target.value);
                // Clear other fields when switching source
                if (e.target.value === "new") {
                  setFieldValue(existingField, null);
                } else if (e.target.value === "existing") {
                  setFieldValue(nameField, "");
                  setFieldValue(definitionField, "");
                }
                handlePreviewUpdate({
                  ...values,
                  [sourceField]: e.target.value,
                });
              }}
            >
              <MenuItem value="">
                <em>Select role source...</em>
              </MenuItem>
              <MenuItem value="new">Create New Role</MenuItem>
              <MenuItem value="existing">Use Existing Role</MenuItem>
            </Select>
          </FormControl>
        </Box>

        {values[sourceField] === "existing" && (
          <Box sx={{ display: "flex", gap: 1, alignItems: "center", mb: 2 }}>
            <TextField
              size="small"
              value={values[existingField]?.lh_object_uid || ""}
              placeholder="UID"
              sx={{ width: "100px" }}
              disabled
            />
            <TextField
              size="small"
              value={values[existingField]?.lh_object_name || ""}
              placeholder="Select existing role"
              sx={{ flexGrow: 1 }}
              disabled
            />
            <IconButton
              onClick={() => handleOpen(existingField, setFieldValue, 160170)}
              sx={{
                border: 1,
                borderColor: "divider",
                "&:hover": { borderColor: "primary.main" },
              }}
            >
              <SearchIcon />
            </IconButton>
          </Box>
        )}

        {values[sourceField] === "new" && (
          <Box>
            <TextField
              size="small"
              label="Role Name"
              value={values[nameField] || ""}
              onChange={(e) => {
                setFieldValue(nameField, e.target.value);
                setTimeout(
                  () =>
                    handlePreviewUpdate({
                      ...values,
                      [nameField]: e.target.value,
                    }),
                  300
                );
              }}
              fullWidth
              sx={{ mb: 2 }}
            />

            <TextField
              size="small"
              label="Role Definition"
              value={values[definitionField] || ""}
              onChange={(e) => {
                setFieldValue(definitionField, e.target.value);
                setTimeout(
                  () =>
                    handlePreviewUpdate({
                      ...values,
                      [definitionField]: e.target.value,
                    }),
                  300
                );
              }}
              multiline
              rows={2}
              fullWidth
              sx={{ mb: 2 }}
            />

            <Box sx={{ display: "flex", gap: 1, alignItems: "center", mb: 2 }}>
              <TextField
                size="small"
                value={values[supertypeField]?.lh_object_uid || 160170}
                placeholder="UID"
                sx={{ width: "100px" }}
                disabled
              />
              <TextField
                size="small"
                value={values[supertypeField]?.lh_object_name || "role"}
                placeholder="Role Supertype"
                sx={{ flexGrow: 1 }}
                disabled
              />
              <IconButton
                onClick={() =>
                  handleOpen(supertypeField, setFieldValue, 160170)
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
          </Box>
        )}

        {/* Role Player Assignment */}
        <Divider sx={{ my: 2 }} />
        <Typography
          variant="caption"
          color="text.secondary"
          gutterBottom
          display="block"
        >
          Optional Role Player Assignment
        </Typography>
        <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
          <TextField
            size="small"
            value={values[rolePlayerField]?.lh_object_uid || ""}
            placeholder="UID"
            sx={{ width: "100px" }}
            disabled
          />
          <TextField
            size="small"
            value={values[rolePlayerField]?.lh_object_name || ""}
            placeholder="Optional role player"
            sx={{ flexGrow: 1 }}
            disabled
          />
          <IconButton
            onClick={() => handleOpen(rolePlayerField, setFieldValue, 730044)}
            sx={{
              border: 1,
              borderColor: "divider",
              "&:hover": { borderColor: "primary.main" },
            }}
          >
            <SearchIcon />
          </IconButton>
        </Box>
      </Paper>
    );
  };

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
        Relation Definition Model
      </Typography>
      <Typography variant="body1" color="text.secondary" paragraph>
        Define complex relation models with role requirements,
        conceptual/realized patterns, and role player assignments.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 3, fontStyle: "italic", color: "primary.main" }}
      >
        Using Clarity2 Pipeline with advanced relation fact generation and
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
                      <AccountTreeIcon />
                      Core Relation Definition
                    </Typography>

                    <Grid container spacing={2}>
                      <Grid item xs={12} sm={6}>
                        <Field name="name">
                          {({ field, meta }: any) => (
                            <TextField
                              {...field}
                              label="Relation Name"
                              onChange={(e) => {
                                field.onChange(e);
                                setTimeout(
                                  () =>
                                    handlePreviewUpdate({
                                      ...values,
                                      name: e.target.value,
                                    }),
                                  300
                                );
                              }}
                              fullWidth
                              required
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error}
                            />
                          )}
                        </Field>
                      </Grid>

                      <Grid item xs={12} sm={6}>
                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <TextField
                            value={values.supertype?.lh_object_uid || 2850}
                            size="small"
                            placeholder="UID"
                            sx={{ width: "100px" }}
                            disabled
                          />
                          <TextField
                            value={
                              values.supertype?.lh_object_name || "relation"
                            }
                            placeholder="Relation Supertype"
                            sx={{ flexGrow: 1 }}
                            disabled
                          />
                          <IconButton
                            onClick={() =>
                              handleOpen("supertype", setFieldValue, 2850)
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
                          name="definition"
                          fieldName="definition"
                          setFieldValue={setFieldValue}
                          small={false}
                          onUpdate={() => handlePreviewUpdate(values)}
                        />
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Relation Type Toggle */}
                  <Paper sx={{ p: 3 }}>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={values.isRealized}
                          onChange={(e) => {
                            setFieldValue("isRealized", e.target.checked);
                            handlePreviewUpdate({
                              ...values,
                              isRealized: e.target.checked,
                            });
                          }}
                        />
                      }
                      label={
                        <Box>
                          <Typography variant="body1">
                            {values.isRealized
                              ? "Realized Relation"
                              : "Conceptual Relation"}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {values.isRealized
                              ? "A specific instance or implementation of a conceptual relation"
                              : "An abstract type of relationship that can be realized"}
                          </Typography>
                        </Box>
                      }
                    />
                  </Paper>

                  {/* Role Requirements Section */}
                  <Accordion defaultExpanded>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Role Requirements</Typography>
                      <Typography
                        variant="caption"
                        sx={{ ml: 2, color: "text.secondary" }}
                      >
                        {values.isRealized ? "Realized" : "Conceptual"} relation
                        roles
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 3 }}
                      >
                        Define the required roles for this{" "}
                        {values.isRealized ? "realized" : "conceptual"}{" "}
                        relation. Each role can be either a new role definition
                        or a reference to an existing role.
                      </Typography>

                      <Grid container spacing={2}>
                        <Grid item xs={12} md={6}>
                          {renderRoleField(
                            values.isRealized ? "realized" : "conceptual",
                            1,
                            values,
                            setFieldValue
                          )}
                        </Grid>
                        <Grid item xs={12} md={6}>
                          {renderRoleField(
                            values.isRealized ? "realized" : "conceptual",
                            2,
                            values,
                            setFieldValue
                          )}
                        </Grid>
                      </Grid>
                    </AccordionDetails>
                  </Accordion>

                  {/* Realization Mapping (for realized relations) */}
                  {values.isRealized && (
                    <Accordion>
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Typography variant="h6">
                          Realization Mapping
                        </Typography>
                      </AccordionSummary>
                      <AccordionDetails>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 2 }}
                        >
                          Link this realized relation to its conceptual
                          counterpart.
                        </Typography>

                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <TextField
                            size="small"
                            value={
                              values.conceptualRelation?.lh_object_uid || ""
                            }
                            placeholder="UID"
                            sx={{ width: "100px" }}
                            disabled
                          />
                          <TextField
                            size="small"
                            value={
                              values.conceptualRelation?.lh_object_name || ""
                            }
                            placeholder="Select conceptual relation"
                            sx={{ flexGrow: 1 }}
                            disabled
                          />
                          <IconButton
                            onClick={() =>
                              handleOpen(
                                "conceptualRelation",
                                setFieldValue,
                                2850
                              )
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
                      </AccordionDetails>
                    </Accordion>
                  )}

                  {/* Submit Section */}
                  <Paper sx={{ p: 3 }}>
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      disabled={
                        isSubmitting || !values.name || !values.definition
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
                        ? `Creating ${
                            values.isRealized ? "Realized" : "Conceptual"
                          } Relation...`
                        : `Create ${
                            values.isRealized ? "Realized" : "Conceptual"
                          } Relation`}
                    </Button>

                    <Typography
                      variant="caption"
                      display="block"
                      sx={{ color: "primary.main", mb: 2 }}
                    >
                      Using Clarity2 Pipeline - Complex relation fact generation
                      with {previewFacts.length} facts
                    </Typography>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        {values.isRealized ? "Realized" : "Conceptual"} relation
                        created successfully! Role requirements and
                        relationships established.
                      </Alert>
                    )}

                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {submitError ||
                          "Failed to create relation. Please try again."}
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

export default CreateRelationV2;

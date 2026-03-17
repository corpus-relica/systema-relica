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
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { IndividualRelationSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import {
  EntitySelector,
  AlternativeNamesSection,
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";

/**
 * Form for creating Individual Relation instances
 * Represents specific relationships between entities
 */

interface RolePlayer {
  role_uid: number | null;
  role_name: string;
  player_uid: number | null;
  player_name: string;
}

interface IndividualRelationFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualRelationForm: React.FC<IndividualRelationFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const validationSchema = IndividualRelationSchema.pick({
    name: true,
    nature: true,
    category: true,
  }).extend({
    name: z.string().min(1, "Name is required"),
    classifiers: z.array(z.number()).min(1, "At least one classifier (kind of relation) is required"),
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
  } = useClarity2Modelling("individual-relation");

  const initialValues = {
    uid: 1,
    name: "",
    nature: "individual" as const,
    category: "relation" as const,
    
    // Classification (what kind of relation is this?)
    classifiers: [],
    classifierNames: [],
    
    // Role players
    role_players: [
      { role_uid: null, role_name: "", player_uid: null, player_name: "" },
      { role_uid: null, role_name: "", player_uid: null, player_name: "" },
    ] as RolePlayer[],
    
    // Context
    realized_from: null,
    realized_from_name: "",
    temporal_context: null,
    temporal_context_name: "",
    spatial_context: null,
    spatial_context_name: "",
    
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

  const handleAddRolePlayer = (values: any, setFieldValue: any) => {
    setFieldValue("role_players", [
      ...values.role_players,
      { role_uid: null, role_name: "", player_uid: null, player_name: "" },
    ]);
  };

  const handleRemoveRolePlayer = (values: any, setFieldValue: any, index: number) => {
    if (values.role_players.length > 2) {
      const newRolePlayers = values.role_players.filter((_: any, i: number) => i !== index);
      setFieldValue("role_players", newRolePlayers);
      handlePreviewUpdate({ ...values, role_players: newRolePlayers });
    }
  };

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
        Create Individual Relation
      </Typography>
      <Typography variant="body1" color="text.secondary" paragraph>
        Create a specific relation instance connecting entities through roles.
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
                              label="Name/Identifier"
                              fullWidth
                              required
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error || "e.g., 'John owns Car-123', 'Company-A supplies Part-B'"}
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
                          label="Kind of Relation"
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
                          }, 790256)}
                          required
                          helperText="What kind of relation is this? (e.g., 'ownership', 'composition', 'marriage')"
                        />
                      </Grid>
                    </Grid>
                  </Paper>

                  {/* Role Players */}
                  <Accordion defaultExpanded>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Role Players</Typography>
                      <Typography variant="caption" sx={{ ml: 2, color: "text.secondary" }}>
                        Entities playing specific roles in this relation
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Stack spacing={3}>
                        {values.role_players.map((rolePlayer: RolePlayer, index: number) => (
                          <Paper key={index} sx={{ p: 2, bgcolor: "grey.50" }}>
                            <Grid container spacing={2} alignItems="center">
                              <Grid item xs={12}>
                                <Typography variant="subtitle2" gutterBottom>
                                  Role Player {index + 1}
                                </Typography>
                              </Grid>
                              <Grid item xs={12} md={5}>
                                <EntitySelector
                                  uid={rolePlayer.role_uid}
                                  name={rolePlayer.role_name}
                                  label="Role"
                                  onSearch={() => handleOpen(`role_${index}`, (key: string, result: any) => {
                                    if (result && result.lh_object_uid && result.lh_object_name) {
                                      const newRolePlayers = [...values.role_players];
                                      newRolePlayers[index] = {
                                        ...newRolePlayers[index],
                                        role_uid: result.lh_object_uid,
                                        role_name: result.lh_object_name,
                                      };
                                      setFieldValue("role_players", newRolePlayers);
                                      handlePreviewUpdate({ ...values, role_players: newRolePlayers });
                                    }
                                  }, 160170)}
                                  helperText="e.g., 'owner', 'parent', 'supplier'"
                                />
                              </Grid>
                              <Grid item xs={12} md={5}>
                                <EntitySelector
                                  uid={rolePlayer.player_uid}
                                  name={rolePlayer.player_name}
                                  label="Player"
                                  onSearch={() => handleOpen(`player_${index}`, (key: string, result: any) => {
                                    if (result && result.lh_object_uid && result.lh_object_name) {
                                      const newRolePlayers = [...values.role_players];
                                      newRolePlayers[index] = {
                                        ...newRolePlayers[index],
                                        player_uid: result.lh_object_uid,
                                        player_name: result.lh_object_name,
                                      };
                                      setFieldValue("role_players", newRolePlayers);
                                      handlePreviewUpdate({ ...values, role_players: newRolePlayers });
                                    }
                                  }, 730044)}
                                  helperText="The entity playing this role"
                                />
                              </Grid>
                              <Grid item xs={12} md={2}>
                                {values.role_players.length > 2 && (
                                  <Button
                                    variant="outlined"
                                    color="error"
                                    size="small"
                                    onClick={() => handleRemoveRolePlayer(values, setFieldValue, index)}
                                  >
                                    Remove
                                  </Button>
                                )}
                              </Grid>
                            </Grid>
                          </Paper>
                        ))}
                        
                        <Button
                          variant="outlined"
                          onClick={() => handleAddRolePlayer(values, setFieldValue)}
                          sx={{ alignSelf: "flex-start" }}
                        >
                          Add Role Player
                        </Button>
                        
                        <Alert severity="info">
                          <Typography variant="body2">
                            <strong>Example:</strong> In an "ownership" relation:
                            <br />• Role: "owner" → Player: "John Smith"
                            <br />• Role: "owned item" → Player: "Car XYZ-123"
                          </Typography>
                        </Alert>
                      </Stack>
                    </AccordionDetails>
                  </Accordion>

                  {/* Context Information */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Context Information</Typography>
                      <Typography variant="caption" sx={{ ml: 2, color: "text.secondary" }}>
                        Optional temporal and spatial context
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Grid container spacing={2}>
                        <Grid item xs={12}>
                          <EntitySelector
                            uid={values.temporal_context}
                            name={values.temporal_context_name}
                            label="Temporal Context"
                            onSearch={() => handleOpen("temporal", (key: string, result: any) => {
                              if (result && result.lh_object_uid && result.lh_object_name) {
                                setFieldValue("temporal_context", result.lh_object_uid);
                                setFieldValue("temporal_context_name", result.lh_object_name);
                                handlePreviewUpdate({
                                  ...values,
                                  temporal_context: result.lh_object_uid,
                                  temporal_context_name: result.lh_object_name,
                                });
                              }
                            })}
                            helperText="When this relation exists/existed (e.g., time period, date)"
                          />
                        </Grid>
                        
                        <Grid item xs={12}>
                          <EntitySelector
                            uid={values.spatial_context}
                            name={values.spatial_context_name}
                            label="Spatial Context"
                            onSearch={() => handleOpen("spatial", (key: string, result: any) => {
                              if (result && result.lh_object_uid && result.lh_object_name) {
                                setFieldValue("spatial_context", result.lh_object_uid);
                                setFieldValue("spatial_context_name", result.lh_object_name);
                                handlePreviewUpdate({
                                  ...values,
                                  spatial_context: result.lh_object_uid,
                                  spatial_context_name: result.lh_object_name,
                                });
                              }
                            })}
                            helperText="Where this relation exists/existed (e.g., location, region)"
                          />
                        </Grid>
                        
                        <Grid item xs={12}>
                          <EntitySelector
                            uid={values.realized_from}
                            name={values.realized_from_name}
                            label="Realized From"
                            onSearch={() => handleOpen("realized", (key: string, result: any) => {
                              if (result && result.lh_object_uid && result.lh_object_name) {
                                setFieldValue("realized_from", result.lh_object_uid);
                                setFieldValue("realized_from_name", result.lh_object_name);
                                handlePreviewUpdate({
                                  ...values,
                                  realized_from: result.lh_object_uid,
                                  realized_from_name: result.lh_object_name,
                                });
                              }
                            })}
                            helperText="Optional: The occurrence this relation is realized from"
                          />
                        </Grid>
                      </Grid>
                    </AccordionDetails>
                  </Accordion>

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
                      {isSubmitting ? "Creating Individual Relation..." : "Create Individual Relation"}
                    </Button>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        Individual relation created successfully!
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

export default IndividualRelationForm;
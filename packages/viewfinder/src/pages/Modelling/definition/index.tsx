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
  Chip,
  Stack,
} from "@mui/material";
import {
  ExpandMore as ExpandMoreIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  AutoAwesome as AutoAwesomeIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import Table from "../ui/Table";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import KGEntityField from "../ui/KGEntityField";
import DefinitionField from "../ui/DefinitionField";
import { z } from "zod";
import {
  KindOfPhysicalObject,
  KindOfPhysicalObjectSchema,
} from "@relica/types";
import { useZodValidation } from "../../../hooks/useZodValidation";

/**
 * PhysicalObject - Complex physical object definition using Clarity2 pipeline
 * Part of Phase 4 complex model migrations
 *
 * Handles the most complex fact generation patterns including:
 * - Core definition facts (1146: specialization)
 * - Alternative names (synonyms, abbreviations, codes)
 * - Intrinsic aspects with complex nested relationships
 * - Composition relationships
 * - Intended functions
 */

interface PhysicalObjectProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const PhysicalObject: React.FC<PhysicalObjectProps> = (props) => {
  const { handleOpen, handleClose, collection } = props;

  // Validation schema for physical objects using imported schema
  const physicalObjectValidationSchema = KindOfPhysicalObjectSchema
    ? KindOfPhysicalObjectSchema.pick({
        name: true,
      }).extend({
        name: z.string().min(1, "Physical object name is required"),
        definition: z.string().optional(),
      })
    : z.object({
        name: z.string().min(1, "Physical object name is required"),
        definition: z.string().optional(),
      });

  const { validate: validateForm, getFormikErrors } = useZodValidation({
    schema: physicalObjectValidationSchema,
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
  } = useClarity2Modelling("kind-of-physical-object");

  // Old initialValues - commented out for reference
  // const initialValues = {
  //   uid: 1,
  //   languageUid: 910036,
  //   language: "English",
  //   languageCommunityUid: 6628,
  //   languageCommunity: "Relica",
  //   name: "",
  //   synonyms: [],
  //   abbreviations: [],
  //   codes: [],
  //   supertype: {
  //     lh_object_uid: 730044,
  //     lh_object_name: "physical object",
  //   },
  //   intrinsicAspects: [],
  //   func: {
  //     lh_object_uid: null,
  //     lh_object_name: "",
  //   },
  //   definition: "",
  //   part: {
  //     lh_object_uid: null,
  //     lh_object_name: "",
  //   },
  //   collection: collection,
  // };

  // New initialValues conforming to KindOfPhysicalObjectSchema
  const initialValues = {
    // Base entity fields from KindOfEntitySchema
    uid: 1,
    name: "", // Maps to name in the form
    nature: "kind" as const,
    category: "physical-object" as const,
    definitions: [], // Array of definition strings
    supertypes: [730044], // Array of UIDs, defaulting to physical object

    // KindOfPhysicalObject specific fields
    definitive_kinds_of_aspects: [],
    possible_kinds_of_aspects: [],
    required_kinds_of_aspects: [],

    definitive_kinds_of_involvements: [],
    possible_kinds_of_involvements: [],
    required_kinds_of_involvements: [],

    definitive_kinds_of_roles: [],
    possible_kinds_of_roles: [],
    required_kinds_of_roles: [],

    // Form-specific fields that don't map directly to schema
    // name: "",  // UI field that maps to 'name'
    languageUid: 910036,
    language: "English",
    languageCommunityUid: 6628,
    languageCommunity: "Relica",
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],
    // supertype: {
    //   lh_object_uid: 730044,
    //   lh_object_name: "physical object",
    // },
    intrinsicAspects: [], // UI field that might map to definitive_kinds_of_aspects
    func: {
      lh_object_uid: null,
      lh_object_name: "",
    },
    // definition: "",  // UI field that maps to definitions[0]
    part: {
      lh_object_uid: null,
      lh_object_name: "",
    },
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

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
        Physical Object Definition Model
      </Typography>
      <Typography variant="body1" color="text.secondary" paragraph>
        Define comprehensive physical object models with complex semantic
        relationships, intrinsic aspects, and composition patterns.
      </Typography>
      <Typography
        variant="caption"
        display="block"
        sx={{ mb: 3, fontStyle: "italic", color: "primary.main" }}
      >
        Using Clarity2 Pipeline with advanced fact generation and real-time
        preview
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
                    <Typography variant="h6" gutterBottom>
                      Core Definition
                    </Typography>

                    <Grid container spacing={2}>
                      <Grid item xs={12} sm={6}>
                        <Field name="name">
                          {({ field, meta }: any) => (
                            <TextField
                              {...field}
                              label="Name"
                              fullWidth
                              required
                              error={meta.touched && !!meta.error}
                              helperText={meta.touched && meta.error}
                              onChange={(e) => {
                                field.onChange(e);
                                // Trigger preview update on change
                                setTimeout(
                                  () =>
                                    handlePreviewUpdate({
                                      ...values,
                                      name: e.target.value,
                                    }),
                                  300
                                );
                              }}
                            />
                          )}
                        </Field>
                      </Grid>

                      <Grid item xs={12} sm={6}>
                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <TextField
                            value={values.supertype?.lh_object_uid || 730044}
                            size="small"
                            placeholder="UID"
                            sx={{ width: "100px" }}
                            disabled
                          />
                          <TextField
                            value={values.supertype?.lh_object_name || ""}
                            placeholder="Supertype"
                            sx={{ flexGrow: 1 }}
                            disabled
                          />
                          <IconButton
                            onClick={() =>
                              handleOpen("supertype", setFieldValue, 730044)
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
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          display="block"
                          sx={{ mt: 1 }}
                        >
                          The supertype this object specializes
                        </Typography>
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

                  {/* Alternative Names Section */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Alternative Names</Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Grid container spacing={3}>
                        <Grid item xs={12} md={6} lg={3}>
                          <Typography variant="subtitle2" gutterBottom>
                            Synonyms
                          </Typography>
                          <FieldArray name="synonyms">
                            {({ push, remove }) => (
                              <Box>
                                <Stack spacing={1} sx={{ mb: 2 }}>
                                  {values.synonyms.map(
                                    (synonym: string, index: number) => (
                                      <Box
                                        key={index}
                                        sx={{
                                          display: "flex",
                                          gap: 1,
                                          alignItems: "center",
                                        }}
                                      >
                                        <TextField
                                          size="small"
                                          value={synonym}
                                          onChange={(e) => {
                                            const newSynonyms = [
                                              ...values.synonyms,
                                            ];
                                            newSynonyms[index] = e.target.value;
                                            setFieldValue(
                                              "synonyms",
                                              newSynonyms
                                            );
                                            handlePreviewUpdate({
                                              ...values,
                                              synonyms: newSynonyms,
                                            });
                                          }}
                                          placeholder="Enter synonym"
                                          sx={{ flexGrow: 1 }}
                                        />
                                        <IconButton
                                          size="small"
                                          onClick={() => remove(index)}
                                        >
                                          <DeleteIcon fontSize="small" />
                                        </IconButton>
                                      </Box>
                                    )
                                  )}
                                </Stack>
                                <Button
                                  size="small"
                                  startIcon={<AddIcon />}
                                  onClick={() => push("")}
                                  variant="outlined"
                                >
                                  Add Synonym
                                </Button>
                              </Box>
                            )}
                          </FieldArray>
                        </Grid>

                        <Grid item xs={12} md={6} lg={3}>
                          <Typography variant="subtitle2" gutterBottom>
                            Abbreviations
                          </Typography>
                          <FieldArray name="abbreviations">
                            {({ push, remove }) => (
                              <Box>
                                <Stack spacing={1} sx={{ mb: 2 }}>
                                  {values.abbreviations.map(
                                    (abbrev: string, index: number) => (
                                      <Box
                                        key={index}
                                        sx={{
                                          display: "flex",
                                          gap: 1,
                                          alignItems: "center",
                                        }}
                                      >
                                        <TextField
                                          size="small"
                                          value={abbrev}
                                          onChange={(e) => {
                                            const newAbbrevs = [
                                              ...values.abbreviations,
                                            ];
                                            newAbbrevs[index] = e.target.value;
                                            setFieldValue(
                                              "abbreviations",
                                              newAbbrevs
                                            );
                                            handlePreviewUpdate({
                                              ...values,
                                              abbreviations: newAbbrevs,
                                            });
                                          }}
                                          placeholder="Enter abbreviation"
                                          sx={{ flexGrow: 1 }}
                                        />
                                        <IconButton
                                          size="small"
                                          onClick={() => remove(index)}
                                        >
                                          <DeleteIcon fontSize="small" />
                                        </IconButton>
                                      </Box>
                                    )
                                  )}
                                </Stack>
                                <Button
                                  size="small"
                                  startIcon={<AddIcon />}
                                  onClick={() => push("")}
                                  variant="outlined"
                                >
                                  Add Abbreviation
                                </Button>
                              </Box>
                            )}
                          </FieldArray>
                        </Grid>

                        <Grid item xs={12} md={6} lg={3}>
                          <Typography variant="subtitle2" gutterBottom>
                            Codes
                          </Typography>
                          <FieldArray name="codes">
                            {({ push, remove }) => (
                              <Box>
                                <Stack spacing={1} sx={{ mb: 2 }}>
                                  {values.codes.map(
                                    (code: string, index: number) => (
                                      <Box
                                        key={index}
                                        sx={{
                                          display: "flex",
                                          gap: 1,
                                          alignItems: "center",
                                        }}
                                      >
                                        <TextField
                                          size="small"
                                          value={code}
                                          onChange={(e) => {
                                            const newCodes = [...values.codes];
                                            newCodes[index] = e.target.value;
                                            setFieldValue("codes", newCodes);
                                            handlePreviewUpdate({
                                              ...values,
                                              codes: newCodes,
                                            });
                                          }}
                                          placeholder="Enter code"
                                          sx={{ flexGrow: 1 }}
                                        />
                                        <IconButton
                                          size="small"
                                          onClick={() => remove(index)}
                                        >
                                          <DeleteIcon fontSize="small" />
                                        </IconButton>
                                      </Box>
                                    )
                                  )}
                                </Stack>
                                <Button
                                  size="small"
                                  startIcon={<AddIcon />}
                                  onClick={() => push("")}
                                  variant="outlined"
                                >
                                  Add Code
                                </Button>
                              </Box>
                            )}
                          </FieldArray>
                        </Grid>

                        <Grid item xs={12} md={6} lg={3}>
                          <Typography variant="subtitle2" gutterBottom>
                            Inverses
                          </Typography>
                          <FieldArray name="inverses">
                            {({ push, remove }) => (
                              <Box>
                                <Stack spacing={1} sx={{ mb: 2 }}>
                                  {values.inverses.map(
                                    (inverse: string, index: number) => (
                                      <Box
                                        key={index}
                                        sx={{
                                          display: "flex",
                                          gap: 1,
                                          alignItems: "center",
                                        }}
                                      >
                                        <TextField
                                          size="small"
                                          value={inverse}
                                          onChange={(e) => {
                                            const newInverses = [...values.inverses];
                                            newInverses[index] = e.target.value;
                                            setFieldValue("inverses", newInverses);
                                            handlePreviewUpdate({
                                              ...values,
                                              inverses: newInverses,
                                            });
                                          }}
                                          placeholder="Enter inverse term"
                                          sx={{ flexGrow: 1 }}
                                        />
                                        <IconButton
                                          size="small"
                                          onClick={() => remove(index)}
                                        >
                                          <DeleteIcon fontSize="small" />
                                        </IconButton>
                                      </Box>
                                    )
                                  )}
                                </Stack>
                                <Button
                                  size="small"
                                  startIcon={<AddIcon />}
                                  onClick={() => push("")}
                                  variant="outlined"
                                >
                                  Add Inverse
                                </Button>
                              </Box>
                            )}
                          </FieldArray>
                        </Grid>
                      </Grid>
                    </AccordionDetails>
                  </Accordion>

                  {/* Intrinsic Aspects Section */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Intrinsic Aspects</Typography>
                      <Typography
                        variant="caption"
                        sx={{ ml: 2, color: "text.secondary" }}
                      >
                        Complex nested relationships
                      </Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 2 }}
                      >
                        Define intrinsic aspects that are essential
                        characteristics of this physical object. This will
                        generate complex nested facts with qualifications and
                        conceptual links.
                      </Typography>
                      <FieldArray name="intrinsicAspects">
                        {({ push, remove }) => (
                          <Box>
                            <Stack spacing={2} sx={{ mb: 2 }}>
                              {values.intrinsicAspects.map(
                                (aspect: any, index: number) => (
                                  <Paper
                                    key={index}
                                    sx={{
                                      p: 2,
                                      border: 1,
                                      borderColor: "divider",
                                    }}
                                  >
                                    <Box
                                      sx={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        mb: 2,
                                      }}
                                    >
                                      <Typography variant="subtitle2">
                                        Aspect {index + 1}
                                      </Typography>
                                      <IconButton
                                        size="small"
                                        onClick={() => remove(index)}
                                      >
                                        <DeleteIcon />
                                      </IconButton>
                                    </Box>
                                    <Grid container spacing={2}>
                                      <Grid item xs={12}>
                                        <TextField
                                          size="small"
                                          label="Aspect Name"
                                          value={aspect.name || ""}
                                          onChange={(e) => {
                                            const newAspects = [
                                              ...values.intrinsicAspects,
                                            ];
                                            newAspects[index] = {
                                              ...aspect,
                                              name: e.target.value,
                                            };
                                            setFieldValue(
                                              "intrinsicAspects",
                                              newAspects
                                            );
                                          }}
                                          placeholder="Enter aspect name"
                                          fullWidth
                                        />
                                      </Grid>
                                      <Grid item xs={12}>
                                        <TextField
                                          size="small"
                                          label="Definition"
                                          value={aspect.definition || ""}
                                          onChange={(e) => {
                                            const newAspects = [
                                              ...values.intrinsicAspects,
                                            ];
                                            newAspects[index] = {
                                              ...aspect,
                                              definition: e.target.value,
                                            };
                                            setFieldValue(
                                              "intrinsicAspects",
                                              newAspects
                                            );
                                          }}
                                          placeholder="Define this aspect"
                                          multiline
                                          rows={2}
                                          fullWidth
                                        />
                                      </Grid>
                                    </Grid>
                                  </Paper>
                                )
                              )}
                            </Stack>
                            <Button
                              startIcon={<AddIcon />}
                              onClick={() =>
                                push({
                                  name: "",
                                  definition: "",
                                  supertypeIntrinsicAspect: {
                                    lh_object_uid: 790229,
                                    lh_object_name: "aspect",
                                  },
                                })
                              }
                              variant="outlined"
                            >
                              Add Intrinsic Aspect
                            </Button>
                          </Box>
                        )}
                      </FieldArray>
                    </AccordionDetails>
                  </Accordion>

                  {/* Composition Section */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Composition</Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 2 }}
                      >
                        Define what parts this physical object is composed of.
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <TextField
                          size="small"
                          value={values.part?.lh_object_uid || ""}
                          placeholder="UID"
                          sx={{ width: "100px" }}
                          disabled
                        />
                        <TextField
                          size="small"
                          value={values.part?.lh_object_name || ""}
                          placeholder="Part name"
                          sx={{ flexGrow: 1 }}
                          disabled
                        />
                        <IconButton
                          onClick={() =>
                            handleOpen("part", setFieldValue, 730000)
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

                  {/* Intended Function Section */}
                  <Accordion>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography variant="h6">Intended Function</Typography>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 2 }}
                      >
                        Define the intended function or purpose of this physical
                        object.
                      </Typography>
                      <Box
                        sx={{ display: "flex", gap: 1, alignItems: "center" }}
                      >
                        <TextField
                          size="small"
                          value={values.func?.lh_object_uid || ""}
                          placeholder="UID"
                          sx={{ width: "100px" }}
                          disabled
                        />
                        <TextField
                          size="small"
                          value={values.func?.lh_object_name || ""}
                          placeholder="Function name"
                          sx={{ flexGrow: 1 }}
                          disabled
                        />
                        <IconButton
                          onClick={() =>
                            handleOpen("func", setFieldValue, 730000)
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
                        ? "Creating Physical Object..."
                        : "Create Physical Object"}
                    </Button>

                    <Typography
                      variant="caption"
                      display="block"
                      sx={{ color: "primary.main", mb: 2 }}
                    >
                      Using Clarity2 Pipeline - Complex fact generation with{" "}
                      {previewFacts.length} facts
                    </Typography>

                    {submissionStatus === "success" && (
                      <Alert severity="success" sx={{ mb: 2 }}>
                        Physical object created successfully! Complex semantic
                        relationships established.
                      </Alert>
                    )}

                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error" sx={{ mb: 2 }}>
                        {submitError ||
                          "Failed to create physical object. Please try again."}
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

export default PhysicalObject;

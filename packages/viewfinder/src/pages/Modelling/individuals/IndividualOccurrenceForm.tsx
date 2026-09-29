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
  Tabs,
  Tab,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  useTheme,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  EventNote as EventNoteIcon,
  Place as PlaceIcon,
  Group as GroupIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
  Timeline as TimelineIcon,
  AccountTree as AccountTreeIcon,
  Link as LinkIcon,
  Schedule as ScheduleIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { IndividualOccurrenceSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import {
  EntitySelector,
  AlternativeNamesSection,
  MultiEntitySelector,
  TupleSelector,
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";

// Compact characteristic section component (reused from other forms)
const CharacteristicSection = ({
  icon: Icon,
  title,
  description,
  fieldName,
  fieldNameForNames,
  values,
  setFieldValue,
  handleOpen,
  handlePreviewUpdate,
  filterUid,
  compact = false,
}: any) => {
  const theme = useTheme();
  const items = values[fieldName] || [];
  const names = values[fieldNameForNames] || [];

  return (
    <Box
      sx={{
        p: compact ? 1.5 : 2,
        borderRadius: 1,
        bgcolor: "background.paper",
        border: "1px solid",
        borderColor: "divider",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 1 }}>
        <Icon fontSize="small" color="primary" />
        <Typography variant="subtitle2" fontWeight="medium">
          {title}
        </Typography>
        {items.length > 0 && (
          <Chip
            label={items.length}
            size="small"
            color="primary"
            variant="outlined"
            sx={{ ml: "auto", height: 20, fontSize: "0.75rem" }}
          />
        )}
      </Box>

      {!compact && description && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: "block", mb: 1 }}
        >
          {description}
        </Typography>
      )}

      <MultiEntitySelector
        items={items.map((uid: number, index: number) => ({
          uid,
          name: names[index] || `item-${uid}`,
        }))}
        fieldName={fieldName}
        label={title}
        setFieldValue={setFieldValue}
        onSearch={(index) =>
          handleOpen(
            `${fieldName}_${index}`,
            (key: string, result: any) => {
              if (result && result.lh_object_uid && result.lh_object_name) {
                const newItems = [...items];
                const newNames = [...names];
                newItems[index] = result.lh_object_uid;
                newNames[index] = result.lh_object_name;
                setFieldValue(fieldName, newItems);
                setFieldValue(fieldNameForNames, newNames);
                handlePreviewUpdate({
                  ...values,
                  [fieldName]: newItems,
                  [fieldNameForNames]: newNames,
                });
              }
            },
            filterUid
          )
        }
        onAdd={() => {
          setFieldValue(fieldName, [...items, 0]);
          setFieldValue(fieldNameForNames, [...names, ""]);
        }}
        onRemove={(index) => {
          const newItems = items.filter((_: any, i: number) => i !== index);
          const newNames = names.filter((_: any, i: number) => i !== index);
          setFieldValue(fieldName, newItems);
          setFieldValue(fieldNameForNames, newNames);
          handlePreviewUpdate({
            ...values,
            [fieldName]: newItems,
            [fieldNameForNames]: newNames,
          });
        }}
        compact={compact}
      />
    </Box>
  );
};

interface IndividualOccurrenceFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualOccurrenceForm: React.FC<IndividualOccurrenceFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const theme = useTheme();
  const [activeTab, setActiveTab] = useState(0);
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>(
    "core"
  );

  // Validation schema
  const validationSchema = z.object({
    name: z.string().min(1, "Name is required"),
    nature: z.literal("individual"),
    category: z.literal("occurrence"),
    classifiers: z
      .array(z.number())
      .min(1, "At least one classifier is required"),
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
  } = useClarity2Modelling("individual-occurrence");

  const initialValues = {
    // Core entity fields
    uid: 1,
    name: "",
    nature: "individual" as const,
    category: "occurrence" as const,

    // Classifications
    classifiers: [193671], // Default to "occurrence"
    classifierNames: ["occurrence"],

    // Alternative names
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],

    // Composition fields
    components: [] as number[],
    components_names: [] as string[],
    composed: [] as number[],
    composed_names: [] as string[],

    // Temporal chain fields
    previous_occurrences: [] as number[],
    previous_occurrences_names: [] as string[],
    next_occurrences: [] as number[],
    next_occurrences_names: [] as string[],

    // Tuple-based involvements: Array<Array<[entity, relation]>>
    involved: [] as any[], // Will store nested arrays of tuples

    // Temporal and spatial fields
    period_of_occurrence: null as number | null,
    period_of_occurrence_name: "",
    place_of_occurrence: null as number | null,
    place_of_occurrence_name: "",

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

  const handleAccordionChange =
    (panel: string) => (event: React.SyntheticEvent, isExpanded: boolean) => {
      setExpandedAccordion(isExpanded ? panel : false);
    };

  // Convert tuple groups to/from storage format
  const convertGroupsToStorage = (groups: any[]) => {
    return groups.map((group) =>
      group.pairs.map((pair: any) => [pair.entity.uid, pair.relation.uid])
    );
  };

  const convertStorageToGroups = (storage: any[]) => {
    if (!storage || storage.length === 0) return [];
    return storage.map((group: any) => ({
      pairs: (group || []).map((tuple: any) => ({
        entity: { uid: tuple[0] || 0, name: "" },
        relation: { uid: tuple[1] || 0, name: "" },
      })),
    }));
  };

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasComponents =
      values.components.length > 0 || values.composed.length > 0;
    const hasTemporalChain =
      values.previous_occurrences.length > 0 ||
      values.next_occurrences.length > 0;
    const hasInvolved = values.involved.length > 0;
    const hasTemporalInfo = values.period_of_occurrence !== null;
    const hasSpatialInfo = values.place_of_occurrence !== null;
    const hasAltNames =
      values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;

    return {
      hasComponents,
      hasTemporalChain,
      hasInvolved,
      hasTemporalInfo,
      hasSpatialInfo,
      hasAltNames,
    };
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Create Individual Occurrence
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a specific instance of an event, activity, or process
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
          const status = getCompletionStatus(values);

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    {/* Core Definition */}
                    <Accordion
                      expanded={expandedAccordion === "core"}
                      onChange={handleAccordionChange("core")}
                      elevation={0}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        "&:before": { display: "none" },
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 2,
                            width: "100%",
                          }}
                        >
                          <Typography variant="h6">Core Definition</Typography>
                          {values.name && values.classifiers[0] && (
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
                                  label="Name/Identifier"
                                  fullWidth
                                  required
                                  size="small"
                                  error={meta.touched && !!meta.error}
                                  helperText={
                                    (meta.touched && meta.error) ||
                                    "e.g., 'Meeting on 2024-01-15', 'Production Run #12345'"
                                  }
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
                                />
                              )}
                            </Field>
                          </Grid>
                          <Grid item xs={12}>
                            <EntitySelector
                              uid={values.classifiers[0]}
                              name={values.classifierNames[0]}
                              label="Kind of Occurrence"
                              onSearch={() =>
                                handleOpen(
                                  "classifier",
                                  (key: string, result: any) => {
                                    if (
                                      result &&
                                      result.lh_object_uid &&
                                      result.lh_object_name
                                    ) {
                                      setFieldValue("classifiers", [
                                        result.lh_object_uid,
                                      ]);
                                      setFieldValue("classifierNames", [
                                        result.lh_object_name,
                                      ]);
                                      handlePreviewUpdate({
                                        ...values,
                                        classifiers: [result.lh_object_uid],
                                        classifierNames: [result.lh_object_name],
                                      });
                                    }
                                  },
                                  193671
                                )
                              }
                              required
                              helperText="What kind of occurrence is this?"
                            />
                          </Grid>
                        </Grid>
                      </AccordionDetails>
                    </Accordion>

                    {/* Alternative Names */}
                    <Accordion
                      expanded={expandedAccordion === "altnames"}
                      onChange={handleAccordionChange("altnames")}
                      elevation={0}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        "&:before": { display: "none" },
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 2,
                            width: "100%",
                          }}
                        >
                          <Typography variant="h6">
                            Alternative Names
                          </Typography>
                          {status.hasAltNames && (
                            <CheckCircleIcon color="success" fontSize="small" />
                          )}
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ ml: "auto", mr: 2 }}
                          >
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

                    {/* Occurrence Characteristics Tabs */}
                    <Paper sx={{ p: 2 }}>
                      <Tabs
                        value={activeTab}
                        onChange={(e, v) => setActiveTab(v)}
                        sx={{ mb: 2 }}
                      >
                        <Tab
                          label={
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                              }}
                            >
                              <span>Composition</span>
                              {status.hasComponents && (
                                <CheckCircleIcon
                                  color="success"
                                  fontSize="small"
                                />
                              )}
                            </Box>
                          }
                        />
                        <Tab
                          label={
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                              }}
                            >
                              <span>Timeline</span>
                              {status.hasTemporalChain && (
                                <CheckCircleIcon
                                  color="success"
                                  fontSize="small"
                                />
                              )}
                            </Box>
                          }
                        />
                        <Tab
                          label={
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                              }}
                            >
                              <span>Participants</span>
                              {status.hasInvolved && (
                                <CheckCircleIcon
                                  color="success"
                                  fontSize="small"
                                />
                              )}
                            </Box>
                          }
                        />
                        <Tab
                          label={
                            <Box
                              sx={{
                                display: "flex",
                                alignItems: "center",
                                gap: 1,
                              }}
                            >
                              <span>When & Where</span>
                              {(status.hasTemporalInfo ||
                                status.hasSpatialInfo) && (
                                <CheckCircleIcon
                                  color="success"
                                  fontSize="small"
                                />
                              )}
                            </Box>
                          }
                        />
                      </Tabs>

                      {/* Composition Tab */}
                      {activeTab === 0 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            How this occurrence is composed or part of other
                            occurrences
                          </Typography>
                          <Grid container spacing={2}>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={AccountTreeIcon}
                                title="Components"
                                description="Sub-occurrences that compose this"
                                fieldName="components"
                                fieldNameForNames="components_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={193671} // Occurrence
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={AccountTreeIcon}
                                title="Part Of"
                                description="Occurrences this is part of"
                                fieldName="composed"
                                fieldNameForNames="composed_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={193671} // Occurrence
                                compact
                              />
                            </Grid>
                          </Grid>
                        </Box>
                      )}

                      {/* Timeline Tab */}
                      {activeTab === 1 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Temporal sequence with other occurrences
                          </Typography>
                          <Grid container spacing={2}>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={TimelineIcon}
                                title="Previous Occurrences"
                                description="What happens before this"
                                fieldName="previous_occurrences"
                                fieldNameForNames="previous_occurrences_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={193671} // Occurrence
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={TimelineIcon}
                                title="Next Occurrences"
                                description="What happens after this"
                                fieldName="next_occurrences"
                                fieldNameForNames="next_occurrences_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={193671} // Occurrence
                                compact
                              />
                            </Grid>
                          </Grid>
                        </Box>
                      )}

                      {/* Participants Tab */}
                      {activeTab === 2 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Entities involved in this occurrence and how they
                            participate
                          </Typography>

                          {/* Involvements - Using TupleSelector */}
                          <TupleSelector
                            groups={convertStorageToGroups(values.involved)}
                            onUpdate={(groups) => {
                              const newStorage = convertGroupsToStorage(groups);
                              setFieldValue("involved", newStorage);
                              handlePreviewUpdate({ ...values, involved: newStorage });
                            }}
                            onEntitySearch={(groupIndex, pairIndex) => {
                              handleOpen(
                                `involvement_entity_${groupIndex}_${pairIndex}`,
                                (key: string, result: any) => {
                                  if (
                                    result &&
                                    result.lh_object_uid &&
                                    result.lh_object_name
                                  ) {
                                    const groups = convertStorageToGroups(
                                      values.involved
                                    );
                                    groups[groupIndex].pairs[pairIndex].entity =
                                      {
                                        uid: result.lh_object_uid,
                                        name: result.lh_object_name,
                                      };
                                    const newStorage = convertGroupsToStorage(groups);
                                    setFieldValue("involved", newStorage);
                                    handlePreviewUpdate({ ...values, involved: newStorage });
                                  }
                                },
                                730000 // Physical object
                              );
                            }}
                            onRelationSearch={(groupIndex, pairIndex) => {
                              handleOpen(
                                `involvement_relation_${groupIndex}_${pairIndex}`,
                                (key: string, result: any) => {
                                  if (
                                    result &&
                                    result.lh_object_uid &&
                                    result.lh_object_name
                                  ) {
                                    const groups = convertStorageToGroups(
                                      values.involved
                                    );
                                    groups[groupIndex].pairs[
                                      pairIndex
                                    ].relation = {
                                      uid: result.lh_object_uid,
                                      name: result.lh_object_name,
                                    };
                                    const newStorage = convertGroupsToStorage(groups);
                                    setFieldValue("involved", newStorage);
                                    handlePreviewUpdate({ ...values, involved: newStorage });
                                  }
                                },
                                4767 // Involvement in an occurrence
                              );
                            }}
                            entityLabel="What"
                            relationLabel="Via"
                            groupLabel="Involvement"
                            compact
                            title="Involvements"
                            description="Participants and their relations to this occurrence"
                          />
                        </Box>
                      )}

                      {/* When & Where Tab */}
                      {activeTab === 3 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Temporal and spatial context of this occurrence
                          </Typography>

                          <Grid container spacing={2}>
                            <Grid item xs={12} md={6}>
                              <Box
                                sx={{
                                  p: 1.5,
                                  borderRadius: 1,
                                  bgcolor: "background.paper",
                                  border: "1px solid",
                                  borderColor: "divider",
                                }}
                              >
                                <Box
                                  sx={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 1,
                                    mb: 1,
                                  }}
                                >
                                  <ScheduleIcon
                                    fontSize="small"
                                    color="primary"
                                  />
                                  <Typography
                                    variant="subtitle2"
                                    fontWeight="medium"
                                  >
                                    Period of Occurrence
                                  </Typography>
                                </Box>
                                <EntitySelector
                                  uid={values.period_of_occurrence}
                                  name={values.period_of_occurrence_name}
                                  label=""
                                  onSearch={() =>
                                    handleOpen(
                                      "period",
                                      (key: string, result: any) => {
                                        if (
                                          result &&
                                          result.lh_object_uid &&
                                          result.lh_object_name
                                        ) {
                                          setFieldValue(
                                            "period_of_occurrence",
                                            result.lh_object_uid
                                          );
                                          setFieldValue(
                                            "period_of_occurrence_name",
                                            result.lh_object_name
                                          );
                                          handlePreviewUpdate({
                                            ...values,
                                            period_of_occurrence: result.lh_object_uid,
                                            period_of_occurrence_name: result.lh_object_name,
                                          });
                                        }
                                      },
                                      730000 // 790229 // Aspect
                                    )
                                  }
                                />
                              </Box>
                            </Grid>

                            <Grid item xs={12} md={6}>
                              <Box
                                sx={{
                                  p: 1.5,
                                  borderRadius: 1,
                                  bgcolor: "background.paper",
                                  border: "1px solid",
                                  borderColor: "divider",
                                }}
                              >
                                <Box
                                  sx={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 1,
                                    mb: 1,
                                  }}
                                >
                                  <PlaceIcon fontSize="small" color="primary" />
                                  <Typography
                                    variant="subtitle2"
                                    fontWeight="medium"
                                  >
                                    Place of Occurrence
                                  </Typography>
                                </Box>
                                <EntitySelector
                                  uid={values.place_of_occurrence}
                                  name={values.place_of_occurrence_name}
                                  label=""
                                  onSearch={() =>
                                    handleOpen(
                                      "place",
                                      (key: string, result: any) => {
                                        if (
                                          result &&
                                          result.lh_object_uid &&
                                          result.lh_object_name
                                        ) {
                                          setFieldValue(
                                            "place_of_occurrence",
                                            result.lh_object_uid
                                          );
                                          setFieldValue(
                                            "place_of_occurrence_name",
                                            result.lh_object_name
                                          );
                                          handlePreviewUpdate({
                                            ...values,
                                            place_of_occurrence: result.lh_object_uid,
                                            place_of_occurrence_name: result.lh_object_name,
                                          });
                                        }
                                      },
                                      730000
                                    )
                                  }
                                />
                              </Box>
                            </Grid>
                          </Grid>
                        </Box>
                      )}
                    </Paper>
                  </Stack>
                </Grid>

                {/* Right Column - Preview & Submit */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2} sx={{ position: "sticky", top: 20 }}>
                    {/* Status Overview */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Form Status
                      </Typography>
                      <Stack spacing={1}>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {values.name && values.classifiers[0] ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">
                            Core Definition
                          </Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {status.hasComponents ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Composition</Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {status.hasTemporalChain ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Timeline</Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {status.hasInvolved ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Participants</Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {status.hasTemporalInfo || status.hasSpatialInfo ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">When & Where</Typography>
                        </Box>
                      </Stack>
                    </Paper>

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
                        <Box
                          sx={{
                            display: "flex",
                            justifyContent: "center",
                            p: 2,
                          }}
                        >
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
                        !values.classifiers[0]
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
                        : "Create Individual Occurrence"}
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
                      <Alert severity="warning">
                        Preview failed: {previewError}
                      </Alert>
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

export default IndividualOccurrenceForm;

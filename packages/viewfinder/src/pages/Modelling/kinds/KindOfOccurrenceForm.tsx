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
  Psychology,
  AccountTree as AccountTreeIcon,
  Link as LinkIcon,
  Schedule as ScheduleIcon,
  Place as PlaceIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { KindOfOccurrenceSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { 
  EntitySelector, 
  AlternativeNamesSection, 
  MultiEntitySelector,
  TupleSelector 
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";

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
  const items = values[fieldName] || [];
  const names = values[fieldNameForNames] || [];
  
  return (
    <Box sx={{ 
      p: compact ? 1.5 : 2,
      borderRadius: 1,
      bgcolor: 'background.paper',
      border: '1px solid',
      borderColor: 'divider',
    }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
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
            sx={{ ml: 'auto', height: 20, fontSize: '0.75rem' }}
          />
        )}
      </Box>
      
      {!compact && description && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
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

interface KindOfOccurrenceFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number, textFilter?: string) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const KindOfOccurrenceForm: React.FC<KindOfOccurrenceFormProps> = ({
  handleOpen,
  handleClose,
  collection,
}) => {
  const theme = useTheme();
  const [activeTab, setActiveTab] = useState(0);
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>('core');

  // Validation schema
  const validationSchema = z.object({
    name: z.string().min(1, "Name is required"),
    nature: z.literal("kind"),
    category: z.literal("occurrence"),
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
    generatePreview,
    submitModel,
    isPreviewLoading,
    isSubmitting,
    previewError,
    submitError,
    clearErrors,
  } = useClarity2Modelling("kind-of-occurrence");

  const initialValues = {
    // Core entity fields
    uid: 1,
    name: "",
    nature: "kind" as const,
    category: "occurrence" as const,

    // Definitions and supertypes
    definitions: [""],
    supertypes: [193671], // Default to "occurrence"
    supertypeNames: ["occurrence"],

    // Alternative names
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],

    // DEFINING characteristics
    defining_qualitative_aspects: [] as number[],
    defining_qualitative_aspects_names: [] as string[],
    defining_components: [] as number[],
    defining_components_names: [] as string[],
    
    // Tuple-based involvements: Array<Array<[entity, relation]>>
    defining_involvements: [] as any[], // Will store nested arrays of tuples
    
    // POSSIBLE characteristics  
    possible_involvements: [] as any[], // Will store nested arrays of tuples
    possible_period_of_occurrence: null as number | null,
    possible_period_of_occurrence_name: "",
    possible_place_of_occurrence: null as number | null,
    possible_place_of_occurrence_name: "",
    
    // Metadata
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

  const handleAccordionChange = (panel: string) => (event: React.SyntheticEvent, isExpanded: boolean) => {
    setExpandedAccordion(isExpanded ? panel : false);
  };

  // Convert tuple groups to/from storage format
  const convertGroupsToStorage = (groups: any[]) => {
    return groups.map(group =>
      group.pairs.map((pair: any) => [
        pair.entity.uid, pair.relation.uid,
        pair.entity.name || "", pair.relation.name || ""
      ])
    );
  };

  const convertStorageToGroups = (storage: any[]) => {
    if (!storage || storage.length === 0) return [];
    return storage.map((group: any) => ({
      pairs: (group || []).map((tuple: any) => ({
        entity: { uid: tuple[0] || 0, name: tuple[2] || "" },
        relation: { uid: tuple[1] || 0, name: tuple[3] || "" }
      }))
    }));
  };

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasDefiningAspects = values.defining_qualitative_aspects.length > 0;
    const hasDefiningComponents = values.defining_components.length > 0;
    const hasDefiningInvolvements = values.defining_involvements.length > 0;
    const hasPossibleInvolvements = values.possible_involvements.length > 0;
    const hasTemporalInfo = values.possible_period_of_occurrence !== null;
    const hasSpatialInfo = values.possible_place_of_occurrence !== null;
    const hasAltNames = values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;

    return { 
      hasDefiningAspects, 
      hasDefiningComponents, 
      hasDefiningInvolvements,
      hasPossibleInvolvements,
      hasTemporalInfo,
      hasSpatialInfo,
      hasAltNames 
    };
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Occurrence
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a new type of event, activity, or process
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
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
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
                                  helperText={(meta.touched && meta.error) || "e.g., 'manufacturing', 'maintenance', 'meeting'"}
                                  onChange={(e) => {
                                    field.onChange(e);
                                    setTimeout(() => handlePreviewUpdate({ ...values, name: e.target.value }), 300);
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
                              onSearch={() =>
                                handleOpen(
                                  "supertype",
                                  (key: string, result: any) => {
                                    if (result && result.lh_object_uid && result.lh_object_name) {
                                      setFieldValue("supertypes", [result.lh_object_uid]);
                                      setFieldValue("supertypeNames", [result.lh_object_name]);
                                      handlePreviewUpdate({
                                        ...values,
                                        supertypes: [result.lh_object_uid],
                                        supertypeNames: [result.lh_object_name],
                                      });
                                    }
                                  },
                                  193671
                                )
                              }
                              required
                              helperText="The kind this specializes"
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
                                  helperText={(meta.touched && meta.error) || "Precise definition of this occurrence"}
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
                          {status.hasAltNames && <CheckCircleIcon color="success" fontSize="small" />}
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

                    {/* Occurrence Characteristics Tabs */}
                    <Paper sx={{ p: 2 }}>
                      <Tabs value={activeTab} onChange={(e, v) => setActiveTab(v)} sx={{ mb: 2 }}>
                        <Tab 
                          label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <span>Defining</span>
                              {(status.hasDefiningAspects || status.hasDefiningComponents || status.hasDefiningInvolvements) && 
                                <CheckCircleIcon color="success" fontSize="small" />}
                            </Box>
                          } 
                        />
                        <Tab 
                          label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <span>Possible</span>
                              {(status.hasPossibleInvolvements || status.hasTemporalInfo || status.hasSpatialInfo) && 
                                <CheckCircleIcon color="success" fontSize="small" />}
                            </Box>
                          } 
                        />
                      </Tabs>

                      {/* Defining Characteristics Tab */}
                      {activeTab === 0 && (
                        <Box>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Essential properties that define this occurrence
                          </Typography>
                          
                          <Stack spacing={2}>
                            <Grid container spacing={2}>
                              <Grid item xs={12} md={6}>
                                <CharacteristicSection
                                  icon={Psychology}
                                  title="Qualitative Aspects"
                                  description="Distinguishing properties"
                                  fieldName="defining_qualitative_aspects"
                                  fieldNameForNames="defining_qualitative_aspects_names"
                                  values={values}
                                  setFieldValue={setFieldValue}
                                  handleOpen={handleOpen}
                                  handlePreviewUpdate={handlePreviewUpdate}
                                  filterUid={790229}
                                  compact
                                />
                              </Grid>
                              <Grid item xs={12} md={6}>
                                <CharacteristicSection
                                  icon={AccountTreeIcon}
                                  title="Components"
                                  description="Sub-occurrences"
                                  fieldName="defining_components"
                                  fieldNameForNames="defining_components_names"
                                  values={values}
                                  setFieldValue={setFieldValue}
                                  handleOpen={handleOpen}
                                  handlePreviewUpdate={handlePreviewUpdate}
                                  filterUid={193671}
                                  compact
                                />
                              </Grid>
                            </Grid>

                            {/* Defining Involvements - Using TupleSelector */}
                            <Box>
                              <TupleSelector
                                groups={convertStorageToGroups(values.defining_involvements)}
                                onUpdate={(groups) => {
                                  const newStorage = convertGroupsToStorage(groups);
                                  setFieldValue("defining_involvements", newStorage);
                                  handlePreviewUpdate({ ...values, defining_involvements: newStorage });
                                }}
                                onEntitySearch={(groupIndex, pairIndex) => {
                                  handleOpen(
                                    `defining_involvement_entity_${groupIndex}_${pairIndex}`,
                                    (key: string, result: any) => {
                                      if (result && result.lh_object_uid && result.lh_object_name) {
                                        const groups = convertStorageToGroups(values.defining_involvements);
                                        groups[groupIndex].pairs[pairIndex].entity = {
                                          uid: result.lh_object_uid,
                                          name: result.lh_object_name
                                        };
                                        const newStorage = convertGroupsToStorage(groups);
                                        setFieldValue("defining_involvements", newStorage);
                                        handlePreviewUpdate({ ...values, defining_involvements: newStorage });
                                      }
                                    },
                                    730000 // Any entity
                                  );
                                }}
                                onRelationSearch={(groupIndex, pairIndex) => {
                                  handleOpen(
                                    `defining_involvement_relation_${groupIndex}_${pairIndex}`,
                                    (key: string, result: any) => {
                                      if (result && result.lh_object_uid && result.lh_object_name) {
                                        const groups = convertStorageToGroups(values.defining_involvements);
                                        groups[groupIndex].pairs[pairIndex].relation = {
                                          uid: result.lh_object_uid,
                                          name: result.lh_object_name
                                        };
                                        const newStorage = convertGroupsToStorage(groups);
                                        setFieldValue("defining_involvements", newStorage);
                                        handlePreviewUpdate({ ...values, defining_involvements: newStorage });
                                      }
                                    },
                                    4648, // conceptual involvement in an occurrence
                                    "by definition"
                                  );
                                }}
                                entityLabel="What"
                                relationLabel="Via"
                                groupLabel="Involvement"
                                compact
                                title="Defining Involvements"
                                description="Essential participants and their relations"
                              />
                            </Box>
                          </Stack>
                        </Box>
                      )}

                      {/* Possible Characteristics Tab */}
                      {activeTab === 1 && (
                        <Box>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Optional properties that instances may have
                          </Typography>
                          
                          <Stack spacing={2}>
                            {/* Possible Involvements - Using TupleSelector */}
                            <TupleSelector
                              groups={convertStorageToGroups(values.possible_involvements)}
                              onUpdate={(groups) => {
                                const newStorage = convertGroupsToStorage(groups);
                                setFieldValue("possible_involvements", newStorage);
                                handlePreviewUpdate({ ...values, possible_involvements: newStorage });
                              }}
                              onEntitySearch={(groupIndex, pairIndex) => {
                                handleOpen(
                                  `possible_involvement_entity_${groupIndex}_${pairIndex}`,
                                  (key: string, result: any) => {
                                    if (result && result.lh_object_uid && result.lh_object_name) {
                                      const groups = convertStorageToGroups(values.possible_involvements);
                                      groups[groupIndex].pairs[pairIndex].entity = {
                                        uid: result.lh_object_uid,
                                        name: result.lh_object_name
                                      };
                                      const newStorage = convertGroupsToStorage(groups);
                                      setFieldValue("possible_involvements", newStorage);
                                      handlePreviewUpdate({ ...values, possible_involvements: newStorage });
                                    }
                                  },
                                  730000
                                );
                              }}
                              onRelationSearch={(groupIndex, pairIndex) => {
                                handleOpen(
                                  `possible_involvement_relation_${groupIndex}_${pairIndex}`,
                                  (key: string, result: any) => {
                                    if (result && result.lh_object_uid && result.lh_object_name) {
                                      const groups = convertStorageToGroups(values.possible_involvements);
                                      groups[groupIndex].pairs[pairIndex].relation = {
                                        uid: result.lh_object_uid,
                                        name: result.lh_object_name
                                      };
                                      const newStorage = convertGroupsToStorage(groups);
                                      setFieldValue("possible_involvements", newStorage);
                                      handlePreviewUpdate({ ...values, possible_involvements: newStorage });
                                    }
                                  },
                                  4648, // conceptual involvement in an occurrence
                                  "conceptual involvement"
                                );
                              }}
                              entityLabel="What"
                              relationLabel="Via"
                              groupLabel="Involvement"
                              compact
                              title="Possible Involvements"
                              description="Optional participants and their relations"
                            />

                            <Grid container spacing={2}>
                              <Grid item xs={12} md={6}>
                                <Box sx={{ 
                                  p: 1.5,
                                  borderRadius: 1,
                                  bgcolor: 'background.paper',
                                  border: '1px solid',
                                  borderColor: 'divider',
                                }}>
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                    <ScheduleIcon fontSize="small" color="primary" />
                                    <Typography variant="subtitle2" fontWeight="medium">
                                      Period of Occurrence
                                    </Typography>
                                  </Box>
                                  <EntitySelector
                                    uid={values.possible_period_of_occurrence}
                                    name={values.possible_period_of_occurrence_name}
                                    label=""
                                    onSearch={() =>
                                      handleOpen(
                                        "possible_period",
                                        (key: string, result: any) => {
                                          if (result && result.lh_object_uid && result.lh_object_name) {
                                            setFieldValue("possible_period_of_occurrence", result.lh_object_uid);
                                            setFieldValue("possible_period_of_occurrence_name", result.lh_object_name);
                                            handlePreviewUpdate({
                                              ...values,
                                              possible_period_of_occurrence: result.lh_object_uid,
                                              possible_period_of_occurrence_name: result.lh_object_name,
                                            });
                                          }
                                        },
                                        790229 // Aspect
                                      )
                                    }
                                  />
                                </Box>
                              </Grid>
                              
                              <Grid item xs={12} md={6}>
                                <Box sx={{ 
                                  p: 1.5,
                                  borderRadius: 1,
                                  bgcolor: 'background.paper',
                                  border: '1px solid',
                                  borderColor: 'divider',
                                }}>
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                                    <PlaceIcon fontSize="small" color="primary" />
                                    <Typography variant="subtitle2" fontWeight="medium">
                                      Place of Occurrence
                                    </Typography>
                                  </Box>
                                  <EntitySelector
                                    uid={values.possible_place_of_occurrence}
                                    name={values.possible_place_of_occurrence_name}
                                    label=""
                                    onSearch={() =>
                                      handleOpen(
                                        "possible_place",
                                        (key: string, result: any) => {
                                          if (result && result.lh_object_uid && result.lh_object_name) {
                                            setFieldValue("possible_place_of_occurrence", result.lh_object_uid);
                                            setFieldValue("possible_place_of_occurrence_name", result.lh_object_name);
                                            handlePreviewUpdate({
                                              ...values,
                                              possible_place_of_occurrence: result.lh_object_uid,
                                              possible_place_of_occurrence_name: result.lh_object_name,
                                            });
                                          }
                                        },
                                        730044 // Physical object
                                      )
                                    }
                                  />
                                </Box>
                              </Grid>
                            </Grid>
                          </Stack>
                        </Box>
                      )}
                    </Paper>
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
                          {(status.hasDefiningInvolvements || status.hasDefiningAspects || status.hasDefiningComponents) ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Defining Characteristics</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          {(status.hasPossibleInvolvements || status.hasTemporalInfo || status.hasSpatialInfo) ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Possible Characteristics</Typography>
                        </Box>
                      </Stack>
                    </Paper>

                    {/* Fact Preview */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Fact Preview
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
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
                          <Table rows={previewFacts} height={280} />
                        </Box>
                      )}
                    </Paper>

                    {/* Submit Button */}
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      fullWidth
                      disabled={isSubmitting || !values.name || !values.definitions[0]}
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} color="inherit" />
                        ) : (
                          <AutoAwesomeIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Creating..." : "Create Kind of Occurrence"}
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

export default KindOfOccurrenceForm;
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
  ToggleButtonGroup,
  ToggleButton,
  useTheme,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  Groups as GroupsIcon,
  Link as LinkIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { KindOfRoleSchema } from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { EntitySelector, AlternativeNamesSection, MultiEntitySelector } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";

// Compact characteristic section component (similar to KindOfPhysicalObjectForm)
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

interface KindOfRoleFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const KindOfRoleForm: React.FC<KindOfRoleFormProps> = ({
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
    category: z.literal("role"),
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
  } = useClarity2Modelling("kind-of-role");

  const initialValues = {
    // Core entity fields
    uid: 1,
    name: "",
    nature: "kind" as const,
    category: "role" as const,

    // Definitions and supertypes
    definitions: [""],
    supertypes: [160170], // Default to "role"
    supertypeNames: ["role"],

    // Alternative names
    synonyms: [],
    abbreviations: [],
    codes: [],
    inverses: [],

    // Relations that require this role
    requiring_relations: [] as number[],
    requiring_relations_names: [] as string[],
    requiring_relations_positions: [] as ("role-1" | "role-2")[],

    // DEFINING role players (must be able to play this role)
    defined_role_players: [] as number[],
    defined_role_players_names: [] as string[],

    // POSSIBLE role players (can optionally play this role)
    possible_role_players: [] as number[],
    possible_role_players_names: [] as string[],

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

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasRelations = values.requiring_relations.length > 0;
    const hasDefinedPlayers = values.defined_role_players.length > 0;
    const hasPossiblePlayers = values.possible_role_players.length > 0;
    const hasAltNames = values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;

    return { hasRelations, hasDefinedPlayers, hasPossiblePlayers, hasAltNames };
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Role
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a new type of role that entities can play in relations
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
          const { hasRelations, hasDefinedPlayers, hasPossiblePlayers, hasAltNames } = getCompletionStatus(values);

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    {/* Core Definition - Always Expanded */}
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
                                  helperText={(meta.touched && meta.error) || "e.g., 'owner', 'operator', 'supplier', 'participant'"}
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
                                  160170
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
                                  helperText={(meta.touched && meta.error) || "Precise definition of this role"}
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

                    {/* Alternative Names - Collapsible */}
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

                    {/* Role Characteristics Tabs */}
                    <Paper sx={{ p: 2 }}>
                      <Tabs value={activeTab} onChange={(e, v) => setActiveTab(v)} sx={{ mb: 2 }}>
                        <Tab 
                          label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <span>Relations</span>
                              {hasRelations && <CheckCircleIcon color="success" fontSize="small" />}
                            </Box>
                          } 
                        />
                        <Tab 
                          label={
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <span>Role Players</span>
                              {(hasDefinedPlayers || hasPossiblePlayers) && <CheckCircleIcon color="success" fontSize="small" />}
                            </Box>
                          } 
                        />
                      </Tabs>

                      {/* Relations Tab */}
                      {activeTab === 0 && (
                        <Box>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Relations that require or use this role
                          </Typography>
                          <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                              <LinkIcon fontSize="small" color="primary" />
                              <Typography variant="subtitle2" fontWeight="medium">Requiring Relations</Typography>
                              {values.requiring_relations.length > 0 && (
                                <Chip label={values.requiring_relations.length} size="small" color="primary" variant="outlined" sx={{ ml: 'auto', height: 20, fontSize: '0.75rem' }} />
                              )}
                            </Box>
                            <Stack spacing={1}>
                              {values.requiring_relations.map((uid: number, index: number) => (
                                <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                  <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                                    <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.75rem', color: 'text.secondary', minWidth: 50 }}>
                                      {uid || '—'}
                                    </Typography>
                                    <Typography variant="body2" noWrap sx={{ flex: 1 }}>
                                      {values.requiring_relations_names[index] || '(select)'}
                                    </Typography>
                                  </Box>
                                  <ToggleButtonGroup
                                    size="small"
                                    exclusive
                                    value={values.requiring_relations_positions[index] || "role-1"}
                                    onChange={(_, val) => {
                                      if (!val) return;
                                      const newPositions = [...values.requiring_relations_positions];
                                      newPositions[index] = val;
                                      setFieldValue("requiring_relations_positions", newPositions);
                                      handlePreviewUpdate({
                                        ...values,
                                        requiring_relations_positions: newPositions,
                                      });
                                    }}
                                    sx={{ height: 28 }}
                                  >
                                    <ToggleButton value="role-1" sx={{ px: 1, py: 0, fontSize: '0.7rem' }}>R1</ToggleButton>
                                    <ToggleButton value="role-2" sx={{ px: 1, py: 0, fontSize: '0.7rem' }}>R2</ToggleButton>
                                  </ToggleButtonGroup>
                                  <Button
                                    size="small"
                                    onClick={() => handleOpen(
                                      `requiring_relations_${index}`,
                                      (key: string, result: any) => {
                                        if (result && result.lh_object_uid && result.lh_object_name) {
                                          const newItems = [...values.requiring_relations];
                                          const newNames = [...values.requiring_relations_names];
                                          const newPositions = [...values.requiring_relations_positions];
                                          newItems[index] = result.lh_object_uid;
                                          newNames[index] = result.lh_object_name;
                                          if (!newPositions[index]) newPositions[index] = "role-1";
                                          setFieldValue("requiring_relations", newItems);
                                          setFieldValue("requiring_relations_names", newNames);
                                          setFieldValue("requiring_relations_positions", newPositions);
                                          handlePreviewUpdate({
                                            ...values,
                                            requiring_relations: newItems,
                                            requiring_relations_names: newNames,
                                            requiring_relations_positions: newPositions,
                                          });
                                        }
                                      },
                                      2850
                                    )}
                                    sx={{ minWidth: 0, p: 0.5 }}
                                  >
                                    🔍
                                  </Button>
                                  <Button
                                    size="small"
                                    color="error"
                                    onClick={() => {
                                      const newItems = values.requiring_relations.filter((_: any, i: number) => i !== index);
                                      const newNames = values.requiring_relations_names.filter((_: any, i: number) => i !== index);
                                      const newPositions = values.requiring_relations_positions.filter((_: any, i: number) => i !== index);
                                      setFieldValue("requiring_relations", newItems);
                                      setFieldValue("requiring_relations_names", newNames);
                                      setFieldValue("requiring_relations_positions", newPositions);
                                      handlePreviewUpdate({
                                        ...values,
                                        requiring_relations: newItems,
                                        requiring_relations_names: newNames,
                                        requiring_relations_positions: newPositions,
                                      });
                                    }}
                                    sx={{ minWidth: 0, p: 0.5 }}
                                  >
                                    🗑
                                  </Button>
                                </Box>
                              ))}
                              <Button
                                size="small"
                                startIcon={<span>+</span>}
                                onClick={() => {
                                  setFieldValue("requiring_relations", [...values.requiring_relations, 0]);
                                  setFieldValue("requiring_relations_names", [...values.requiring_relations_names, ""]);
                                  setFieldValue("requiring_relations_positions", [...values.requiring_relations_positions, "role-1"]);
                                }}
                              >
                                Add
                              </Button>
                            </Stack>
                          </Box>
                        </Box>
                      )}

                      {/* Role Players Tab */}
                      {activeTab === 1 && (
                        <Box>
                          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Entities that can play this role
                          </Typography>
                          <Grid container spacing={2}>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={GroupsIcon}
                                title="Defined Role Players"
                                description="Must be able to play this role"
                                fieldName="defined_role_players"
                                fieldNameForNames="defined_role_players_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730000} // Any entity
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={GroupsIcon}
                                title="Possible Role Players"
                                description="Can optionally play this role"
                                fieldName="possible_role_players"
                                fieldNameForNames="possible_role_players_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730000} // Any entity
                                compact
                              />
                            </Grid>
                          </Grid>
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
                          {hasRelations ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Requiring Relations</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          {(hasDefinedPlayers || hasPossiblePlayers) ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">Role Players</Typography>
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
                      {isSubmitting ? "Creating..." : "Create Kind of Role"}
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

export default KindOfRoleForm;
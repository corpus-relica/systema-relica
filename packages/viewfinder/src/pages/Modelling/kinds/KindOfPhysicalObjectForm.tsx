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
  alpha,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  Category as CategoryIcon,
  AccountTree as AccountTreeIcon,
  Link as LinkIcon,
  Psychology,
  Groups as GroupsIcon,
  Info as InfoIcon,
  CheckCircle as CheckCircleIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { KindOfPhysicalObjectSchema } from "@relica/types";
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

// Compact characteristic section component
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

interface KindOfPhysicalObjectFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const KindOfPhysicalObjectForm: React.FC<KindOfPhysicalObjectFormProps> = ({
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
    nature: z.literal("kind"),
    category: z.literal("physical-object"),
    definitions: z
      .array(z.string())
      .min(1, "At least one definition is required"),
    supertypes: z
      .array(z.number())
      .min(1, "At least one supertype is required"),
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
  } = useClarity2Modelling("kind-of-physical-object");

  const initialValues = {
    // Core entity fields
    uid: 1,
    name: "",
    nature: "kind" as const,
    category: "physical-object" as const,

    // Definitions and supertypes
    definitions: [""],
    supertypes: [730044], // Default to "physical object"
    supertypeNames: ["physical object"],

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
    defining_involvements: [] as number[],
    defining_involvements_names: [] as string[],
    defining_roles: [] as number[],
    defining_roles_names: [] as string[],

    // POSSIBLE characteristics
    possible_aspects: [] as number[],
    possible_aspects_names: [] as string[],
    possible_components: [] as number[],
    possible_components_names: [] as string[],
    possible_connections: [] as number[],
    possible_connections_names: [] as string[],
    possible_involvements: [] as number[],
    possible_involvements_names: [] as string[],
    possible_roles: [] as number[],
    possible_roles_names: [] as string[],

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

  // Calculate completion status
  const getCompletionStatus = (values: any) => {
    const hasDefining =
      values.defining_qualitative_aspects.length > 0 ||
      values.defining_components.length > 0 ||
      values.defining_involvements.length > 0 ||
      values.defining_roles.length > 0;

    const hasPossible =
      values.possible_aspects.length > 0 ||
      values.possible_components.length > 0 ||
      values.possible_connections.length > 0 ||
      values.possible_involvements.length > 0 ||
      values.possible_roles.length > 0;

    const hasAltNames =
      values.synonyms.length > 0 ||
      values.abbreviations.length > 0 ||
      values.codes.length > 0;

    return { hasDefining, hasPossible, hasAltNames };
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Physical Object
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Create a new type or class of physical object with semantic
          relationships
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
          const { hasDefining, hasPossible, hasAltNames } =
            getCompletionStatus(values);

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    {/* Core Definition - Always Expanded */}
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
                                  helperText={
                                    (meta.touched && meta.error) ||
                                    "e.g., 'car', 'building', 'computer'"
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
                              uid={values.supertypes[0]}
                              name={values.supertypeNames[0]}
                              label="Supertype"
                              onSearch={() =>
                                handleOpen(
                                  "supertype",
                                  (key: string, result: any) => {
                                    if (
                                      result &&
                                      result.lh_object_uid &&
                                      result.lh_object_name
                                    ) {
                                      setFieldValue("supertypes", [
                                        result.lh_object_uid,
                                      ]);
                                      setFieldValue("supertypeNames", [
                                        result.lh_object_name,
                                      ]);
                                      handlePreviewUpdate({
                                        ...values,
                                        supertypes: [result.lh_object_uid],
                                        supertypeNames: [result.lh_object_name],
                                      });
                                    }
                                  },
                                  730044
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
                                  helperText={
                                    (meta.touched && meta.error) ||
                                    "Precise definition of this kind"
                                  }
                                  onChange={(e) => {
                                    field.onChange(e);
                                    setTimeout(
                                      () =>
                                        handlePreviewUpdate({
                                          ...values,
                                          definitions: [e.target.value],
                                        }),
                                      300
                                    );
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
                          {hasAltNames && (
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

                    {/* Characteristics Tabs */}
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
                              <span>Defining</span>
                              {hasDefining && (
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
                              <span>Possible</span>
                              {hasPossible && (
                                <CheckCircleIcon
                                  color="success"
                                  fontSize="small"
                                />
                              )}
                            </Box>
                          }
                        />
                      </Tabs>

                      {/* Defining Characteristics Tab */}
                      {activeTab === 0 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Essential properties that define this kind
                          </Typography>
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
                                filterUid={730000}
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={AccountTreeIcon}
                                title="Components"
                                description="Essential parts"
                                fieldName="defining_components"
                                fieldNameForNames="defining_components_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730044}
                                compact
                              />
                            </Grid>
                            {/*<Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={LinkIcon}
                                title="Involvements"
                                description="Essential relations"
                                fieldName="defining_involvements"
                                fieldNameForNames="defining_involvements_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={4767}
                                compact
                              />
                            </Grid>*/}
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={GroupsIcon}
                                title="Roles"
                                description="Essential roles"
                                fieldName="defining_roles"
                                fieldNameForNames="defining_roles_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={160170}
                                compact
                              />
                            </Grid>
                          </Grid>
                        </Box>
                      )}

                      {/* Possible Characteristics Tab */}
                      {activeTab === 1 && (
                        <Box>
                          <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ mb: 2 }}
                          >
                            Optional properties that instances may have
                          </Typography>
                          <Grid container spacing={2}>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={CategoryIcon}
                                title="Aspects"
                                description="Any associated aspects"
                                fieldName="possible_aspects"
                                fieldNameForNames="possible_aspects_names"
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
                                description="Optional parts"
                                fieldName="possible_components"
                                fieldNameForNames="possible_components_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730044}
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={LinkIcon}
                                title="Connections"
                                description="Connection relations"
                                fieldName="possible_connections"
                                fieldNameForNames="possible_connections_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730044}
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={LinkIcon}
                                title="Involvements"
                                description="Participation relations"
                                fieldName="possible_involvements"
                                fieldNameForNames="possible_involvements_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={730044}
                                compact
                              />
                            </Grid>
                            <Grid item xs={12} md={6}>
                              <CharacteristicSection
                                icon={GroupsIcon}
                                title="Roles"
                                description="Possible roles"
                                fieldName="possible_roles"
                                fieldNameForNames="possible_roles_names"
                                values={values}
                                setFieldValue={setFieldValue}
                                handleOpen={handleOpen}
                                handlePreviewUpdate={handlePreviewUpdate}
                                filterUid={160170}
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
                          {values.name && values.definitions[0] ? (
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
                          {hasDefining ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">
                            Defining Characteristics
                          </Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {hasPossible ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">
                            Possible Characteristics
                          </Typography>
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
                      {isSubmitting ? "Creating..." : "Create Kind"}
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

export default KindOfPhysicalObjectForm;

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
  IconButton,
  ToggleButtonGroup,
  ToggleButton,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  Close as CloseIcon,
  Search as SearchIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import {
  AlternativeNamesSection,
  EntitySelector,
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SupertypeDefinitions from "../ui/SupertypeDefinitions";
import type {
  KindOfRoleFormValues,
  RequiredSide,
} from "../payloads/kindOfRole";
import { kindOfRoleInitialValues } from "../payloads/kindOfRole";
import { ANYTHING, RELATION, ROLE, type Uid } from "@relica/types";

/**
 * Define Kind of Role (#1112): a new subtype of a role kind, with its
 * definition under each supertype, and optionally what plays it, what it is
 * an aspect of, the relations that require it and its alternative names.
 * What it writes is in docs/dev/modelling-expressions.md.
 */

// Any kind can play a role or possess an aspect; Clarity2 refuses
// individuals and values.

type Values = KindOfRoleFormValues;
type SetFieldValue = (field: string, value: any) => void;
type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
) => void;

interface KindOfRoleFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const rowSx = {
  p: 1,
  borderRadius: 1,
  border: "1px solid",
  borderColor: "divider",
};

/** One optional entity: pick it, or clear it back to none (null). */
const OptionalEntity = ({
  field,
  label,
  uid,
  name,
  helperText,
  setFieldValue,
  handleOpen,
}: {
  field: "player" | "possessor";
  label: string;
  uid: Uid | null;
  name: string;
  helperText: string;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => (
  <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
    <Box sx={{ flex: 1 }}>
      <EntitySelector
        uid={uid}
        name={name}
        label={label}
        helperText={helperText}
        onSearch={() =>
          handleOpen(
            field,
            (_key: string, result: any) => {
              if (!result?.lh_object_uid || !result?.lh_object_name) return;
              setFieldValue(field, result.lh_object_uid);
              setFieldValue(`${field}Name`, result.lh_object_name);
            },
            ANYTHING,
          )
        }
      />
    </Box>
    {uid !== null && (
      <IconButton
        size="small"
        onClick={() => {
          setFieldValue(field, null);
          setFieldValue(`${field}Name`, "");
        }}
        aria-label={`Clear the ${field}`}
        sx={{ mt: 3.5 }}
      >
        <CloseIcon fontSize="small" />
      </IconButton>
    )}
  </Box>
);

/**
 * The relations that require the new role, each on side 1 or side 2
 * (relation > 5944/5945 > role).
 */
const RequiringRelations = ({
  values,
  setFieldValue,
  handleOpen,
}: {
  values: Values;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => {
  const rows = values.requiring_relations;
  const names = values.requiringRelationNames;

  const pick = (index: number) =>
    handleOpen(
      "requiring_relation",
      (_key: string, result: any) => {
        if (!result?.lh_object_uid || !result?.lh_object_name) return;
        setFieldValue(
          `requiring_relations[${index}].relation`,
          result.lh_object_uid,
        );
        setFieldValue(
          `requiringRelationNames[${index}]`,
          result.lh_object_name,
        );
      },
      RELATION,
    );

  const remove = (index: number) => {
    const others = (_: unknown, i: number) => i !== index;
    setFieldValue("requiring_relations", rows.filter(others));
    setFieldValue("requiringRelationNames", names.filter(others));
  };

  return (
    <Stack spacing={1}>
      {rows.map((row, index) => (
        <Box
          key={index}
          sx={{ ...rowSx, display: "flex", alignItems: "center", gap: 1 }}
        >
          <Typography
            variant="body2"
            noWrap
            sx={{
              flex: 1,
              color: row.relation ? "text.primary" : "text.secondary",
            }}
          >
            {row.relation
              ? `${names[index] || row.relation} (${row.relation})`
              : "Pick a relation"}
          </Typography>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={row.position}
            onChange={(_, side: RequiredSide | null) => {
              if (side)
                setFieldValue(`requiring_relations[${index}].position`, side);
            }}
            sx={{ height: 28 }}
          >
            <ToggleButton
              value="role-1"
              sx={{ px: 1, py: 0, fontSize: "0.7rem" }}
            >
              Side 1
            </ToggleButton>
            <ToggleButton
              value="role-2"
              sx={{ px: 1, py: 0, fontSize: "0.7rem" }}
            >
              Side 2
            </ToggleButton>
          </ToggleButtonGroup>
          <IconButton
            size="small"
            onClick={() => pick(index)}
            aria-label={`Pick relation ${index + 1}`}
          >
            <SearchIcon fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            onClick={() => remove(index)}
            aria-label={`Remove relation ${index + 1}`}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Box>
      ))}
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon />}
          variant="outlined"
          onClick={() => {
            setFieldValue("requiring_relations", [
              ...rows,
              { relation: null, position: "role-1" },
            ]);
            setFieldValue("requiringRelationNames", [...names, ""]);
          }}
        >
          Add a relation
        </Button>
      </Box>
    </Stack>
  );
};

const KindOfRoleForm: React.FC<KindOfRoleFormProps> = ({
  handleOpen,
  collection,
}) => {
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>(
    "core",
  );

  // Fast feedback only; Clarity2 decides whether the model is complete.
  const validationSchema = z.object({
    name: z.string().min(1, "Name is required"),
    definitions: z.array(z.string().min(1, "Definition is required")),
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
  } = useClarity2Modelling("kind-of-role");

  const initialValues = kindOfRoleInitialValues(collection);

  const [submissionStatus, setSubmissionStatus] = useState<
    "none" | "success" | "error"
  >("none");

  const handleAccordionChange =
    (panel: string) => (_event: React.SyntheticEvent, isExpanded: boolean) => {
      setExpandedAccordion(isExpanded ? panel : false);
    };

  const handleSubmit = async (values: Values) => {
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

  const accordionSx = {
    border: "1px solid",
    borderColor: "divider",
    "&:before": { display: "none" },
  };

  const summary = (title: string, done: boolean, optional = false) => (
    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
      <Box
        sx={{ display: "flex", alignItems: "center", gap: 2, width: "100%" }}
      >
        <Typography variant="h6">{title}</Typography>
        {done && <CheckCircleIcon color="success" fontSize="small" />}
        {optional && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ ml: "auto", mr: 2 }}
          >
            Optional
          </Typography>
        )}
      </Box>
    </AccordionSummary>
  );

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Role
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A new kind of role, defined as a subtype of an existing one
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={initialValues}
        onSubmit={handleSubmit}
        validate={async (values) => {
          await validateForm(values);
          return getFormikErrors();
        }}
      >
        {({ values, setFieldValue }) => {
          const defined =
            values.name.trim() !== "" &&
            values.definitions.every((d) => d.trim() !== "");
          const played = values.player !== null || values.possessor !== null;
          const required = values.requiring_relations.length > 0;
          const hasAltNames =
            values.synonyms.length > 0 ||
            values.abbreviations.length > 0 ||
            values.codes.length > 0;

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    <Accordion
                      expanded={expandedAccordion === "core"}
                      onChange={handleAccordionChange("core")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Core Definition", defined)}
                      <AccordionDetails>
                        <Stack spacing={2}>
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
                                  "A kind of role, e.g. 'welding inspector'. A role of an aspect of something, e.g. 'pipe diameter', is made here too: supertype 'intrinsic aspect', played by 'diameter', possessor 'pipe'."
                                }
                              />
                            )}
                          </Field>
                          <SupertypeDefinitions
                            kindName={values.name}
                            supertypes={values.supertypes}
                            supertypeNames={values.supertypeNames}
                            definitions={values.definitions}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                            filter={ROLE}
                            kindOf="role"
                            example="that checks welds against their specification"
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "player"}
                      onChange={handleAccordionChange("player")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Player and Possessor", played, true)}
                      <AccordionDetails>
                        <Stack spacing={2}>
                          <OptionalEntity
                            field="player"
                            label="Played by"
                            uid={values.player}
                            name={values.playerName}
                            helperText="The kind that by definition plays this role, e.g. person for 'welding inspector'."
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                          <OptionalEntity
                            field="possessor"
                            label="Aspect of"
                            uid={values.possessor}
                            name={values.possessorName}
                            helperText="Only for a role of an aspect: what it is an aspect of, e.g. pipe for 'pipe diameter'. The player is then the aspect, e.g. diameter."
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "relations"}
                      onChange={handleAccordionChange("relations")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Requiring Relations", required, true)}
                      <AccordionDetails>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 1.5 }}
                        >
                          Relations that need this role on side 1 or side 2 of
                          their facts. Adding one changes that relation’s
                          definition for everyone who uses it.
                        </Typography>
                        <RequiringRelations
                          values={values}
                          setFieldValue={setFieldValue}
                          handleOpen={handleOpen}
                        />
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "altnames"}
                      onChange={handleAccordionChange("altnames")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Alternative Names", hasAltNames, true)}
                      <AccordionDetails>
                        <AlternativeNamesSection
                          values={values}
                          setFieldValue={setFieldValue}
                          inverses={false}
                        />
                      </AccordionDetails>
                    </Accordion>
                  </Stack>
                </Grid>

                {/* Right Column - Preview & Submit */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2} sx={{ position: "sticky", top: 20 }}>
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Form Status
                      </Typography>
                      <Stack spacing={1}>
                        {(
                          [
                            [defined, "Core Definition"],
                            [played, "Player and Possessor"],
                            [required, "Requiring Relations"],
                            [hasAltNames, "Alternative Names"],
                          ] as const
                        ).map(([done, label]) => (
                          <Box
                            key={label}
                            sx={{
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            {done ? (
                              <CheckCircleIcon
                                color="success"
                                fontSize="small"
                              />
                            ) : (
                              <InfoIcon color="disabled" fontSize="small" />
                            )}
                            <Typography variant="body2">{label}</Typography>
                          </Box>
                        ))}
                      </Stack>
                    </Paper>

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

                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      fullWidth
                      disabled={!canSubmit(values).ok}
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

                    {submissionStatus === "success" && (
                      <Alert severity="success">Created successfully!</Alert>
                    )}
                    {(submissionStatus === "error" || submitError) && (
                      <Alert severity="error">
                        {submitError || "Failed to create. Please try again."}
                      </Alert>
                    )}
                    <PreviewCheckNote
                      factCheck={factCheck}
                      validation={validation}
                    />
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

export default KindOfRoleForm;

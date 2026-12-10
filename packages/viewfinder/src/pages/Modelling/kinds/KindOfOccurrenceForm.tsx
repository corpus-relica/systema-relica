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
  MenuItem,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
  Psychology,
  Groups as GroupsIcon,
} from "@mui/icons-material";
import { z } from "zod";
import {
  DEFINING_INVOLVEMENTS,
  OCCURRENCE,
  Uid,
  definingInvolvement,
} from "@relica/types";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SupertypeDefinitions from "../ui/SupertypeDefinitions";
import DefiningAspects from "../ui/DefiningAspects";
import { PickField, Section, picked, rowSx } from "../ui/FormParts";
import type {
  DefiningInvolvementRow,
  KindOfOccurrenceFormValues,
} from "../payloads/kindOfOccurrence";
import { kindOfOccurrenceInitialValues } from "../payloads/kindOfOccurrence";

/**
 * Define Kind of Occurrence (#1114): a new subtype of an occurrence kind,
 * with its definition under each supertype, what every occurrence of it has
 * or involves by definition, and its other names. What it writes is in
 * docs/dev/modelling-expressions.md.
 */

type Values = KindOfOccurrenceFormValues;
type SetFieldValue = (field: string, value: any) => void;
type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
) => void;

interface KindOfOccurrenceFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

/**
 * Defining involvements (#1114): how every occurrence of the kind is
 * involved with a kind, by definition, e.g. "car washing is by definition
 * concerning a car". Each row shows the fact as it will read.
 */
const DefiningInvolvements = ({
  rows,
  kindName,
  onChange,
  handleOpen,
}: {
  rows: DefiningInvolvementRow[];
  kindName: string;
  onChange: (rows: DefiningInvolvementRow[]) => void;
  handleOpen: HandleOpen;
}) => {
  const update = (index: number, patch: Partial<DefiningInvolvementRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <Stack spacing={1}>
      {rows.map((row, index) => {
        const involvement =
          row.relation === null ? undefined : definingInvolvement(row.relation);
        return (
          <Box key={index} sx={rowSx}>
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              <TextField
                select
                size="small"
                label="Involved as"
                value={row.relation || ""}
                onChange={(e) =>
                  update(index, { relation: e.target.value || null })
                }
                sx={{ minWidth: 150 }}
              >
                {DEFINING_INVOLVEMENTS.map((i) => (
                  <MenuItem key={i.relation} value={i.relation}>
                    {i.involvedAs}
                  </MenuItem>
                ))}
              </TextField>
              <PickField
                uid={row.kind}
                name={row.kindName}
                placeholder="Pick the kind involved (e.g. car)"
                onSearch={() =>
                  handleOpen(
                    `defining_involvements_${index}_kind`,
                    (_key: string, result: any) => {
                      const kind = picked(result);
                      if (kind) {
                        update(index, { kind: kind.uid, kindName: kind.name });
                      }
                    },
                  )
                }
              />
              <IconButton
                size="small"
                onClick={() => onChange(rows.filter((_, i) => i !== index))}
                aria-label={`Remove involvement ${index + 1}`}
                sx={{ p: 0.5 }}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
            {involvement && (
              <Typography
                variant="caption"
                color="text.secondary"
                display="block"
                sx={{ mt: 0.5 }}
              >
                Reads: “{kindName.trim() || "this occurrence"}{" "}
                {involvement.phrase} {row.kindName || "…"}”
              </Typography>
            )}
          </Box>
        );
      })}
      <Button
        size="small"
        startIcon={<AddIcon />}
        onClick={() =>
          onChange([...rows, { relation: null, kind: null, kindName: "" }])
        }
        sx={{ justifyContent: "flex-start" }}
      >
        Add
      </Button>
    </Stack>
  );
};

/** A list of names, each on its own line, e.g. the noun forms. */
const NameList = ({
  field,
  label,
  example,
  values,
  setFieldValue,
}: {
  field: "noun_forms" | "active_forms";
  label: string;
  example: string;
  values: Values;
  setFieldValue: SetFieldValue;
}) => {
  const names = values[field];
  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom>
        {label}
      </Typography>
      <Stack spacing={1} sx={{ mb: 1 }}>
        {names.map((name, index) => (
          <Box key={index} sx={{ display: "flex", gap: 1 }}>
            <TextField
              size="small"
              value={name}
              onChange={(e) => {
                const next = [...names];
                next[index] = e.target.value;
                setFieldValue(field, next);
              }}
              placeholder={`e.g. ${example}`}
              fullWidth
            />
            <IconButton
              size="small"
              onClick={() =>
                setFieldValue(
                  field,
                  names.filter((_, i) => i !== index),
                )
              }
              aria-label={`Remove ${label} ${index + 1}`}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
        ))}
      </Stack>
      <Button
        size="small"
        startIcon={<AddIcon />}
        variant="outlined"
        onClick={() => setFieldValue(field, [...names, ""])}
      >
        Add
      </Button>
    </Box>
  );
};

const KindOfOccurrenceForm: React.FC<KindOfOccurrenceFormProps> = ({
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
  } = useClarity2Modelling("kind-of-occurrence");

  const initialValues = kindOfOccurrenceInitialValues(collection);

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
          Define Kind of Occurrence
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A new kind of occurrence, defined as a subtype of an existing one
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
          const byDefinition =
            values.defining_aspects.length > 0 ||
            values.defining_involvements.length > 0;
          const named = [
            values.synonyms,
            values.abbreviations,
            values.codes,
            values.noun_forms,
            values.active_forms,
          ].some((names) => names.some((n) => n.trim() !== ""));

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
                                  "e.g. 'car washing'"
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
                            filter={OCCURRENCE}
                            kindOf="occurrence"
                            example="that removes dirt from a car"
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "defining"}
                      onChange={handleAccordionChange("defining")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("By Definition", byDefinition, true)}
                      <AccordionDetails>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 1.5 }}
                        >
                          What every one of them has or involves, by definition.
                          What they only can involve is knowledge: add it as a
                          binary fact.
                        </Typography>
                        <Stack spacing={2}>
                          <Section
                            icon={Psychology}
                            title="Defining aspects"
                            description="An aspect whose value every one of them has, e.g. operating principle: hydraulic"
                            count={values.defining_aspects.length}
                          >
                            <DefiningAspects
                              rows={values.defining_aspects}
                              kindName={values.name}
                              onChange={(rows) =>
                                setFieldValue("defining_aspects", rows)
                              }
                              handleOpen={handleOpen}
                            />
                          </Section>
                          <Section
                            icon={GroupsIcon}
                            title="Defining involvements"
                            description="What every one of them involves, and how: the thing it's done to, its performer, facilitator, mechanism or output"
                            count={values.defining_involvements.length}
                          >
                            <DefiningInvolvements
                              rows={values.defining_involvements}
                              kindName={values.name}
                              onChange={(rows) =>
                                setFieldValue("defining_involvements", rows)
                              }
                              handleOpen={handleOpen}
                            />
                          </Section>
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "names"}
                      onChange={handleAccordionChange("names")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Other Names", named, true)}
                      <AccordionDetails>
                        <Stack spacing={2}>
                          <AlternativeNamesSection
                            values={values}
                            setFieldValue={setFieldValue}
                            inverses={false}
                          />
                          <Paper sx={{ p: 3 }}>
                            <Typography variant="h6" gutterBottom>
                              Name Forms
                            </Typography>
                            <Typography
                              variant="body2"
                              color="text.secondary"
                              sx={{ mb: 1.5 }}
                            >
                              The other forms of an occurrence&apos;s name:
                              “turn” is a noun form of “turning”, “acceptance
                              testing” an active form of “acceptance test”.
                            </Typography>
                            <Grid container spacing={3}>
                              <Grid item xs={12} sm={6}>
                                <NameList
                                  field="noun_forms"
                                  label="Noun forms"
                                  example="car wash"
                                  values={values}
                                  setFieldValue={setFieldValue}
                                />
                              </Grid>
                              <Grid item xs={12} sm={6}>
                                <NameList
                                  field="active_forms"
                                  label="Active forms"
                                  example="washing a car"
                                  values={values}
                                  setFieldValue={setFieldValue}
                                />
                              </Grid>
                            </Grid>
                          </Paper>
                        </Stack>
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
                            [byDefinition, "By Definition"],
                            [named, "Other Names"],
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
                      {isSubmitting
                        ? "Creating..."
                        : "Create Kind of Occurrence"}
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

export default KindOfOccurrenceForm;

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
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  CheckCircle as CheckCircleIcon,
  Info as InfoIcon,
  Add as AddIcon,
  Delete as DeleteIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SuggestDefinition from "../ui/SuggestDefinition";
import SupertypeDefinitions from "../ui/SupertypeDefinitions";
import type { KindOfAspectFormValues } from "../payloads/kindOfAspect";
import { kindOfAspectInitialValues } from "../payloads/kindOfAspect";
import { fullDefinition } from "../payloads/definitions";

/**
 * Define Kind of Aspect (#1111): a new subtype of an aspect kind, with its
 * definition under each supertype, and optionally its values and
 * alternative names. What it writes is in docs/dev/modelling-expressions.md.
 */

// The supertype picker opens on aspect; Clarity2 refuses roles and
// information kinds, which are in that cone too.
const ASPECT = 790229;

type Values = KindOfAspectFormValues;
type SetFieldValue = (field: string, value: any) => void;

interface KindOfAspectFormProps {
  handleOpen: (key: string, setFieldValue: any, filter?: number) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const rowSx = {
  p: 1,
  borderRadius: 1,
  border: "1px solid",
  borderColor: "divider",
};

/**
 * The values of the new aspect kind (#1111): each becomes a qualification of
 * it (value > 1726 > the aspect), with an optional "that …" definition. The
 * aspect isn't in the DB yet, so ✨ Suggest asks under it by name, with the
 * first supertype for context.
 */
const AspectValues = ({
  values,
  setFieldValue,
}: {
  values: Values;
  setFieldValue: SetFieldValue;
}) => {
  // Why NOUS proposed no definition for a row, when it didn't.
  const [notes, setNotes] = useState<Record<number, string | null>>({});
  const aspectName = values.name.trim();
  const first = values.supertypes.findIndex(Boolean);
  const rows = values.values;

  return (
    <Stack spacing={1.5}>
      {rows.map((row, index) => {
        const full = fullDefinition(aspectName, row.definition);
        return (
          <Box key={index} sx={rowSx}>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                fullWidth
                label={`Value ${index + 1}`}
                placeholder='e.g. "ripe"'
                value={row.name}
                onChange={(e) =>
                  setFieldValue(`values[${index}].name`, e.target.value)
                }
              />
              <IconButton
                size="small"
                onClick={() => {
                  setFieldValue(
                    "values",
                    rows.filter((_, i) => i !== index)
                  );
                  setNotes({});
                }}
                aria-label={`Remove value ${index + 1}`}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
            <TextField
              size="small"
              fullWidth
              multiline
              sx={{ mt: 1 }}
              label={`Definition of "${
                row.name.trim() || `value ${index + 1}`
              }" (optional)`}
              value={row.definition}
              onChange={(e) =>
                setFieldValue(`values[${index}].definition`, e.target.value)
              }
              helperText={
                notes[index] ||
                (full
                  ? `Full definition: ${full}`
                  : 'e.g. "that is not yet ready to eat"')
              }
              InputProps={{
                endAdornment: (
                  <SuggestDefinition
                    supertypeUid={first >= 0 ? values.supertypes[first] : 0}
                    kindName={row.name}
                    newSupertype={{
                      name: values.name,
                      definition: values.definitions[first] ?? "",
                    }}
                    onSuggest={(clause) =>
                      setFieldValue(`values[${index}].definition`, clause)
                    }
                    onNote={(note) =>
                      setNotes((all) => ({ ...all, [index]: note }))
                    }
                  />
                ),
              }}
            />
          </Box>
        );
      })}
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon />}
          variant="outlined"
          onClick={() =>
            setFieldValue("values", [...rows, { name: "", definition: "" }])
          }
        >
          Add a value
        </Button>
      </Box>
    </Stack>
  );
};

const KindOfAspectForm: React.FC<KindOfAspectFormProps> = ({
  handleOpen,
  collection,
}) => {
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>(
    "core"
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
  } = useClarity2Modelling("kind-of-aspect");

  const initialValues = kindOfAspectInitialValues(collection);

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

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Aspect
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A new kind of aspect (a property, quality or characteristic), defined
          as a subtype of an existing one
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
                    {/* Core Definition */}
                    <Accordion
                      expanded={expandedAccordion === "core"}
                      onChange={handleAccordionChange("core")}
                      elevation={0}
                      sx={accordionSx}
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
                          {defined && (
                            <CheckCircleIcon color="success" fontSize="small" />
                          )}
                        </Box>
                      </AccordionSummary>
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
                                  "A kind of aspect, e.g. 'internal diameter'. 'Pipe diameter' is different: it isn't a kind of diameter but a role, the diameter in its role as an aspect of a pipe. Make it with Define Kind of Role."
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
                            filter={ASPECT}
                            kindOf="aspect"
                            example="that is measured on the inside of a tube"
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    {/* Values */}
                    <Accordion
                      expanded={expandedAccordion === "values"}
                      onChange={handleAccordionChange("values")}
                      elevation={0}
                      sx={accordionSx}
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
                          <Typography variant="h6">Values</Typography>
                          {values.values.length > 0 && (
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
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 1.5 }}
                        >
                          Values this aspect can take, e.g. “ripe” for ripeness.
                          Each becomes a qualification of the new aspect.
                        </Typography>
                        <AspectValues
                          values={values}
                          setFieldValue={setFieldValue}
                        />
                      </AccordionDetails>
                    </Accordion>

                    {/* Alternative Names */}
                    <Accordion
                      expanded={expandedAccordion === "altnames"}
                      onChange={handleAccordionChange("altnames")}
                      elevation={0}
                      sx={accordionSx}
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
                          inverses={false}
                        />
                      </AccordionDetails>
                    </Accordion>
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
                        {(
                          [
                            [defined, "Core Definition"],
                            [values.values.length > 0, "Values"],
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
                      disabled={!canSubmit(values).ok}
                      startIcon={
                        isSubmitting ? (
                          <CircularProgress size={20} color="inherit" />
                        ) : (
                          <AutoAwesomeIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Creating..." : "Create Kind of Aspect"}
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

export default KindOfAspectForm;

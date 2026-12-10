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
  Psychology,
  Subject as SubjectIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SupertypeDefinitions from "../ui/SupertypeDefinitions";
import DefiningAspects from "../ui/DefiningAspects";
import { PickField, Section, picked, rowSx } from "../ui/FormParts";
import type { KindOfInformationFormValues } from "../payloads/kindOfInformation";
import { kindOfInformationInitialValues } from "../payloads/kindOfInformation";
import { article } from "../payloads/definitions";
import { INFORMATION, type Uid } from "@relica/types";

/**
 * Define Kind of Information (#1116): a new subtype of an information kind,
 * with its definition under each supertype, what every piece of it is about
 * and which aspects it has by definition, and its other names. What it
 * writes is in docs/dev/modelling-expressions.md.
 */

type Values = KindOfInformationFormValues;
type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
) => void;

interface KindOfInformationFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

/**
 * What every piece of the new kind is about, by definition (#1116): "an
 * incident report is by definition information about an incident". Any
 * kind can be picked; Clarity2 refuses an individual.
 */
const About = ({
  about,
  aboutNames,
  kindName,
  setFieldValue,
  handleOpen,
}: {
  about: (Uid | null)[];
  aboutNames: string[];
  kindName: string;
  setFieldValue: (field: string, value: any) => void;
  handleOpen: HandleOpen;
}) => {
  const set = (uids: (Uid | null)[], names: string[]) => {
    setFieldValue("about", uids);
    setFieldValue("aboutNames", names);
  };

  return (
    <Stack spacing={1}>
      {about.map((uid, index) => (
        <Box key={index} sx={rowSx}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <PickField
              uid={uid}
              name={aboutNames[index] ?? ""}
              placeholder="Pick what it is about (e.g. incident)"
              onSearch={() =>
                handleOpen(`about_${index}`, (_key: string, result: any) => {
                  const subject = picked(result);
                  if (subject) {
                    set(
                      about.map((u, i) => (i === index ? subject.uid : u)),
                      about.map((_, i) =>
                        i === index ? subject.name : aboutNames[i] ?? "",
                      ),
                    );
                  }
                })
              }
            />
            <IconButton
              size="small"
              onClick={() =>
                set(
                  about.filter((_, i) => i !== index),
                  aboutNames.filter((_, i) => i !== index),
                )
              }
              aria-label={`Remove subject ${index + 1}`}
              sx={{ p: 0.5 }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
          <Typography
            variant="caption"
            color="text.secondary"
            display="block"
            sx={{ mt: 0.5 }}
          >
            Reads: “{kindName.trim() || "this information"} is by definition
            information about{" "}
            {aboutNames[index]
              ? `${article(aboutNames[index])} ${aboutNames[index]}`
              : "…"}
            ”
          </Typography>
        </Box>
      ))}
      <Button
        size="small"
        startIcon={<AddIcon />}
        onClick={() => set([...about, null], [...aboutNames, ""])}
        sx={{ justifyContent: "flex-start" }}
      >
        Add
      </Button>
    </Stack>
  );
};

const KindOfInformationForm: React.FC<KindOfInformationFormProps> = ({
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
  } = useClarity2Modelling("kind-of-information");

  const initialValues = kindOfInformationInitialValues(collection);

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
          Define Kind of Information
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A new kind of information, defined as a subtype of an existing one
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
            values.about.length > 0 || values.defining_aspects.length > 0;
          const named = [
            values.synonyms,
            values.abbreviations,
            values.codes,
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
                                  "e.g. 'incident report'"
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
                            filter={INFORMATION}
                            kindOf="information"
                            example="that describes an incident: what happened, and what was done about it"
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
                          What every piece of information of this kind is about
                          or has, by definition. What it only can have is
                          knowledge: add it as a binary fact.
                        </Typography>
                        <Stack spacing={2}>
                          <Section
                            icon={SubjectIcon}
                            title="About"
                            description="What it is about, e.g. an incident report is about an incident"
                            count={values.about.length}
                          >
                            <About
                              about={values.about}
                              aboutNames={values.aboutNames}
                              kindName={values.name}
                              setFieldValue={setFieldValue}
                              handleOpen={handleOpen}
                            />
                          </Section>
                          <Section
                            icon={Psychology}
                            title="Defining aspects"
                            description="An aspect whose value every one of them has, e.g. confidentiality: confidential"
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
                        : "Create Kind of Information"}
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

export default KindOfInformationForm;

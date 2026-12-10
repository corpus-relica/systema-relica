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
  Close as CloseIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import { useRequiredRoles } from "../../../components/SelectionDetails/hooks/useRequiredRoles";
import { EntitySelector } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SupertypeDefinitions from "../ui/SupertypeDefinitions";
import type { KindOfRelationFormValues } from "../payloads/kindOfRelation";
import { kindOfRelationInitialValues } from "../payloads/kindOfRelation";
import { RELATION, ROLE, type Uid } from "@relica/types";

/**
 * Define Kind of Relation (#1113): a new subtype of a relation kind, with its
 * definition under each supertype, how a fact with it reads (forward and
 * backwards; these are its alternative names) and the roles it narrows. It
 * inherits the roles it doesn't narrow. What it writes is in
 * docs/dev/modelling-expressions.md.
 */

type Values = KindOfRelationFormValues;
type SetFieldValue = (field: string, value: any) => void;
type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
) => void;
type Side = 1 | 2;

interface KindOfRelationFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

/** The role one supertype passes down on a side, as a line of text. */
const InheritedRole = ({
  uid,
  name,
  side,
}: {
  uid: Uid;
  name: string;
  side: Side;
}) => {
  const { data, isLoading } = useRequiredRoles(uid);
  const role = side === 1 ? data?.role1 : data?.role2;
  return (
    <Typography variant="caption" color="text.secondary" display="block">
      {isLoading
        ? `${name}: …`
        : `${name} requires ${role ? `“${role.name}”` : "no role"} here`}
    </Typography>
  );
};

/**
 * One side's role: empty keeps the inherited role; a pick narrows it and
 * must be a kind of it (Clarity2 checks).
 */
const RoleSide = ({
  side,
  values,
  setFieldValue,
  handleOpen,
}: {
  side: Side;
  values: Values;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => {
  const field = side === 1 ? "role1" : "role2";
  const nameField = side === 1 ? "role1Name" : "role2Name";
  const uid = values[field];
  const name = values[nameField];
  const supertypes = values.supertypes
    .map((st, i) => ({ uid: st, name: values.supertypeNames[i] || `${st}` }))
    .filter((st): st is { uid: Uid; name: string } => st.uid !== null);

  return (
    <Box>
      <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
        <Box sx={{ flex: 1 }}>
          <EntitySelector
            uid={uid}
            name={name}
            label={`Role-${side}`}
            helperText={
              uid
                ? `Narrows the inherited role on side ${side}`
                : `Empty: keeps the inherited role on side ${side}`
            }
            onSearch={() =>
              handleOpen(
                field,
                (_key: string, result: any) => {
                  if (!result?.lh_object_uid || !result?.lh_object_name) return;
                  setFieldValue(field, result.lh_object_uid);
                  setFieldValue(nameField, result.lh_object_name);
                },
                ROLE,
              )
            }
          />
        </Box>
        {uid !== null && (
          <IconButton
            size="small"
            onClick={() => {
              setFieldValue(field, null);
              setFieldValue(nameField, "");
            }}
            aria-label={`Clear role-${side}`}
            sx={{ mt: 3.5 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        )}
      </Box>
      <Box sx={{ mt: 0.5, ml: 1.5 }}>
        {supertypes.map((st) => (
          <InheritedRole key={st.uid} uid={st.uid} name={st.name} side={side} />
        ))}
      </Box>
    </Box>
  );
};

/** A list of phrases, each on its own line, e.g. "has as inspector". */
const PhraseList = ({
  field,
  label,
  example,
  values,
  setFieldValue,
}: {
  field: "forwardPhrases" | "inversePhrases";
  label: string;
  example: string;
  values: Values;
  setFieldValue: SetFieldValue;
}) => {
  const phrases = values[field];
  return (
    <Box>
      <Typography variant="subtitle2" gutterBottom>
        {label}
      </Typography>
      <Stack spacing={1} sx={{ mb: 1 }}>
        {phrases.map((phrase, index) => (
          <Box key={index} sx={{ display: "flex", gap: 1 }}>
            <TextField
              size="small"
              value={phrase}
              onChange={(e) => {
                const next = [...phrases];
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
                  phrases.filter((_, i) => i !== index),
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
        onClick={() => setFieldValue(field, [...phrases, ""])}
      >
        Add a phrase
      </Button>
    </Box>
  );
};

const KindOfRelationForm: React.FC<KindOfRelationFormProps> = ({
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
  } = useClarity2Modelling("kind-of-relation");

  const initialValues = kindOfRelationInitialValues(collection);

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
          Define Kind of Relation
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A new kind of relation, defined as a subtype of an existing one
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
          const readable =
            values.forwardPhrases.some((p) => p.trim() !== "") &&
            values.inversePhrases.some((p) => p.trim() !== "");
          const narrowed = values.role1 !== null || values.role2 !== null;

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
                                  "A noun phrase, e.g. 'involvement as inspector'. How a fact with it reads goes under Reads As."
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
                            filter={RELATION}
                            kindOf="relation"
                            example="that indicates that the performer checks the result against a specification"
                          />
                        </Stack>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "phrases"}
                      onChange={handleAccordionChange("phrases")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Reads As", readable, true)}
                      <AccordionDetails>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 1.5 }}
                        >
                          How a fact with this relation reads, from side 1 to
                          side 2 and back: “the welding has as inspector Bob”,
                          “Bob is inspector in the welding”. Without them, a
                          fact can only be read with the relation’s name. These
                          are the relation’s alternative names: a synonym goes
                          under Reads as.
                        </Typography>
                        <Grid container spacing={3}>
                          <Grid item xs={12} sm={6}>
                            <PhraseList
                              field="forwardPhrases"
                              label="Reads as"
                              example="has as inspector"
                              values={values}
                              setFieldValue={setFieldValue}
                            />
                          </Grid>
                          <Grid item xs={12} sm={6}>
                            <PhraseList
                              field="inversePhrases"
                              label="Reads backwards as"
                              example="is inspector in"
                              values={values}
                              setFieldValue={setFieldValue}
                            />
                          </Grid>
                        </Grid>
                      </AccordionDetails>
                    </Accordion>

                    <Accordion
                      expanded={expandedAccordion === "roles"}
                      onChange={handleAccordionChange("roles")}
                      elevation={0}
                      sx={accordionSx}
                    >
                      {summary("Roles", narrowed, true)}
                      <AccordionDetails>
                        <Typography
                          variant="body2"
                          color="text.secondary"
                          sx={{ mb: 1.5 }}
                        >
                          The relation inherits both roles from its supertype.
                          Pick a role only to narrow one: it must be a kind of
                          the role it replaces, e.g. inspector for performer.
                        </Typography>
                        <Stack spacing={2}>
                          <RoleSide
                            side={1}
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                          <RoleSide
                            side={2}
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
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
                            [readable, "Reads As"],
                            [narrowed, "Roles"],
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
                      {isSubmitting ? "Creating..." : "Create Kind of Relation"}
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

export default KindOfRelationForm;

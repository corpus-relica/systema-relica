import React, { useState } from "react";
import { Formik, Form, FormikHelpers } from "formik";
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
} from "@mui/material";
import { AutoAwesome as AutoAwesomeIcon } from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, picked } from "../ui/FormParts";
import { AspectValueFields } from "../ui/AspectValueFields";
import { INFORMATION_AND_ROLES, PickerOptions } from "../pickerSettings";
import type { IndividualAspectFormValues } from "../payloads/individualAspect";
import {
  emptyAspectValue,
  individualAspectInitialValues,
  suggestedIndividualAspectName,
} from "../payloads/individualAspect";
import { ASPECT, type Uid } from "@relica/types";

/**
 * Individual Aspect (#1118): one aspect of one individual, with its value if
 * known, e.g. "Marc's phone-mass", 0.21 kg, or "Marc's phone-colour", teal.
 * The aspect is an individual of its own: classified under the aspect kind,
 * possessed by the owner and valued, as `addQualifiedAspect` and
 * `addQuantitativeAspect` write it (docs/dev/modelling-expressions.md,
 * "Aspects of individuals").
 *
 * - The owner is any individual: a physical object, a state, an activity…
 * - The kind picker lists aspects minus kinds of information and roles,
 *   without values; Clarity2 refuses those as well.
 * - The name is suggested as "<owner>-<kind>" until it is edited.
 */

type Values = IndividualAspectFormValues;

interface IndividualAspectFormProps {
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: Uid | null,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const IndividualAspectForm: React.FC<IndividualAspectFormProps> = ({
  handleOpen,
  collection,
}) => {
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
  } = useClarity2Modelling("individual-aspect");

  const [created, setCreated] = useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { resetForm }: FormikHelpers<Values>,
  ) => {
    try {
      clearErrors();
      setCreated(null);
      await submitModel(values);
      setCreated(`Created "${values.name.trim()}".`);
      resetForm({ values: individualAspectInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Individual Aspect
        </Typography>
        <Typography variant="body2" color="text.secondary">
          One aspect of one individual, with its value if known: the mass of
          Marc’s phone, 0.21 kg, or its colour, teal.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={individualAspectInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue, setValues }) => {
          /**
           * A new owner or kind updates the suggested name, unless the name
           * was edited; a new kind also drops the quality, which belonged to
           * the old one.
           */
          const pick = (
            patch: Partial<Pick<Values, "possessor" | "possessorName">> &
              Partial<Pick<Values, "kind" | "kindName">>,
          ) => {
            setCreated(null);
            const next = { ...values, ...patch };
            const before = suggestedIndividualAspectName(
              values.possessorName,
              values.kindName,
            );
            const name =
              !values.name.trim() || values.name === before
                ? suggestedIndividualAspectName(
                    next.possessorName,
                    next.kindName,
                  )
                : values.name;
            const value =
              "kind" in patch && patch.kind !== values.kind
                ? { ...emptyAspectValue(), mode: values.value.mode }
                : values.value;
            setValues({ ...next, name, value });
          };

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Owner
                      </Typography>
                      <PickField
                        uid={values.possessor}
                        name={values.possessorName}
                        placeholder="Pick the individual that has it (e.g. Marc's phone)"
                        onSearch={() =>
                          handleOpen(
                            "possessor",
                            (_key: string, result: any) => {
                              const owner = picked(result);
                              if (owner)
                                pick({
                                  possessor: owner.uid,
                                  possessorName: owner.name,
                                });
                            },
                            undefined,
                            "",
                            { picker: "individuals" },
                          )
                        }
                      />
                    </Paper>

                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Kind of aspect
                      </Typography>
                      <PickField
                        uid={values.kind}
                        name={values.kindName}
                        placeholder="Pick the kind of aspect (e.g. mass, colour)"
                        onSearch={() =>
                          handleOpen(
                            "kind",
                            (_key: string, result: any) => {
                              const kind = picked(result);
                              if (kind)
                                pick({ kind: kind.uid, kindName: kind.name });
                            },
                            ASPECT,
                            "",
                            // A kind is picked, never a value (#1123).
                            {
                              exclude: INFORMATION_AND_ROLES,
                              withoutValues: true,
                            },
                          )
                        }
                      />
                    </Paper>

                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Value
                      </Typography>
                      <AspectValueFields
                        kind={values.kind}
                        kindName={values.kindName}
                        value={values.value}
                        onChange={(value) => {
                          setCreated(null);
                          setFieldValue("value", value);
                        }}
                        handleOpen={handleOpen}
                      />
                    </Paper>

                    <Paper sx={{ p: 2 }}>
                      <TextField
                        size="small"
                        fullWidth
                        label="Name of the aspect"
                        value={values.name}
                        onChange={(e) => {
                          setCreated(null);
                          setFieldValue("name", e.target.value);
                        }}
                        placeholder="e.g. Marc's phone-mass"
                        helperText="Suggested from the owner and the kind; you can change it"
                      />
                    </Paper>
                  </Stack>
                </Grid>

                <Grid item xs={12} lg={6}>
                  <Stack spacing={2} sx={{ position: "sticky", top: 20 }}>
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
                      {isSubmitting ? "Creating..." : "Create aspect"}
                    </Button>

                    {created && <Alert severity="success">{created}</Alert>}
                    {submitError && (
                      <Alert severity="error">{submitError}</Alert>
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

export default IndividualAspectForm;

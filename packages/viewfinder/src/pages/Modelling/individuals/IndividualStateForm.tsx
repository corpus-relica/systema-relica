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
import { AspectRows } from "../ui/AspectRows";
import type { PickerOptions } from "../pickerSettings";
import type { IndividualStateFormValues } from "../payloads/individualState";
import {
  individualStateInitialValues,
  suggestedIndividualStateName,
} from "../payloads/individualState";
import { renamedAspectRows } from "../payloads/aspectRows";

/**
 * Individual State (#1120): one physical object is in a state of one kind,
 * e.g. demoKettle is in a Hot State, as `enterState` writes it: the state
 * classified under its kind, and `object > 5448 "is in state" > state`
 * (docs/dev/modelling-expressions.md, "States").
 *
 * - The object is an individual physical object: only physical objects can
 *   be in a state.
 * - The kind picker lists kinds of state minus occurrences, without values;
 *   Clarity2 refuses those as well.
 * - The name is suggested as "<object> - <kind>" until it is edited.
 * - Each aspect is a new aspect individual the state has, as on Individual
 *   Physical Object (#1117): what holds while the object is in the state,
 *   e.g. its temperature, 100 degC.
 * - No time and no order: how states are timed and ordered is #1191.
 */

const PHYSICAL_OBJECT = 730044;
const STATE = 790123;
const OCCURRENCE = 193671;

type Values = IndividualStateFormValues;

interface IndividualStateFormProps {
  handleOpen: (
    key: string,
    setFieldValue: any,
    filter?: number,
    textFilter?: string,
    options?: PickerOptions,
  ) => void;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

const IndividualStateForm: React.FC<IndividualStateFormProps> = ({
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
  } = useClarity2Modelling("individual-state");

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
      resetForm({ values: individualStateInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Individual State
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A physical object is in a state of some kind, with what holds while it
          is: demoKettle is in a Hot State, at 100 degC.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={individualStateInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue, setValues }) => {
          /**
           * A new object or kind updates the suggested name, unless the name
           * was edited; aspect names that follow the state's name follow it.
           */
          const pick = (
            patch: Partial<Pick<Values, "object" | "objectName">> &
              Partial<Pick<Values, "kind" | "kindName">>,
          ) => {
            setCreated(null);
            const next = { ...values, ...patch };
            const before = suggestedIndividualStateName(
              values.objectName,
              values.kindName,
            );
            const name =
              !values.name.trim() || values.name === before
                ? suggestedIndividualStateName(next.objectName, next.kindName)
                : values.name;
            setValues({
              ...next,
              name,
              aspects: renamedAspectRows(values.aspects, values.name, name),
            });
          };

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Object
                      </Typography>
                      <PickField
                        uid={values.object}
                        name={values.objectName}
                        placeholder="Pick the physical object that is in the state (e.g. demoKettle)"
                        onSearch={() =>
                          handleOpen(
                            "object",
                            (_key: string, result: any) => {
                              const object = picked(result);
                              if (object)
                                pick({
                                  object: object.uid,
                                  objectName: object.name,
                                });
                            },
                            PHYSICAL_OBJECT,
                            "",
                            { picker: "individuals" },
                          )
                        }
                      />
                    </Paper>

                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        Kind of state
                      </Typography>
                      <PickField
                        uid={values.kind}
                        name={values.kindName}
                        placeholder="Pick the kind of state (e.g. Hot State)"
                        onSearch={() =>
                          handleOpen(
                            "kind",
                            (_key: string, result: any) => {
                              const kind = picked(result);
                              if (kind)
                                pick({ kind: kind.uid, kindName: kind.name });
                            },
                            STATE,
                            "",
                            // An occurrence is a kind of state in Gellish,
                            // but not a state something is in (#1120).
                            { exclude: [OCCURRENCE], withoutValues: true },
                          )
                        }
                      />
                    </Paper>

                    <Paper sx={{ p: 2 }}>
                      <Stack spacing={2}>
                        <TextField
                          size="small"
                          fullWidth
                          label="Name of the state"
                          value={values.name}
                          onChange={(e) => {
                            setCreated(null);
                            setValues({
                              ...values,
                              name: e.target.value,
                              aspects: renamedAspectRows(
                                values.aspects,
                                values.name,
                                e.target.value,
                              ),
                            });
                          }}
                          placeholder="e.g. demoKettle - Hot State"
                          helperText="Suggested from the object and the kind; you can change it"
                        />
                        <TextField
                          size="small"
                          fullWidth
                          multiline
                          label="Description (optional)"
                          value={values.description}
                          onChange={(e) => {
                            setCreated(null);
                            setFieldValue("description", e.target.value);
                          }}
                          placeholder="e.g. Just boiled for tea"
                        />
                      </Stack>
                    </Paper>

                    <AspectRows
                      rows={values.aspects}
                      ownerName={values.name}
                      onChange={(aspects) => {
                        setCreated(null);
                        setFieldValue("aspects", aspects);
                      }}
                      handleOpen={handleOpen}
                      description="What holds while it is in this state, with its value if known: temperature 100 degC. Each is a new aspect of this state."
                      namePlaceholder="e.g. demoKettle - Hot State-temperature"
                    />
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
                      {isSubmitting ? "Creating..." : "Create state"}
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

export default IndividualStateForm;

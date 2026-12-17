import React, { useState } from "react";
import { Formik, Form, FormikHelpers } from "formik";
import {
  Box,
  Typography,
  Paper,
  Grid,
  Button,
  Alert,
  CircularProgress,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import { AccessTime as TimeIcon } from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { NewPeriodFields, TimeField } from "../ui/PeriodFields";
import type { TemporalEntityFormValues } from "../payloads/temporalEntity";
import { temporalEntityInitialValues } from "../payloads/temporalEntity";
import { existingPeriodPoints } from "../../../hooks/modellingPreview";
import type { Uid } from "@relica/types";

/**
 * Create Temporal Entity (#1126): one point in time, or one standalone
 * period in time, written as the methods write them (docs/dev/
 * modelling-expressions.md "Temporal").
 *
 * - A point is one moment. It is named after its time in milliseconds, as
 *   `findOrCreatePoint` names points, so the methods and the other forms
 *   find it again; one that already exists is refused.
 * - A period begins at one point and, once it has an end, terminates at
 *   another; its points are reused when they exist. The period an
 *   occurrence happens during is made on Individual Occurrence.
 */

type Values = TemporalEntityFormValues;

interface CreateTemporalEntityProps {
  handleOpen: unknown;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const CreateTemporalEntity: React.FC<CreateTemporalEntityProps> = ({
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
  } = useClarity2Modelling("temporal-entity");

  const [created, setCreated] = useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { resetForm }: FormikHelpers<Values>,
  ) => {
    const name = previewFacts[0]?.lh_object_name;
    try {
      clearErrors();
      setCreated(null);
      await submitModel(values);
      setCreated(name ? `Created "${name}".` : "Created.");
      resetForm({
        values: {
          ...temporalEntityInitialValues(values.collection),
          type: values.type,
        },
      });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Create Temporal Entity
        </Typography>
        <Typography variant="body2" color="text.secondary">
          A point in time (one moment) or a period in time, which begins at one
          point and ends at another. Both are named after their times, as the
          methods name them. The period an occurrence happens during is made on
          Individual Occurrence.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={temporalEntityInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setValues }) => {
          const set = (patch: Partial<Values>) => {
            setCreated(null);
            setValues({ ...values, ...patch });
          };
          const isPoint = values.type === "point";

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Paper sx={{ p: 2 }}>
                    <Stack spacing={2}>
                      <Box
                        sx={{ display: "flex", alignItems: "center", gap: 1 }}
                      >
                        <TimeIcon color="action" />
                        <ToggleButtonGroup
                          size="small"
                          exclusive
                          value={values.type}
                          onChange={(_event, type) => type && set({ type })}
                          aria-label="Point or period"
                        >
                          <ToggleButton value="point">
                            Point in time
                          </ToggleButton>
                          <ToggleButton value="period">
                            Period in time
                          </ToggleButton>
                        </ToggleButtonGroup>
                      </Box>

                      {isPoint ? (
                        <>
                          <TimeField
                            label="At"
                            required
                            value={values.start}
                            onChange={(start) => set({ start })}
                          />
                          <Typography variant="caption" color="text.secondary">
                            The point is named after its time in milliseconds,
                            as the methods name points. Times are in your time
                            zone.
                          </Typography>
                        </>
                      ) : (
                        <NewPeriodFields
                          start={values.start}
                          end={values.end}
                          onChange={(times) => set(times)}
                          existing={
                            isPreviewLoading
                              ? undefined
                              : existingPeriodPoints(previewFacts)
                          }
                        />
                      )}
                    </Stack>
                  </Paper>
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
                          <TimeIcon />
                        )
                      }
                    >
                      {isSubmitting
                        ? "Creating..."
                        : `Create ${isPoint ? "point" : "period"} in time`}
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

export default CreateTemporalEntity;

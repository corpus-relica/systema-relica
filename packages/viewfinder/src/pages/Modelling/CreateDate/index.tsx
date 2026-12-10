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
import { Event as DateIcon } from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import type { DateFormValues } from "../payloads/date";
import { dateInitialValues, dateLabel } from "../payloads/date";
import type { Uid } from "@relica/types";

/**
 * Create Date (#1125): one calendar date, a period of one day whose UID is
 * the date itself, `YYYYMMDD > 1225 > 550571 date`, named `MM/DD/YYYY`
 * (docs/dev/modelling-expressions.md "Date"). A date that already exists is
 * refused, naming it; nothing ties a date to the millisecond points.
 */

type Values = DateFormValues;

interface CreateDateProps {
  handleOpen: unknown;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const CreateDate: React.FC<CreateDateProps> = ({ collection }) => {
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
  } = useClarity2Modelling("date");

  const [created, setCreated] = useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { resetForm }: FormikHelpers<Values>,
  ) => {
    const label = dateLabel(values.date);
    try {
      clearErrors();
      setCreated(null);
      await submitModel(values);
      setCreated(label ? `Created ${label}.` : "Created.");
      resetForm({ values: dateInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Create Date
        </Typography>
        <Typography variant="body2" color="text.secondary">
          One calendar date: a period of one day, whose UID is the date itself.
          A date that already exists is not made again.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={dateInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue }) => {
          const label = dateLabel(values.date);
          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Paper sx={{ p: 2 }}>
                    <Stack spacing={1}>
                      <TextField
                        type="date"
                        size="small"
                        fullWidth
                        required
                        label="Date"
                        value={values.date}
                        onChange={(e) => {
                          setCreated(null);
                          setFieldValue("date", e.target.value);
                        }}
                        InputLabelProps={{ shrink: true }}
                        inputProps={{ min: "1500-01-01", max: "2999-12-31" }}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {label
                          ? `Stored as ${label}.`
                          : "Stored with the date as its UID (YYYYMMDD) and named MM/DD/YYYY. Years 1500 to 2999."}
                      </Typography>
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
                          <DateIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Creating..." : "Create date"}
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

export default CreateDate;

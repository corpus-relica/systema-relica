import React, { useState } from "react";
import { Formik, Form, FormikHelpers } from "formik";
import {
  Box,
  Typography,
  Paper,
  Grid,
  TextField,
  MenuItem,
  Button,
  Alert,
  CircularProgress,
  Stack,
} from "@mui/material";
import { Link as LinkIcon } from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useRelationNames } from "../../../components/SelectionDetails/hooks/useRelationNames";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, picked } from "../ui/FormParts";
import type { PickerOptions } from "../pickerSettings";
import type { BinaryFactFormValues } from "../payloads/binaryFact";
import { binaryFactInitialValues } from "../payloads/binaryFact";
import {
  ANYTHING,
  CLASSIFICATION,
  QUALIFICATION,
  RELATION,
  SPECIALIZATION,
  type Uid,
} from "@relica/types";

/**
 * Create Binary Fact (#1124): one fact relating two things, kinds or
 * individuals, with a relation the author picks and the expression they
 * read it with: its name, a synonym or an inverse term
 * (docs/dev/modelling-expressions.md, "Binary fact").
 *
 * - The author says what the fact means; the form can't tell a part from a
 *   whole. Clarity2 stores it oriented, role 1 on the left, so an inverse
 *   expression shows swapped in the preview.
 * - The relation picker leaves out the relations other forms make, with
 *   their subtypes: kinds (1146), classifications (1225), values (1726) and
 *   names (1980, made with Add Name, #1194). Clarity2 refuses them as well.
 * - A fact with the same relation between the same two things, either way
 *   round, is refused.
 */

const MADE_ELSEWHERE: Uid[] = [
  SPECIALIZATION,
  CLASSIFICATION,
  QUALIFICATION,
  "1980",
];

type Values = BinaryFactFormValues;

interface CreateBinaryFactProps {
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

const CreateBinaryFact: React.FC<CreateBinaryFactProps> = ({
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
  } = useClarity2Modelling("binary-fact");

  const [created, setCreated] = useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { resetForm }: FormikHelpers<Values>,
  ) => {
    const sentence = `${values.leftName} ${values.expression} ${values.rightName}`;
    try {
      clearErrors();
      setCreated(null);
      await submitModel(values);
      setCreated(`Created "${sentence}".`);
      resetForm({ values: binaryFactInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Create Binary Fact
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Relate two things, kinds or individuals, with a relation, read the way
          you choose: postal area 94610 is a part of California.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={binaryFactInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setValues }) => {
          const change = (patch: Partial<Values>) => {
            setCreated(null);
            setValues({ ...values, ...patch });
          };
          const pickThing = (side: "left" | "right") =>
            handleOpen(
              side,
              (_key: string, result: any) => {
                const thing = picked(result);
                if (thing)
                  change(
                    side === "left"
                      ? { left: thing.uid, leftName: thing.name }
                      : { right: thing.uid, rightName: thing.name },
                  );
              },
              ANYTHING,
            );
          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Paper sx={{ p: 2 }}>
                    <Stack spacing={2}>
                      <Box>
                        <Typography variant="subtitle2" gutterBottom>
                          Left
                        </Typography>
                        <PickField
                          uid={values.left}
                          name={values.leftName}
                          placeholder="Pick a kind or an individual (e.g. postal area 94610)"
                          onSearch={() => pickThing("left")}
                        />
                      </Box>
                      <Box>
                        <Typography variant="subtitle2" gutterBottom>
                          Relation
                        </Typography>
                        <PickField
                          uid={values.relation}
                          name={values.relationName}
                          placeholder="Pick the relation (e.g. assembly relation of a part in a whole)"
                          onSearch={() =>
                            handleOpen(
                              "relation",
                              (_key: string, result: any) => {
                                const relation = picked(result);
                                if (relation)
                                  change({
                                    relation: relation.uid,
                                    relationName: relation.name,
                                    expression: "",
                                  });
                              },
                              RELATION,
                              "",
                              { exclude: MADE_ELSEWHERE },
                            )
                          }
                        />
                        <ExpressionField
                          relation={values.relation}
                          value={values.expression}
                          onChange={(expression) => change({ expression })}
                        />
                      </Box>
                      <Box>
                        <Typography variant="subtitle2" gutterBottom>
                          Right
                        </Typography>
                        <PickField
                          uid={values.right}
                          name={values.rightName}
                          placeholder="Pick a kind or an individual (e.g. California)"
                          onSearch={() => pickThing("right")}
                        />
                      </Box>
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
                          <LinkIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Creating..." : "Create fact"}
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

/**
 * The relation's expressions, as Archivist lists them: its name and
 * synonyms, then its inverse terms (#832). The author picks the one that
 * reads right with the things where they put them.
 */
const ExpressionField = ({
  relation,
  value,
  onChange,
}: {
  relation: Uid | null;
  value: string;
  onChange: (expression: string) => void;
}) => {
  const { data, isFetching } = useRelationNames(relation);
  const labels = Array.from(
    new Set((data?.forms ?? []).map((form) => form.label)),
  );
  return (
    <TextField
      select
      size="small"
      fullWidth
      sx={{ mt: 1 }}
      label="Reads as"
      value={labels.includes(value) ? value : ""}
      onChange={(e) => onChange(e.target.value)}
      disabled={!relation || isFetching}
      helperText={
        relation
          ? "How the fact reads, from left to right"
          : "Pick the relation first"
      }
    >
      {labels.map((label) => (
        <MenuItem key={label} value={label}>
          {label}
        </MenuItem>
      ))}
    </TextField>
  );
};

export default CreateBinaryFact;

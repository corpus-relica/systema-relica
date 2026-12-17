import React, { useEffect, useState } from "react";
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
import { Label as LabelIcon } from "@mui/icons-material";
import { FactActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, picked } from "../ui/FormParts";
import type { PickerOptions } from "../pickerSettings";
import type { NameFormValues } from "../payloads/name";
import { NAME_RELATIONS, nameInitialValues } from "../payloads/name";
import { ANYTHING, type Uid } from "@relica/types";

/**
 * Add Name (#1194): one more name for a thing that already exists, kind or
 * individual: a synonym, an abbreviation, a code, a noun or active form (of
 * a kind of occurrence), an inverse (of a kind of relation) or a symbol
 * (docs/dev/modelling-expressions.md, "Alternative names").
 *
 * - The name relates the thing to itself: Clarity2 writes the thing on both
 *   sides, with the name as the left-hand text.
 * - A name in another language is a name with its language set (the
 *   library's way of writing translations); English is the default.
 * - Clarity2 refuses the thing's own name, a name it already has with that
 *   relation, and a relation that doesn't apply to it.
 */

/** 910035 "natural language": its values are the languages. */
const NATURAL_LANGUAGE = "910035";
/** 589211 "international": the language the library's codes are in. */
const INTERNATIONAL = { uid: "589211", name: "international" };
/** 910036 English: the default, offered as the empty choice. */
const ENGLISH = "910036";

type Values = NameFormValues;

interface AddNameProps {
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

const AddName: React.FC<AddNameProps> = ({ handleOpen, collection }) => {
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
  } = useClarity2Modelling("name");

  const [created, setCreated] = useState<string | null>(null);

  const handleSubmit = async (
    values: Values,
    { resetForm }: FormikHelpers<Values>,
  ) => {
    const relation = NAME_RELATIONS.find((r) => r.uid === values.relation);
    const sentence = `"${values.name.trim()}" ${relation?.phrase ?? ""} ${
      values.thingName
    }`;
    try {
      clearErrors();
      setCreated(null);
      await submitModel(values);
      setCreated(`Created ${sentence}.`);
      resetForm({ values: nameInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Add Name
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Give something that already exists one more name: "R&D" is an
          abbreviation of research and development.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={nameInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setValues }) => {
          const change = (patch: Partial<Values>) => {
            setCreated(null);
            setValues({ ...values, ...patch });
          };
          const relation = NAME_RELATIONS.find(
            (r) => r.uid === values.relation,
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
                          Thing
                        </Typography>
                        <PickField
                          uid={values.thing}
                          name={values.thingName}
                          placeholder="Pick a kind or an individual (e.g. research and development)"
                          onSearch={() =>
                            handleOpen(
                              "thing",
                              (_key: string, result: any) => {
                                const thing = picked(result);
                                if (thing)
                                  change({
                                    thing: thing.uid,
                                    thingName: thing.name,
                                  });
                              },
                              ANYTHING,
                            )
                          }
                        />
                      </Box>
                      <TextField
                        select
                        size="small"
                        fullWidth
                        label="Kind of name"
                        value={values.relation || ""}
                        onChange={(e) =>
                          change({ relation: e.target.value || null })
                        }
                        helperText={
                          relation
                            ? `Written "… ${relation.phrase} …", e.g. ${relation.example}`
                            : "A synonym, an abbreviation, a code, …"
                        }
                      >
                        {NAME_RELATIONS.map((r) => (
                          <MenuItem key={r.uid} value={r.uid}>
                            {r.label}
                          </MenuItem>
                        ))}
                      </TextField>
                      <TextField
                        size="small"
                        fullWidth
                        label="Name"
                        value={values.name}
                        onChange={(e) => change({ name: e.target.value })}
                        placeholder="e.g. R&D"
                      />
                      <LanguageField
                        value={values.language}
                        onChange={(language) => change({ language })}
                      />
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
                          <LabelIcon />
                        )
                      }
                    >
                      {isSubmitting ? "Adding..." : "Add name"}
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
 * The name's language: English unless picked. The choices are the values of
 * natural language (French > 1726 > natural language), plus "international",
 * which the library's codes use.
 */
const LanguageField = ({
  value,
  onChange,
}: {
  /** Null for English, the default. */
  value: Uid | null;
  onChange: (language: Uid | null) => void;
}) => {
  const [languages, setLanguages] = useState<{ uid: Uid; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    portalWs
      .sendRequest(FactActions.GET_QUALIFICATIONS, { uid: NATURAL_LANGUAGE })
      .then((facts: any) => {
        if (!current) return;
        // Archivist answers the 1726 facts on either side; the languages
        // are the ones that qualify natural language (#1122).
        const found = new Map<Uid, string>();
        for (const fact of Array.isArray(facts) ? facts : []) {
          if (
            fact.rh_object_uid === NATURAL_LANGUAGE &&
            fact.lh_object_uid &&
            fact.lh_object_uid !== ENGLISH
          ) {
            found.set(fact.lh_object_uid, fact.lh_object_name);
          }
        }
        found.set(INTERNATIONAL.uid, INTERNATIONAL.name);
        setLanguages(
          Array.from(found)
            .map(([uid, name]) => ({ uid, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch(() => current && setError("Couldn't load the languages"));
    return () => {
      current = false;
    };
  }, []);

  return (
    <TextField
      select
      size="small"
      fullWidth
      label="Language"
      value={value || ""}
      onChange={(e) => onChange(e.target.value || null)}
      error={!!error}
      helperText={error ?? "English unless you pick another"}
    >
      <MenuItem value="">
        <em>English (default)</em>
      </MenuItem>
      {languages.map((language) => (
        <MenuItem key={language.uid} value={language.uid}>
          {language.name}
        </MenuItem>
      ))}
    </TextField>
  );
};

export default AddName;

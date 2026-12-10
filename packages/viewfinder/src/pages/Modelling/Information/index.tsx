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
  IconButton,
} from "@mui/material";
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  AutoAwesome as AutoAwesomeIcon,
  TravelExplore as AboutIcon,
  Description as CarrierIcon,
} from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, Section, picked, rowSx } from "../ui/FormParts";
import { fullDefinition } from "../payloads/definitions";
import type { PickerOptions } from "../pickerSettings";
import type { InformationFormValues } from "../payloads/information";
import {
  emptyAboutRow,
  informationInitialValues,
} from "../payloads/information";
import {
  ANYTHING,
  INFORMATION,
  PHYSICAL_OBJECT,
  type Uid,
} from "@relica/types";

/**
 * Information (#1121): one piece of information, e.g. the note "Kitchen
 * leak note", with its text, what it is about and what it is presented on
 * (docs/dev/modelling-expressions.md "Piece of information").
 *
 * Gellish treats a piece of information as a kind of information, not an
 * individual (Semantic Modeling in Formal English §8.3), so it is written as
 * Qualify Information writes a value: a qualification of each kind, with the
 * text split over the definition columns as the library does.
 *
 * - Its kinds are information or kinds under it.
 * - Each "about" row is an individual and how the information is about it,
 *   "is described in" unless another way is picked.
 * - Each carrier is an individual physical object.
 */

/** information about an individual thing */
const ABOUT = "1273";

type Values = InformationFormValues;

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
  textFilter?: string,
  options?: PickerOptions,
) => void;

interface InformationFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const replaced = <T,>(list: T[], index: number, item: T) =>
  list.map((x, i) => (i === index ? item : x));
const without = <T,>(list: T[], index: number) =>
  list.filter((_, i) => i !== index);

const InformationForm: React.FC<InformationFormProps> = ({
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
  } = useClarity2Modelling("piece-of-information");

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
      resetForm({ values: informationInitialValues(values.collection) });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Information
        </Typography>
        <Typography variant="body2" color="text.secondary">
          One piece of information: what kind it is, its text, what it is about
          and what it is presented on. For example, the note “Kitchen leak
          note”, about the roof, printed on a printout.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={informationInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setValues }) => {
          const set = (patch: Partial<Values>) => {
            setCreated(null);
            setValues({ ...values, ...patch });
          };
          const fullDefinitions = values.kindNames
            .map((kindName) => fullDefinition(kindName, values.text))
            .filter(Boolean);

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    <Paper sx={{ p: 2 }}>
                      <Stack spacing={2}>
                        <TextField
                          size="small"
                          fullWidth
                          required
                          label="Name"
                          value={values.name}
                          onChange={(e) => set({ name: e.target.value })}
                          placeholder="e.g. Kitchen leak note"
                        />

                        <Box>
                          <Typography variant="subtitle2" gutterBottom>
                            Kind
                          </Typography>
                          <Stack spacing={1}>
                            {values.kinds.map((kind, i) => (
                              <Box
                                key={i}
                                sx={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 1,
                                }}
                              >
                                <PickField
                                  uid={kind}
                                  name={values.kindNames[i]}
                                  placeholder="Pick what kind of information it is (e.g. note)"
                                  onSearch={() =>
                                    handleOpen(
                                      `kind_${i}`,
                                      (_key: string, result: any) => {
                                        const k = picked(result);
                                        if (k)
                                          set({
                                            kinds: replaced(
                                              values.kinds,
                                              i,
                                              k.uid,
                                            ),
                                            kindNames: replaced(
                                              values.kindNames,
                                              i,
                                              k.name,
                                            ),
                                          });
                                      },
                                      INFORMATION,
                                      "",
                                      // A kind is picked, never a value.
                                      { withoutValues: true },
                                    )
                                  }
                                />
                                {values.kinds.length > 1 && (
                                  <IconButton
                                    size="small"
                                    onClick={() =>
                                      set({
                                        kinds: without(values.kinds, i),
                                        kindNames: without(values.kindNames, i),
                                      })
                                    }
                                  >
                                    <DeleteIcon fontSize="small" />
                                  </IconButton>
                                )}
                              </Box>
                            ))}
                          </Stack>
                          <Button
                            size="small"
                            startIcon={<AddIcon />}
                            onClick={() =>
                              set({
                                kinds: [...values.kinds, null],
                                kindNames: [...values.kindNames, ""],
                              })
                            }
                          >
                            Another kind
                          </Button>
                        </Box>

                        <Box>
                          <TextField
                            size="small"
                            fullWidth
                            multiline
                            minRows={3}
                            label="Text"
                            value={values.text}
                            onChange={(e) => set({ text: e.target.value })}
                            placeholder="e.g. Water comes through over the kitchen when it rains."
                          />
                          {fullDefinitions.map((full, i) => (
                            <Typography
                              key={i}
                              variant="caption"
                              color="text.secondary"
                              display="block"
                              sx={{ mt: 0.5 }}
                            >
                              Full definition: {full}
                            </Typography>
                          ))}
                        </Box>
                      </Stack>
                    </Paper>

                    <Section
                      icon={AboutIcon}
                      title="About"
                      description="What it is about, and how: is described in, is specified by…"
                      count={values.about.length}
                    >
                      <Stack spacing={1}>
                        {values.about.map((row, i) => (
                          <Box
                            key={i}
                            sx={{
                              ...rowSx,
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <Box sx={{ flex: 1 }}>
                              <PickField
                                uid={row.subject}
                                name={row.subjectName}
                                placeholder="Pick what it is about (e.g. the roof)"
                                onSearch={() =>
                                  handleOpen(
                                    `about_${i}`,
                                    (_key: string, result: any) => {
                                      const subject = picked(result);
                                      if (subject)
                                        set({
                                          about: replaced(values.about, i, {
                                            ...row,
                                            subject: subject.uid,
                                            subjectName: subject.name,
                                          }),
                                        });
                                    },
                                    ANYTHING,
                                    "",
                                    { picker: "individuals" },
                                  )
                                }
                              />
                              <PickField
                                uid={row.relation}
                                name={row.relationName}
                                placeholder="Pick how it is about it"
                                onSearch={() =>
                                  handleOpen(
                                    `about_relation_${i}`,
                                    (_key: string, result: any) => {
                                      const relation = picked(result);
                                      if (relation)
                                        set({
                                          about: replaced(values.about, i, {
                                            ...row,
                                            relation: relation.uid,
                                            relationName: relation.name,
                                          }),
                                        });
                                    },
                                    ABOUT,
                                    "",
                                  )
                                }
                              />
                            </Box>
                            <IconButton
                              size="small"
                              onClick={() =>
                                set({ about: without(values.about, i) })
                              }
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Box>
                        ))}
                      </Stack>
                      <Button
                        size="small"
                        startIcon={<AddIcon />}
                        onClick={() =>
                          set({ about: [...values.about, emptyAboutRow()] })
                        }
                      >
                        Add what it is about
                      </Button>
                    </Section>

                    <Section
                      icon={CarrierIcon}
                      title="Presented on"
                      description="The physical objects it is presented on, e.g. a printout."
                      count={values.carriers.length}
                    >
                      <Stack spacing={1}>
                        {values.carriers.map((uid, i) => (
                          <Box
                            key={i}
                            sx={{
                              ...rowSx,
                              display: "flex",
                              alignItems: "center",
                              gap: 1,
                            }}
                          >
                            <PickField
                              uid={uid}
                              name={values.carrierNames[i]}
                              placeholder="Pick what it is presented on"
                              onSearch={() =>
                                handleOpen(
                                  `carrier_${i}`,
                                  (_key: string, result: any) => {
                                    const c = picked(result);
                                    if (c)
                                      set({
                                        carriers: replaced(
                                          values.carriers,
                                          i,
                                          c.uid,
                                        ),
                                        carrierNames: replaced(
                                          values.carrierNames,
                                          i,
                                          c.name,
                                        ),
                                      });
                                  },
                                  PHYSICAL_OBJECT,
                                  "",
                                  { picker: "individuals" },
                                )
                              }
                            />
                            <IconButton
                              size="small"
                              onClick={() =>
                                set({
                                  carriers: without(values.carriers, i),
                                  carrierNames: without(values.carrierNames, i),
                                })
                              }
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Box>
                        ))}
                      </Stack>
                      <Button
                        size="small"
                        startIcon={<AddIcon />}
                        onClick={() =>
                          set({
                            carriers: [...values.carriers, null],
                            carrierNames: [...values.carrierNames, ""],
                          })
                        }
                      >
                        Add a carrier
                      </Button>
                    </Section>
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
                      {isSubmitting ? "Creating..." : "Create information"}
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

export default InformationForm;

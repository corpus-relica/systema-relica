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
  Accordion,
  AccordionSummary,
  AccordionDetails,
} from "@mui/material";
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  ExpandMore as ExpandMoreIcon,
  AutoAwesome as AutoAwesomeIcon,
  PlayArrow as PlayArrowIcon,
  AccountTree as AccountTreeIcon,
} from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, Section, picked, rowSx } from "../ui/FormParts";
import { AspectRows } from "../ui/AspectRows";
import type { PickerOptions } from "../pickerSettings";
import type { IndividualPhysicalObjectFormValues } from "../payloads/individualPhysicalObject";
import {
  emptyInvolvementRow,
  individualPhysicalObjectInitialValues,
} from "../payloads/individualPhysicalObject";
import { renamedAspectRows } from "../payloads/aspectRows";
import { OCCURRENCE, PHYSICAL_OBJECT, type Uid } from "@relica/types";

/**
 * Individual Physical Object (#1117): one physical object, e.g. "Zephyr's
 * phone", with what it is, its aspects, the occurrences it takes part in
 * and what it is a part of (docs/dev/modelling-expressions.md).
 *
 * - Its kinds are kinds of physical object; the description goes with each
 *   classification.
 * - Each aspect is a new aspect individual it has, as Individual Aspect
 *   makes one (#1118), named "<object>-<kind>" until edited.
 * - Each involvement is an occurrence and how it takes part, participant
 *   unless another way is picked.
 * - Each whole is an individual physical object it is a part of.
 */

const INVOLVEMENT = "4767";
/** The place of an occurrence is given on the occurrence (#1119). */
const PLACE_OF_OCCURRENCE = "5083";

type Values = IndividualPhysicalObjectFormValues;

interface IndividualPhysicalObjectFormProps {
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

const replaced = <T,>(list: T[], index: number, item: T) =>
  list.map((x, i) => (i === index ? item : x));
const without = <T,>(list: T[], index: number) =>
  list.filter((_, i) => i !== index);

const IndividualPhysicalObjectForm: React.FC<
  IndividualPhysicalObjectFormProps
> = ({ handleOpen, collection }) => {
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
  } = useClarity2Modelling("individual-physical-object");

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
      resetForm({
        values: individualPhysicalObjectInitialValues(values.collection),
      });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Individual Physical Object
        </Typography>
        <Typography variant="body2" color="text.secondary">
          One physical object: what it is, its aspects, the occurrences it takes
          part in and what it is a part of. For example, Zephyr’s phone, a blue
          mobile phone of 0.19 kg that took part in a phone chat.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={individualPhysicalObjectInitialValues(collection)}
        onSubmit={handleSubmit}
      >
        {({ values, setFieldValue, setValues }) => {
          const set = (patch: Partial<Values>) => {
            setCreated(null);
            setValues({ ...values, ...patch });
          };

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
                          onChange={(e) =>
                            set({
                              name: e.target.value,
                              aspects: renamedAspectRows(
                                values.aspects,
                                values.name,
                                e.target.value,
                              ),
                            })
                          }
                          placeholder="e.g. Zephyr's phone"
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
                                  placeholder="Pick what kind of physical object it is (e.g. mobile phone)"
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
                                      PHYSICAL_OBJECT,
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

                        <TextField
                          size="small"
                          fullWidth
                          multiline
                          label="Description (optional)"
                          value={values.description}
                          onChange={(e) => set({ description: e.target.value })}
                          placeholder="e.g. Zephyr's everyday phone"
                        />
                      </Stack>
                    </Paper>

                    <Accordion
                      elevation={0}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        "&:before": { display: "none" },
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Typography variant="h6">Alternative Names</Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ ml: "auto", mr: 2, alignSelf: "center" }}
                        >
                          Optional
                        </Typography>
                      </AccordionSummary>
                      <AccordionDetails>
                        <AlternativeNamesSection
                          values={values}
                          setFieldValue={setFieldValue}
                          inverses={false}
                        />
                      </AccordionDetails>
                    </Accordion>

                    <AspectRows
                      rows={values.aspects}
                      ownerName={values.name}
                      onChange={(aspects) => set({ aspects })}
                      handleOpen={handleOpen}
                      description="What it has, with its value if known: colour blue, mass 0.19 kg. Each is a new aspect of this object."
                      namePlaceholder="e.g. Zephyr's phone-colour"
                    />

                    <Section
                      icon={PlayArrowIcon}
                      title="Takes part in"
                      description="Occurrences it takes part in, and how: as participant, performer, input…"
                      count={values.involvements.length}
                    >
                      <Stack spacing={1}>
                        {values.involvements.map((row, i) => (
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
                                uid={row.occurrence}
                                name={row.occurrenceName}
                                placeholder="Pick the occurrence (e.g. Phone chat, catchup)"
                                onSearch={() =>
                                  handleOpen(
                                    `occurrence_${i}`,
                                    (_key: string, result: any) => {
                                      const occurrence = picked(result);
                                      if (occurrence)
                                        set({
                                          involvements: replaced(
                                            values.involvements,
                                            i,
                                            {
                                              ...row,
                                              occurrence: occurrence.uid,
                                              occurrenceName: occurrence.name,
                                            },
                                          ),
                                        });
                                    },
                                    OCCURRENCE,
                                    "",
                                    { picker: "individuals" },
                                  )
                                }
                              />
                              <PickField
                                uid={row.relation}
                                name={row.relationName}
                                placeholder="Pick how it takes part"
                                onSearch={() =>
                                  handleOpen(
                                    `relation_${i}`,
                                    (_key: string, result: any) => {
                                      const relation = picked(result);
                                      if (relation)
                                        set({
                                          involvements: replaced(
                                            values.involvements,
                                            i,
                                            {
                                              ...row,
                                              relation: relation.uid,
                                              relationName: relation.name,
                                            },
                                          ),
                                        });
                                    },
                                    INVOLVEMENT,
                                    "",
                                    { exclude: [PLACE_OF_OCCURRENCE] },
                                  )
                                }
                              />
                            </Box>
                            <IconButton
                              size="small"
                              onClick={() =>
                                set({
                                  involvements: without(values.involvements, i),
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
                            involvements: [
                              ...values.involvements,
                              emptyInvolvementRow(),
                            ],
                          })
                        }
                      >
                        Add an occurrence
                      </Button>
                    </Section>

                    <Section
                      icon={AccountTreeIcon}
                      title="Part of"
                      description="Other physical objects it is a part of, e.g. Zephyr's desk set"
                      count={values.wholes.length}
                    >
                      <Stack spacing={1}>
                        {values.wholes.map((whole, i) => (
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
                              uid={whole}
                              name={values.wholeNames[i]}
                              placeholder="Pick the object it is a part of"
                              onSearch={() =>
                                handleOpen(
                                  `whole_${i}`,
                                  (_key: string, result: any) => {
                                    const w = picked(result);
                                    if (w)
                                      set({
                                        wholes: replaced(
                                          values.wholes,
                                          i,
                                          w.uid,
                                        ),
                                        wholeNames: replaced(
                                          values.wholeNames,
                                          i,
                                          w.name,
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
                                  wholes: without(values.wholes, i),
                                  wholeNames: without(values.wholeNames, i),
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
                            wholes: [...values.wholes, null],
                            wholeNames: [...values.wholeNames, ""],
                          })
                        }
                      >
                        Add a whole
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
                      {isSubmitting ? "Creating..." : "Create physical object"}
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

export default IndividualPhysicalObjectForm;

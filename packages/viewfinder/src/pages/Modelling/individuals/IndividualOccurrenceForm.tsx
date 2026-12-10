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
  Schedule as ScheduleIcon,
  Place as PlaceIcon,
  Group as GroupIcon,
  AccountTree as AccountTreeIcon,
  Timeline as TimelineIcon,
} from "@mui/icons-material";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { AlternativeNamesSection } from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import { PickField, Section, picked, rowSx } from "../ui/FormParts";
import { PeriodFields } from "../ui/PeriodFields";
import { existingPeriodPoints } from "../../../hooks/modellingPreview";
import type { PickerOptions } from "../pickerSettings";
import type { IndividualOccurrenceFormValues } from "../payloads/individualOccurrence";
import {
  emptyInvolvedRow,
  individualOccurrenceInitialValues,
} from "../payloads/individualOccurrence";
import { ANYTHING, OCCURRENCE, PHYSICAL_OBJECT, type Uid } from "@relica/types";

/**
 * Individual Occurrence (#1119): one occurrence, e.g. "Tuesday jam
 * session", with what it is, when and where it happened, who or what was
 * involved, what it is made of or a part of, and what came before and after
 * it (docs/dev/modelling-expressions.md).
 *
 * - Its kinds are kinds of occurrence; the description goes with each
 *   classification.
 * - Its period is picked, or made here from a start and an optional end.
 * - Its place is an individual physical object.
 * - Each involvement is an individual and how it takes part, participant
 *   unless another way is picked.
 * - Parts, wholes, previous and next are individual occurrences.
 */

const INVOLVEMENT = "4767";
/** The place has its own field. */
const PLACE_OF_OCCURRENCE = "5083";

type Values = IndividualOccurrenceFormValues;

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
  textFilter?: string,
  options?: PickerOptions,
) => void;

interface IndividualOccurrenceFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: Uid; name: string };
}

const replaced = <T,>(list: T[], index: number, item: T) =>
  list.map((x, i) => (i === index ? item : x));
const without = <T,>(list: T[], index: number) =>
  list.filter((_, i) => i !== index);

/** A list of individual occurrences: parts, wholes, previous or next. */
const OccurrenceList = ({
  listKey,
  uids,
  names,
  onChange,
  handleOpen,
  icon,
  title,
  description,
  placeholder,
  addLabel,
}: {
  listKey: string;
  uids: (Uid | null)[];
  names: string[];
  onChange: (uids: (Uid | null)[], names: string[]) => void;
  handleOpen: HandleOpen;
  icon: React.ElementType;
  title: string;
  description: string;
  placeholder: string;
  addLabel: string;
}) => (
  <Section
    icon={icon}
    title={title}
    description={description}
    count={uids.length}
  >
    <Stack spacing={1}>
      {uids.map((uid, i) => (
        <Box
          key={i}
          sx={{ ...rowSx, display: "flex", alignItems: "center", gap: 1 }}
        >
          <PickField
            uid={uid}
            name={names[i]}
            placeholder={placeholder}
            onSearch={() =>
              handleOpen(
                `${listKey}_${i}`,
                (_key: string, result: any) => {
                  const p = picked(result);
                  if (p)
                    onChange(
                      replaced(uids, i, p.uid),
                      replaced(names, i, p.name),
                    );
                },
                OCCURRENCE,
                "",
                { picker: "individuals" },
              )
            }
          />
          <IconButton
            size="small"
            onClick={() => onChange(without(uids, i), without(names, i))}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Box>
      ))}
    </Stack>
    <Button
      size="small"
      startIcon={<AddIcon />}
      onClick={() => onChange([...uids, "0"], [...names, ""])}
    >
      {addLabel}
    </Button>
  </Section>
);

const IndividualOccurrenceForm: React.FC<IndividualOccurrenceFormProps> = ({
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
  } = useClarity2Modelling("individual-occurrence");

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
        values: individualOccurrenceInitialValues(values.collection),
      });
    } catch (error) {
      console.error("Submission failed:", error);
    }
  };

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Individual Occurrence
        </Typography>
        <Typography variant="body2" color="text.secondary">
          One occurrence: what it is, when and where it happened, who or what
          took part, and how it fits with other occurrences. For example, the
          Tuesday jam session, a meeting at Jack London Square from 18:00 to
          21:00 with Marc-Philippe as a participant.
        </Typography>
      </Box>

      <Formik<Values>
        initialValues={individualOccurrenceInitialValues(collection)}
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
                          onChange={(e) => set({ name: e.target.value })}
                          placeholder="e.g. Tuesday jam session"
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
                                  placeholder="Pick what kind of occurrence it is (e.g. meeting)"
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
                                      OCCURRENCE,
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
                          placeholder="e.g. An evening of music at the square"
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

                    <Section
                      icon={ScheduleIcon}
                      title="When"
                      description="The period it occurs during: an existing one, or a new one from a start and an end."
                      count={values.period.mode === "none" ? 0 : 1}
                    >
                      <PeriodFields
                        value={values.period}
                        onChange={(period) => set({ period })}
                        handleOpen={handleOpen}
                        existing={
                          isPreviewLoading
                            ? undefined
                            : existingPeriodPoints(previewFacts)
                        }
                      />
                    </Section>

                    <Section
                      icon={PlaceIcon}
                      title="Where"
                      description="The physical object it takes place at, e.g. Jack London Square."
                      count={values.place ? 1 : 0}
                    >
                      <Box
                        sx={{
                          ...rowSx,
                          display: "flex",
                          alignItems: "center",
                          gap: 1,
                        }}
                      >
                        <PickField
                          uid={values.place}
                          name={values.placeName}
                          placeholder="Pick the place"
                          onSearch={() =>
                            handleOpen(
                              "place",
                              (_key: string, result: any) => {
                                const p = picked(result);
                                if (p) set({ place: p.uid, placeName: p.name });
                              },
                              PHYSICAL_OBJECT,
                              "",
                              { picker: "individuals" },
                            )
                          }
                        />
                        {values.place !== null && (
                          <IconButton
                            size="small"
                            onClick={() => set({ place: null, placeName: "" })}
                          >
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Box>
                    </Section>

                    <Section
                      icon={GroupIcon}
                      title="Involved"
                      description="Who or what takes part, and how: as participant, performer, input…"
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
                                uid={row.entity}
                                name={row.entityName}
                                placeholder="Pick who or what (e.g. Marc-Philippe)"
                                onSearch={() =>
                                  handleOpen(
                                    `involved_${i}`,
                                    (_key: string, result: any) => {
                                      const entity = picked(result);
                                      if (entity)
                                        set({
                                          involvements: replaced(
                                            values.involvements,
                                            i,
                                            {
                                              ...row,
                                              entity: entity.uid,
                                              entityName: entity.name,
                                            },
                                          ),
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
                              emptyInvolvedRow(),
                            ],
                          })
                        }
                      >
                        Add who or what
                      </Button>
                    </Section>

                    <OccurrenceList
                      listKey="part"
                      uids={values.parts}
                      names={values.partNames}
                      onChange={(parts, partNames) => set({ parts, partNames })}
                      handleOpen={handleOpen}
                      icon={AccountTreeIcon}
                      title="Has parts"
                      description="Occurrences that are parts of it, e.g. a soundcheck."
                      placeholder="Pick an occurrence that is part of it"
                      addLabel="Add a part"
                    />
                    <OccurrenceList
                      listKey="whole"
                      uids={values.wholes}
                      names={values.wholeNames}
                      onChange={(wholes, wholeNames) =>
                        set({ wholes, wholeNames })
                      }
                      handleOpen={handleOpen}
                      icon={AccountTreeIcon}
                      title="Is part of"
                      description="Occurrences it is a part of, e.g. TheTuesday."
                      placeholder="Pick the occurrence it is part of"
                      addLabel="Add a whole"
                    />
                    <OccurrenceList
                      listKey="previous"
                      uids={values.previous}
                      names={values.previousNames}
                      onChange={(previous, previousNames) =>
                        set({ previous, previousNames })
                      }
                      handleOpen={handleOpen}
                      icon={TimelineIcon}
                      title="Comes after"
                      description="Occurrences that came before it, e.g. StandupMeeting."
                      placeholder="Pick an occurrence before it"
                      addLabel="Add an earlier occurrence"
                    />
                    <OccurrenceList
                      listKey="next"
                      uids={values.next}
                      names={values.nextNames}
                      onChange={(next, nextNames) => set({ next, nextNames })}
                      handleOpen={handleOpen}
                      icon={TimelineIcon}
                      title="Comes before"
                      description="Occurrences that come after it."
                      placeholder="Pick an occurrence after it"
                      addLabel="Add a later occurrence"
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
                      {isSubmitting ? "Creating..." : "Create occurrence"}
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

export default IndividualOccurrenceForm;

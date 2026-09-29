import React, { useEffect, useState } from "react";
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
  Chip,
  IconButton,
  Autocomplete,
  createFilterOptions,
} from "@mui/material";
import {
  AutoAwesome as AutoAwesomeIcon,
  ExpandMore as ExpandMoreIcon,
  AccountTree as AccountTreeIcon,
  Psychology,
  Groups as GroupsIcon,
  PlayArrow as PlayArrowIcon,
  Info as InfoIcon,
  CheckCircle as CheckCircleIcon,
  Search as SearchIcon,
  Delete as DeleteIcon,
  Add as AddIcon,
} from "@mui/icons-material";
import { z } from "zod";
import { FactActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import { useClarity2Modelling } from "../../../hooks/useClarity2Modelling";
import { useZodValidation } from "../../../hooks/useZodValidation";
import {
  EntitySelector,
  AlternativeNamesSection,
  MultiEntitySelector,
} from "../shared/BaseFormComponents";
import Table from "../ui/Table";
import PreviewCheckNote from "../ui/PreviewCheckNote";
import AutoPreview from "../ui/AutoPreview";
import SuggestDefinition from "../ui/SuggestDefinition";
import {
  KindOfPhysicalObjectFormValues,
  DefiningAspectRow,
  DefiningPartRow,
  article,
  cardinalityOf,
  kindOfPhysicalObjectInitialValues,
  suggestedAspectName,
} from "../payloads/kindOfPhysicalObject";

// The pickers open on the kind their field means (#1110).
const PHYSICAL_OBJECT = 730044;
const ASPECT = 790229;
const OCCURRENCE = 193671;
const ROLE = 160170;

type Values = KindOfPhysicalObjectFormValues;
type SetFieldValue = (field: string, value: any) => void;
type HandleOpen = (key: string, setFieldValue: any, filter?: number) => void;

/** The picked entity of a fact-search result (#1104). */
const picked = (result: any) =>
  result && result.lh_object_uid && result.lh_object_name
    ? {
        uid: result.lh_object_uid as number,
        name: result.lh_object_name as string,
      }
    : null;

const Section = ({
  icon: Icon,
  title,
  description,
  count,
  children,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  count: number;
  children: React.ReactNode;
}) => (
  <Box
    sx={{
      p: 1.5,
      borderRadius: 1,
      bgcolor: "background.paper",
      border: "1px solid",
      borderColor: "divider",
    }}
  >
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, mb: 0.5 }}>
      <Icon fontSize="small" color="primary" />
      <Typography variant="subtitle2" fontWeight="medium">
        {title}
      </Typography>
      {count > 0 && (
        <Chip
          label={count}
          size="small"
          color="primary"
          variant="outlined"
          sx={{ ml: "auto", height: 20, fontSize: "0.75rem" }}
        />
      )}
    </Box>
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ display: "block", mb: 1 }}
    >
      {description}
    </Typography>
    {children}
  </Box>
);

/** A picked entity on one line, with its search button. */
const PickField = ({
  uid,
  name,
  placeholder,
  onSearch,
  disabled = false,
}: {
  uid: number;
  name: string;
  placeholder: string;
  onSearch: () => void;
  disabled?: boolean;
}) => (
  <Box sx={{ display: "flex", alignItems: "center", gap: 1, flex: 1 }}>
    <Typography
      variant="caption"
      sx={{ minWidth: 50, color: "text.secondary", fontFamily: "monospace" }}
    >
      {uid || "---"}
    </Typography>
    <Typography
      variant="body2"
      color={name ? "text.primary" : "text.secondary"}
      sx={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}
    >
      {name || placeholder}
    </Typography>
    <IconButton
      size="small"
      onClick={onSearch}
      disabled={disabled}
      sx={{ p: 0.5 }}
    >
      <SearchIcon fontSize="small" />
    </IconButton>
  </Box>
);

type ValueOption = { uid: number; name: string; isNew?: boolean };

const filterValues = createFilterOptions<ValueOption>();

/**
 * The value of a defining aspect: one of the aspect's own values (its 1726
 * qualifications in the caller's collections), listed as soon as the aspect
 * is picked, or a new one typed in, which the form adds to the aspect kind
 * (#1110).
 */
const AspectValue = ({
  aspect,
  aspectName,
  value,
  valueName,
  newValue,
  onChange,
}: {
  aspect: number;
  aspectName: string;
  value: number;
  valueName: string;
  newValue: DefiningAspectRow["newValue"];
  onChange: (patch: Partial<DefiningAspectRow>) => void;
}) => {
  const [options, setOptions] = useState<ValueOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOptions([]);
    setError(null);
    if (!aspect) return;
    let current = true;
    setLoading(true);
    portalWs
      .sendRequest(FactActions.GET_QUALIFICATIONS, { uid: aspect })
      .then((facts: any) => {
        if (!current) return;
        const values = new Map<number, string>();
        for (const fact of Array.isArray(facts) ? facts : []) {
          if (fact.lh_object_uid && !values.has(fact.lh_object_uid)) {
            values.set(fact.lh_object_uid, fact.lh_object_name);
          }
        }
        setOptions(
          Array.from(values)
            .map(([uid, name]) => ({ uid, name }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch(() => current && setError("Couldn't load its values"))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [aspect]);

  const selected: ValueOption | null = newValue
    ? { uid: 0, name: newValue.name, isNew: true }
    : value
    ? { uid: value, name: valueName }
    : null;

  return (
    <Autocomplete
      size="small"
      sx={{ flex: 1 }}
      options={options}
      value={selected}
      loading={loading}
      disabled={!aspect}
      selectOnFocus
      clearOnBlur
      handleHomeEndKeys
      getOptionLabel={(option) => option.name}
      isOptionEqualToValue={(a, b) => a.uid === b.uid && a.name === b.name}
      filterOptions={(all, params) => {
        const shown = filterValues(all, params);
        const typed = params.inputValue.trim();
        const known = all.some(
          (option) => option.name.toLowerCase() === typed.toLowerCase()
        );
        if (typed && !known) shown.push({ uid: 0, name: typed, isNew: true });
        return shown;
      }}
      renderOption={(props, option) => (
        <li {...props} key={`${option.uid}-${option.name}`}>
          {option.isNew
            ? `Add "${option.name}" as a new ${aspectName}`
            : option.name}
        </li>
      )}
      onChange={(_event, option) => {
        if (!option) {
          onChange({ value: 0, valueName: "", newValue: null });
        } else if (option.isNew) {
          onChange({
            value: 0,
            valueName: option.name,
            newValue: { name: option.name, definition: "" },
          });
        } else {
          onChange({
            value: option.uid,
            valueName: option.name,
            newValue: null,
          });
        }
      }}
      noOptionsText={`${aspectName} has no values yet: type one to add it`}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder={
            aspect
              ? `Pick or type a ${aspectName} (e.g. red)`
              : "Pick the aspect first"
          }
          error={!!error}
          helperText={error ?? undefined}
        />
      )}
    />
  );
};

/** The optional definition of a value the form adds (#1110). */
const NewValueDefinition = ({
  aspect,
  aspectName,
  newValue,
  onChange,
}: {
  aspect: number;
  aspectName: string;
  newValue: NonNullable<DefiningAspectRow["newValue"]>;
  onChange: (definition: string) => void;
}) => {
  const [note, setNote] = useState<string | null>(null);
  const clause = newValue.definition.trim();
  return (
    <TextField
      size="small"
      fullWidth
      multiline
      label={`Definition of the new ${aspectName} "${newValue.name}" (optional)`}
      value={newValue.definition}
      onChange={(e) => onChange(e.target.value)}
      helperText={
        note ||
        (clause
          ? `Full definition: is ${article(aspectName)} ${aspectName} ${clause}`
          : 'e.g. "that is between blue and green"')
      }
      InputProps={{
        endAdornment: (
          <SuggestDefinition
            supertypeUid={aspect}
            kindName={newValue.name}
            onSuggest={onChange}
            onNote={setNote}
          />
        ),
      }}
      sx={{ mt: 1 }}
    />
  );
};

const rowSx = {
  p: 1,
  borderRadius: 1,
  border: "1px solid",
  borderColor: "divider",
};

/**
 * Defining aspects (#1110): an aspect kind and its value; the form creates
 * the kind's own aspect ("colour of a red car") with the name given, or the
 * suggested one.
 */
const DefiningAspects = ({
  values,
  setFieldValue,
  handleOpen,
}: {
  values: Values;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => {
  const rows = values.defining_aspects;
  const update = (index: number, patch: Partial<DefiningAspectRow>) =>
    setFieldValue(
      "defining_aspects",
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );

  return (
    <Stack spacing={1}>
      {rows.map((row, index) => (
        <Box key={index} sx={rowSx}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <PickField
              uid={row.aspect}
              name={row.aspectName}
              placeholder="Pick an aspect (e.g. colour)"
              onSearch={() =>
                handleOpen(
                  `defining_aspects_${index}_aspect`,
                  (_key: string, result: any) => {
                    const aspect = picked(result);
                    // A new aspect takes its own value.
                    if (aspect)
                      update(index, {
                        aspect: aspect.uid,
                        aspectName: aspect.name,
                        value: 0,
                        valueName: "",
                        newValue: null,
                      });
                  },
                  ASPECT
                )
              }
            />
            <IconButton
              size="small"
              onClick={() =>
                setFieldValue(
                  "defining_aspects",
                  rows.filter((_, i) => i !== index)
                )
              }
              sx={{ p: 0.5 }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1, pr: 4 }}>
            <Typography variant="caption" color="text.secondary">
              is by definition
            </Typography>
            <AspectValue
              aspect={row.aspect}
              aspectName={row.aspectName}
              value={row.value}
              valueName={row.valueName}
              newValue={row.newValue}
              onChange={(patch) => update(index, patch)}
            />
          </Box>
          {row.newValue && (
            <NewValueDefinition
              aspect={row.aspect}
              aspectName={row.aspectName}
              newValue={row.newValue}
              onChange={(definition) =>
                update(index, {
                  newValue: { ...row.newValue!, definition },
                })
              }
            />
          )}
          <TextField
            size="small"
            fullWidth
            label="Name of this aspect of the kind"
            value={row.name}
            placeholder={suggestedAspectName(row.aspectName, values.name)}
            onChange={(e) => update(index, { name: e.target.value })}
            helperText="Leave empty to use the suggested name"
            sx={{ mt: 1 }}
          />
        </Box>
      ))}
      <Button
        size="small"
        startIcon={<AddIcon />}
        onClick={() =>
          setFieldValue("defining_aspects", [
            ...rows,
            {
              aspect: 0,
              aspectName: "",
              value: 0,
              valueName: "",
              name: "",
              newValue: null,
            },
          ])
        }
        sx={{ justifyContent: "flex-start" }}
      >
        Add
      </Button>
    </Stack>
  );
};

/** A count as typed: a minimum and a maximum ("n" or empty for none). */
const Count = ({
  label,
  min,
  max,
  onChange,
}: {
  label: string;
  min: string;
  max: string;
  onChange: (min: string, max: string) => void;
}) => {
  let error = "";
  try {
    cardinalityOf(min, max);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <Box
      sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}
    >
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ minWidth: 110 }}
      >
        {label}
      </Typography>
      <TextField
        size="small"
        label="min"
        value={min}
        onChange={(e) => onChange(e.target.value, max)}
        error={!!error}
        sx={{ width: 72 }}
      />
      <TextField
        size="small"
        label="max"
        value={max}
        placeholder="n"
        onChange={(e) => onChange(min, e.target.value)}
        error={!!error}
        helperText={error || undefined}
        sx={{ width: 72 }}
      />
    </Box>
  );
};

/**
 * Defining parts (#1110): parts without which a thing is not of this kind,
 * with how many at the same time on both sides.
 */
const DefiningParts = ({
  values,
  setFieldValue,
  handleOpen,
}: {
  values: Values;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => {
  const rows = values.defining_components;
  const kind = values.name.trim() || "kind";
  const update = (index: number, patch: Partial<DefiningPartRow>) =>
    setFieldValue(
      "defining_components",
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );

  return (
    <Stack spacing={1}>
      {rows.map((row, index) => (
        <Box key={index} sx={rowSx}>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <PickField
              uid={row.part}
              name={row.partName}
              placeholder="Pick a part"
              onSearch={() =>
                handleOpen(
                  `defining_components_${index}`,
                  (_key: string, result: any) => {
                    const part = picked(result);
                    if (part)
                      update(index, { part: part.uid, partName: part.name });
                  },
                  PHYSICAL_OBJECT
                )
              }
            />
            <IconButton
              size="small"
              onClick={() =>
                setFieldValue(
                  "defining_components",
                  rows.filter((_, i) => i !== index)
                )
              }
              sx={{ p: 0.5 }}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
          <Stack spacing={1} sx={{ mt: 1 }}>
            <Count
              label={`per ${kind}`}
              min={row.perWholeMin}
              max={row.perWholeMax}
              onChange={(min, max) =>
                update(index, { perWholeMin: min, perWholeMax: max })
              }
            />
            <Count
              label={`${kind}s per ${row.partName || "part"}`}
              min={row.perPartMin}
              max={row.perPartMax}
              onChange={(min, max) =>
                update(index, { perPartMin: min, perPartMax: max })
              }
            />
          </Stack>
        </Box>
      ))}
      <Button
        size="small"
        startIcon={<AddIcon />}
        onClick={() =>
          setFieldValue("defining_components", [
            ...rows,
            {
              part: 0,
              partName: "",
              perWholeMin: "",
              perWholeMax: "",
              perPartMin: "",
              perPartMax: "",
            },
          ])
        }
        sx={{ justifyContent: "flex-start" }}
      >
        Add
      </Button>
    </Stack>
  );
};

/** A list of picked kinds, with their names alongside for display. */
const PickedKinds = ({
  field,
  namesField,
  label,
  filter,
  values,
  setFieldValue,
  handleOpen,
}: {
  field: "intended_functions" | "defining_roles";
  namesField: "intended_functions_names" | "defining_roles_names";
  label: string;
  filter: number;
  values: Values;
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
}) => {
  const items = values[field];
  const names = values[namesField];
  return (
    <MultiEntitySelector
      items={items.map((uid, index) => ({ uid, name: names[index] || "" }))}
      fieldName={field}
      label={label}
      setFieldValue={setFieldValue}
      onSearch={(index) =>
        handleOpen(
          `${field}_${index}`,
          (_key: string, result: any) => {
            const kind = picked(result);
            if (!kind) return;
            setFieldValue(
              field,
              items.map((uid, i) => (i === index ? kind.uid : uid))
            );
            setFieldValue(
              namesField,
              items.map((_, i) => (i === index ? kind.name : names[i] || ""))
            );
          },
          filter
        )
      }
      onAdd={() => {
        setFieldValue(field, [...items, 0]);
        setFieldValue(namesField, [...names, ""]);
      }}
      onRemove={(index) => {
        setFieldValue(
          field,
          items.filter((_, i) => i !== index)
        );
        setFieldValue(
          namesField,
          names.filter((_, i) => i !== index)
        );
      }}
      compact
    />
  );
};

interface KindOfPhysicalObjectFormProps {
  handleOpen: HandleOpen;
  handleClose: (res: any) => void;
  collection: { uid: number; name: string };
}

/**
 * Define Kind of Physical Object (#1110): the definition model of a new kind
 * — what is true by definition for every one of them, as the Gellish
 * Modelling Method has it. What such things can have or do is knowledge, not
 * definition, and goes through Create Binary Fact.
 */
const KindOfPhysicalObjectForm: React.FC<KindOfPhysicalObjectFormProps> = ({
  handleOpen,
  collection,
}) => {
  const [expandedAccordion, setExpandedAccordion] = useState<string | false>(
    "core"
  );
  // Why NOUS proposed no definition, when it didn't.
  const [definitionNote, setDefinitionNote] = useState<string | null>(null);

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
  } = useClarity2Modelling("kind-of-physical-object");

  const initialValues = kindOfPhysicalObjectInitialValues(collection);

  const [submissionStatus, setSubmissionStatus] = useState<
    "none" | "success" | "error"
  >("none");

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

  const handleAccordionChange =
    (panel: string) => (_event: React.SyntheticEvent, isExpanded: boolean) => {
      setExpandedAccordion(isExpanded ? panel : false);
    };

  const definingCount = (values: Values) =>
    values.defining_aspects.length +
    values.defining_components.length +
    values.intended_functions.length +
    values.defining_roles.length;

  return (
    <Box sx={{ maxWidth: "1600px", mx: "auto" }}>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          Define Kind of Physical Object
        </Typography>
        <Typography variant="body2" color="text.secondary">
          The definition of a new kind: what is true by definition for every one
          of them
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
          const supertypeName = values.supertypeNames[0] || "";
          const clause = (values.definitions[0] || "").trim();

          return (
            <Form>
              <AutoPreview generatePreview={generatePreview} />
              <Grid container spacing={3}>
                {/* Left Column - Main Form */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2}>
                    {/* Core Definition */}
                    <Accordion
                      expanded={expandedAccordion === "core"}
                      onChange={handleAccordionChange("core")}
                      elevation={0}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        "&:before": { display: "none" },
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 2,
                            width: "100%",
                          }}
                        >
                          <Typography variant="h6">Core Definition</Typography>
                          {values.name && clause && (
                            <CheckCircleIcon color="success" fontSize="small" />
                          )}
                        </Box>
                      </AccordionSummary>
                      <AccordionDetails>
                        <Grid container spacing={2}>
                          <Grid item xs={12}>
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
                                    "Singular, in its normal word order, e.g. 'fire truck'"
                                  }
                                />
                              )}
                            </Field>
                          </Grid>
                          <Grid item xs={12}>
                            <EntitySelector
                              uid={values.supertypes[0]}
                              name={supertypeName}
                              label="Supertype"
                              onSearch={() =>
                                handleOpen(
                                  "supertype",
                                  (_key: string, result: any) => {
                                    const supertype = picked(result);
                                    if (!supertype) return;
                                    setFieldValue("supertypes", [
                                      supertype.uid,
                                    ]);
                                    setFieldValue("supertypeNames", [
                                      supertype.name,
                                    ]);
                                  },
                                  PHYSICAL_OBJECT
                                )
                              }
                              required
                              helperText="The kind of physical object this is a specialization of"
                            />
                          </Grid>
                          <Grid item xs={12}>
                            <Field name="definitions[0]">
                              {({ field, meta }: any) => (
                                <TextField
                                  {...field}
                                  label="Definition"
                                  fullWidth
                                  required
                                  multiline
                                  rows={2}
                                  size="small"
                                  error={meta.touched && !!meta.error}
                                  helperText={
                                    (meta.touched && meta.error) ||
                                    definitionNote ||
                                    `What distinguishes it from other kinds of ${
                                      supertypeName || "physical object"
                                    }, e.g. "that is intended for …" or "of which its colour is red"`
                                  }
                                  InputProps={{
                                    endAdornment: (
                                      <SuggestDefinition
                                        supertypeUid={values.supertypes[0]}
                                        kindName={values.name}
                                        onSuggest={(suggested) =>
                                          setFieldValue(
                                            "definitions[0]",
                                            suggested
                                          )
                                        }
                                        onNote={setDefinitionNote}
                                      />
                                    ),
                                  }}
                                />
                              )}
                            </Field>
                            {supertypeName && clause && (
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                sx={{ display: "block", mt: 0.5 }}
                              >
                                Full definition: is {article(supertypeName)}{" "}
                                {supertypeName} {clause}
                              </Typography>
                            )}
                          </Grid>
                        </Grid>
                      </AccordionDetails>
                    </Accordion>

                    {/* Alternative Names */}
                    <Accordion
                      expanded={expandedAccordion === "altnames"}
                      onChange={handleAccordionChange("altnames")}
                      elevation={0}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        "&:before": { display: "none" },
                      }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Box
                          sx={{
                            display: "flex",
                            alignItems: "center",
                            gap: 2,
                            width: "100%",
                          }}
                        >
                          <Typography variant="h6">
                            Alternative Names
                          </Typography>
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ ml: "auto", mr: 2 }}
                          >
                            Optional
                          </Typography>
                        </Box>
                      </AccordionSummary>
                      <AccordionDetails>
                        <AlternativeNamesSection
                          values={values}
                          setFieldValue={setFieldValue}
                        />
                      </AccordionDetails>
                    </Accordion>

                    {/* What defines it */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="h6" gutterBottom>
                        What defines it
                      </Typography>
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 2 }}
                      >
                        What every one of them has or is, by definition. What
                        they only can have or do is knowledge: add it as a
                        binary fact.
                      </Typography>
                      <Stack spacing={2}>
                        <Section
                          icon={Psychology}
                          title="Defining aspects"
                          description="An aspect whose value every one of them has, e.g. colour: red"
                          count={values.defining_aspects.length}
                        >
                          <DefiningAspects
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                        </Section>
                        <Section
                          icon={AccountTreeIcon}
                          title="Defining parts"
                          description="Parts without which a thing is not of this kind, with how many at the same time"
                          count={values.defining_components.length}
                        >
                          <DefiningParts
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                        </Section>
                        <Section
                          icon={PlayArrowIcon}
                          title="Intended functions"
                          description="Occurrences such things are made to be suitable for"
                          count={values.intended_functions.length}
                        >
                          <PickedKinds
                            field="intended_functions"
                            namesField="intended_functions_names"
                            label="Intended function"
                            filter={OCCURRENCE}
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                        </Section>
                        <Section
                          icon={GroupsIcon}
                          title="Defining roles"
                          description="Roles such things can by definition have"
                          count={values.defining_roles.length}
                        >
                          <PickedKinds
                            field="defining_roles"
                            namesField="defining_roles_names"
                            label="Defining role"
                            filter={ROLE}
                            values={values}
                            setFieldValue={setFieldValue}
                            handleOpen={handleOpen}
                          />
                        </Section>
                      </Stack>
                    </Paper>
                  </Stack>
                </Grid>

                {/* Right Column - Preview & Submit */}
                <Grid item xs={12} lg={6}>
                  <Stack spacing={2} sx={{ position: "sticky", top: 20 }}>
                    {/* Status Overview */}
                    <Paper sx={{ p: 2 }}>
                      <Typography variant="subtitle2" gutterBottom>
                        Form Status
                      </Typography>
                      <Stack spacing={1}>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {values.name && clause ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">
                            Core Definition
                          </Typography>
                        </Box>
                        <Box
                          sx={{ display: "flex", alignItems: "center", gap: 1 }}
                        >
                          {definingCount(values) > 0 ? (
                            <CheckCircleIcon color="success" fontSize="small" />
                          ) : (
                            <InfoIcon color="disabled" fontSize="small" />
                          )}
                          <Typography variant="body2">
                            What defines it
                          </Typography>
                        </Box>
                      </Stack>
                    </Paper>

                    {/* Fact Preview */}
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

                    {/* Submit Button */}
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
                      {isSubmitting ? "Creating..." : "Create Kind"}
                    </Button>

                    {/* Status Messages */}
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

export default KindOfPhysicalObjectForm;

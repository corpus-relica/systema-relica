import { useEffect, useState } from "react";
import {
  Box,
  Button,
  TextField,
  Autocomplete,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  createFilterOptions,
} from "@mui/material";
import { FactActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import SuggestDefinition from "./SuggestDefinition";
import { PickField, picked } from "./FormParts";
import { article } from "../payloads/definitions";
import type { AspectValueFormValues } from "../payloads/individualAspect";
import type { PickerOptions } from "../pickerSettings";
import { howToWriteNumber, numberUidOf, type Uid } from "@relica/types";

/** The unit picker lists the values of "scale": every unit of measure is one. */
const SCALE = "1733";

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
  textFilter?: string,
  options?: PickerOptions,
) => void;

/** A new value typed in has no UID yet. */
type ValueOption = { uid: Uid | null; name: string; isNew?: boolean };

/** A value picked or typed: existing (`value`) or new (`newValue`). */
export interface ValueChoice {
  value: Uid | null;
  valueName: string;
  newValue: { name: string; definition: string } | null;
}

const filterValues = createFilterOptions<ValueOption>();

/**
 * A value of an aspect kind: one of the kind's own values (its 1726
 * qualifications in the caller's collections), listed as soon as the kind is
 * picked, or a new one typed in, which the form adds to the kind (#1110,
 * #1118).
 */
export const ValuePicker = ({
  aspect,
  aspectName,
  value,
  valueName,
  newValue,
  onChange,
}: {
  aspect: Uid | null;
  aspectName: string;
  value: Uid | null;
  valueName: string;
  newValue: ValueChoice["newValue"];
  onChange: (choice: ValueChoice) => void;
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
        // Archivist answers the 1726 facts on either side; the kind's values
        // are the ones that qualify it (#1122).
        const values = new Map<Uid, string>();
        for (const fact of Array.isArray(facts) ? facts : []) {
          if (
            fact.rh_object_uid === aspect &&
            fact.lh_object_uid &&
            !values.has(fact.lh_object_uid)
          ) {
            values.set(fact.lh_object_uid, fact.lh_object_name);
          }
        }
        setOptions(
          Array.from(values)
            .map(([uid, name]) => ({ uid, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch(() => current && setError("Couldn't load its values"))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [aspect]);

  const selected: ValueOption | null = newValue
    ? { uid: null, name: newValue.name, isNew: true }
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
          (option) => option.name.toLowerCase() === typed.toLowerCase(),
        );
        if (typed && !known)
          shown.push({ uid: null, name: typed, isNew: true });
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
          onChange({ value: null, valueName: "", newValue: null });
        } else if (option.isNew) {
          onChange({
            value: null,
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

/** The optional definition of a value the form adds (#1110, #1118). */
export const NewValueDefinition = ({
  aspect,
  aspectName,
  newValue,
  onChange,
}: {
  aspect: Uid | null;
  aspectName: string;
  newValue: NonNullable<ValueChoice["newValue"]>;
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

/**
 * The value of an aspect of an individual (#1118): a named quality of its
 * kind (picked, or new with an optional definition), a number with an
 * optional unit of measure, or none yet. The kind can't tell which:
 * temperature is "hot" or 21.5 °C.
 */
export const AspectValueFields = ({
  kind,
  kindName,
  value,
  onChange,
  handleOpen,
}: {
  kind: Uid | null;
  kindName: string;
  value: AspectValueFormValues;
  onChange: (value: AspectValueFormValues) => void;
  handleOpen: HandleOpen;
}) => {
  const update = (patch: Partial<AspectValueFormValues>) =>
    onChange({ ...value, ...patch });

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={value.mode}
        onChange={(_event, mode) => mode && update({ mode })}
        aria-label="Kind of value"
      >
        <ToggleButton value="quality">A quality</ToggleButton>
        <ToggleButton value="number">A number</ToggleButton>
        <ToggleButton value="none">No value yet</ToggleButton>
      </ToggleButtonGroup>

      {value.mode === "quality" && (
        <>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Typography variant="caption" color="text.secondary">
              is qualified as
            </Typography>
            <ValuePicker
              aspect={kind}
              aspectName={kindName}
              value={value.quality}
              valueName={value.qualityName}
              newValue={value.newQuality}
              onChange={(choice) =>
                update({
                  quality: choice.value,
                  qualityName: choice.valueName,
                  newQuality: choice.newValue,
                })
              }
            />
          </Box>
          {value.newQuality && (
            <NewValueDefinition
              aspect={kind}
              aspectName={kindName}
              newValue={value.newQuality}
              onChange={(definition) =>
                update({ newQuality: { ...value.newQuality!, definition } })
              }
            />
          )}
        </>
      )}

      {value.mode === "number" && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <TextField
            size="small"
            label="Number"
            value={value.number}
            onChange={(e) => update({ number: e.target.value })}
            placeholder="e.g. 0.21"
            // A number's UID is its written text (MDR-003), so nothing is
            // tidied: say how to write one that can't be a number (#31).
            error={value.number !== "" && numberUidOf(value.number) === null}
            helperText={
              value.number !== "" && numberUidOf(value.number) === null
                ? howToWriteNumber(value.number)
                : "Kept as typed: 5 and 5.0 are different numbers"
            }
            sx={{ width: 160 }}
          />
          <Box sx={{ flex: 1 }}>
            <Typography variant="caption" color="text.secondary">
              Unit (optional)
            </Typography>
            <PickField
              uid={value.unit}
              name={value.unitName}
              placeholder="Pick a unit (e.g. kg)"
              onSearch={() =>
                handleOpen(
                  "unit",
                  (_key: string, result: any) => {
                    const unit = picked(result);
                    if (unit) update({ unit: unit.uid, unitName: unit.name });
                  },
                  SCALE,
                  "",
                  // Units are values of scales (#1209).
                  { picker: "values" },
                )
              }
            />
            {value.unit !== null && (
              <Button
                size="small"
                onClick={() => update({ unit: null, unitName: "" })}
              >
                No unit
              </Button>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
};

import { useEffect, useState } from "react";
import {
  Box,
  Typography,
  TextField,
  Button,
  Stack,
  IconButton,
  Autocomplete,
  createFilterOptions,
} from "@mui/material";
import { Delete as DeleteIcon, Add as AddIcon } from "@mui/icons-material";
import { FactActions } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import SuggestDefinition from "./SuggestDefinition";
import { PickField, picked, rowSx } from "./FormParts";
import { article } from "../payloads/definitions";
import type { DefiningAspectRow } from "../payloads/definingAspects";
import { suggestedAspectName } from "../payloads/definingAspects";

// The aspect picker opens on "aspect".
const ASPECT = 790229;

type HandleOpen = (key: string, setFieldValue: any, filter?: number) => void;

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

/**
 * Defining aspects (#1110, #1114, #1115, #1116): an aspect kind and its
 * value; the form creates the kind's own aspect ("colour of a red car") with
 * the name given, or the suggested one.
 */
const DefiningAspects = ({
  rows,
  kindName,
  onChange,
  handleOpen,
}: {
  rows: DefiningAspectRow[];
  kindName: string;
  onChange: (rows: DefiningAspectRow[]) => void;
  handleOpen: HandleOpen;
}) => {
  const update = (index: number, patch: Partial<DefiningAspectRow>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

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
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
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
            placeholder={suggestedAspectName(row.aspectName, kindName)}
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
          onChange([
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

export default DefiningAspects;

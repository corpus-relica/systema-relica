import { useState } from "react";
import { Field } from "formik";
import {
  Box,
  Button,
  IconButton,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { Add as AddIcon, Delete as DeleteIcon } from "@mui/icons-material";
import { EntitySelector } from "../shared/BaseFormComponents";
import SuggestDefinition from "./SuggestDefinition";
import { article, fullDefinition } from "../payloads/definitions";
import type { PickerOptions } from "../pickerSettings";
import { type Uid } from "@relica/types";

type SetFieldValue = (field: string, value: any) => void;
type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
  textFilter?: string,
  options?: PickerOptions,
) => void;

/**
 * A new kind's supertypes, each with its own definition (#1111): the
 * "that …" clause, the full definition as it will be stored, and ✨
 * Suggest. The writer makes one specialization (1146) per row. Shared by the
 * kind forms; the rows live in `supertypes`, `supertypeNames` and
 * `definitions`, index by index.
 */
export default function SupertypeDefinitions({
  kindName,
  supertypes,
  supertypeNames,
  definitions,
  setFieldValue,
  handleOpen,
  filter,
  exclude,
  kindOf,
  example,
}: {
  kindName: string;
  /** Null in a row whose supertype isn't picked yet. */
  supertypes: (Uid | null)[];
  supertypeNames: string[];
  definitions: string[];
  setFieldValue: SetFieldValue;
  handleOpen: HandleOpen;
  /** The kind the supertype picker opens on. */
  filter: Uid | null;
  /** Kinds the picker leaves out, with their subtypes (#1122). */
  exclude?: Uid[];
  /** What a supertype is a kind of, for the hints ("aspect"). */
  kindOf: string;
  /** An example clause, for the hint. */
  example: string;
}) {
  // Why NOUS proposed no definition for a row, when it didn't.
  const [notes, setNotes] = useState<Record<number, string | null>>({});

  const pick = (index: number) =>
    handleOpen(
      "supertype",
      (_key: string, result: any) => {
        if (!result?.lh_object_uid || !result?.lh_object_name) return;
        const uids = [...supertypes];
        const names = [...supertypeNames];
        uids[index] = result.lh_object_uid;
        names[index] = result.lh_object_name;
        setFieldValue("supertypes", uids);
        setFieldValue("supertypeNames", names);
      },
      filter,
      "",
      { exclude },
    );

  const add = () => {
    setFieldValue("supertypes", [...supertypes, null]);
    setFieldValue("supertypeNames", [...supertypeNames, ""]);
    setFieldValue("definitions", [...definitions, ""]);
  };

  const remove = (index: number) => {
    const others = (_: unknown, i: number) => i !== index;
    setFieldValue("supertypes", supertypes.filter(others));
    setFieldValue("supertypeNames", supertypeNames.filter(others));
    setFieldValue("definitions", definitions.filter(others));
    setNotes({});
  };

  return (
    <Stack spacing={2}>
      {supertypes.map((uid, index) => {
        const supertypeName = supertypeNames[index] || "";
        const full = fullDefinition(supertypeName, definitions[index] || "");
        return (
          <Box key={index}>
            <Box sx={{ display: "flex", gap: 1, alignItems: "flex-start" }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelector
                  uid={uid}
                  name={supertypeName}
                  label={index === 0 ? "Supertype" : `Supertype ${index + 1}`}
                  onSearch={() => pick(index)}
                  required
                  helperText={`The kind of ${kindOf} this is a specialization of`}
                />
              </Box>
              {supertypes.length > 1 && (
                <IconButton
                  size="small"
                  onClick={() => remove(index)}
                  aria-label={`Remove supertype ${index + 1}`}
                  sx={{ mt: 3.5 }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              )}
            </Box>
            <Field name={`definitions[${index}]`}>
              {({ field, meta }: any) => (
                <TextField
                  {...field}
                  value={field.value ?? ""}
                  label={
                    supertypeName
                      ? `Definition: what makes it ${article(
                          supertypeName,
                        )} ${supertypeName}?`
                      : "Definition"
                  }
                  fullWidth
                  required
                  multiline
                  rows={2}
                  size="small"
                  sx={{ mt: 1.5 }}
                  error={meta.touched && !!meta.error}
                  helperText={
                    (meta.touched && meta.error) ||
                    notes[index] ||
                    `What distinguishes it from other kinds of ${
                      supertypeName || kindOf
                    }, e.g. "${example}"`
                  }
                  InputProps={{
                    endAdornment: (
                      <SuggestDefinition
                        supertypeUid={uid}
                        kindName={kindName}
                        onSuggest={(clause) =>
                          setFieldValue(`definitions[${index}]`, clause)
                        }
                        onNote={(note) =>
                          setNotes((all) => ({ ...all, [index]: note }))
                        }
                      />
                    ),
                  }}
                />
              )}
            </Field>
            {full && (
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ display: "block", mt: 0.5 }}
              >
                Full definition: {full}
              </Typography>
            )}
          </Box>
        );
      })}
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon />}
          onClick={add}
          variant="outlined"
        >
          Add another supertype
        </Button>
      </Box>
    </Stack>
  );
}

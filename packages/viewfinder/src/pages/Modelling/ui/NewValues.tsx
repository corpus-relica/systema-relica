import { useState } from "react";
import { Box, Button, IconButton, Stack, TextField } from "@mui/material";
import { Add as AddIcon, Delete as DeleteIcon } from "@mui/icons-material";
import type { NewValue } from "@relica/types";
import SuggestDefinition from "./SuggestDefinition";
import { fullDefinition } from "../payloads/definitions";
import type { Uid } from "@relica/types";

type SetFieldValue = (field: string, value: any) => void;

const rowSx = {
  p: 1,
  borderRadius: 1,
  border: "1px solid",
  borderColor: "divider",
};

/**
 * New values of an aspect kind (#1111, #1122): each becomes a
 * qualification of the kind (value > 1726 > the kind), with an optional
 * "that …" definition, shown as the full definition it is stored as. ✨
 * Suggest asks under `supertypeUid`; when the kind isn't in the DB yet,
 * under `newSupertype` by name, with `supertypeUid` (its first supertype)
 * for context. Shared by Define Kind of Aspect and Qualify Aspect; the rows
 * live in the form's `values`.
 */
export default function NewValues({
  rows,
  kindName,
  setFieldValue,
  supertypeUid,
  newSupertype,
  example = "ripe",
  exampleDefinition = "that is not yet ready to eat",
}: {
  rows: NewValue[];
  /** The kind the values qualify, for the full definition. */
  kindName: string;
  setFieldValue: SetFieldValue;
  supertypeUid: Uid | null;
  newSupertype?: { name: string; definition: string };
  example?: string;
  exampleDefinition?: string;
}) {
  // Why NOUS proposed no definition for a row, when it didn't.
  const [notes, setNotes] = useState<Record<number, string | null>>({});

  return (
    <Stack spacing={1.5}>
      {rows.map((row, index) => {
        const full = fullDefinition(kindName, row.definition);
        return (
          <Box key={index} sx={rowSx}>
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                fullWidth
                label={`Value ${index + 1}`}
                placeholder={`e.g. "${example}"`}
                value={row.name}
                onChange={(e) =>
                  setFieldValue(`values[${index}].name`, e.target.value)
                }
              />
              <IconButton
                size="small"
                onClick={() => {
                  setFieldValue(
                    "values",
                    rows.filter((_, i) => i !== index),
                  );
                  setNotes({});
                }}
                aria-label={`Remove value ${index + 1}`}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
            <TextField
              size="small"
              fullWidth
              multiline
              sx={{ mt: 1 }}
              label={`Definition of "${
                row.name.trim() || `value ${index + 1}`
              }" (optional)`}
              value={row.definition}
              onChange={(e) =>
                setFieldValue(`values[${index}].definition`, e.target.value)
              }
              helperText={
                notes[index] ||
                (full
                  ? `Full definition: ${full}`
                  : `e.g. "${exampleDefinition}"`)
              }
              InputProps={{
                endAdornment: (
                  <SuggestDefinition
                    supertypeUid={supertypeUid}
                    kindName={row.name}
                    newSupertype={newSupertype}
                    onSuggest={(clause) =>
                      setFieldValue(`values[${index}].definition`, clause)
                    }
                    onNote={(note) =>
                      setNotes((all) => ({ ...all, [index]: note }))
                    }
                  />
                ),
              }}
            />
          </Box>
        );
      })}
      <Box>
        <Button
          size="small"
          startIcon={<AddIcon />}
          variant="outlined"
          onClick={() =>
            setFieldValue("values", [...rows, { name: "", definition: "" }])
          }
        >
          Add a value
        </Button>
      </Box>
    </Stack>
  );
}

import {
  Box,
  Typography,
  TextField,
  Button,
  Stack,
  IconButton,
} from "@mui/material";
import { Delete as DeleteIcon, Add as AddIcon } from "@mui/icons-material";
import { PickField, picked, rowSx } from "./FormParts";
import { NewValueDefinition, ValuePicker } from "./AspectValueFields";
import type { DefiningAspectRow } from "../payloads/definingAspects";
import { suggestedAspectName } from "../payloads/definingAspects";
import { ASPECT, type Uid } from "@relica/types";

// The aspect picker opens on "aspect".

type HandleOpen = (
  key: string,
  setFieldValue: any,
  filter?: Uid | null,
) => void;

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
                        value: null,
                        valueName: "",
                        newValue: null,
                      });
                  },
                  ASPECT,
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
            <ValuePicker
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
              aspect: null,
              aspectName: "",
              value: null,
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
